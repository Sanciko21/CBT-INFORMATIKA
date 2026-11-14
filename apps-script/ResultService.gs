/**
 * ResultService.gs — Penerimaan jawaban, penilaian ulang di server, dan penyimpanan rekap.
 *
 * - Nilai dari browser TIDAK dipercaya; server menghitung ulang dari kunci di KONFIGURASI.
 * - Jawaban A/B/C/D per nomor hanya dipakai di memori untuk menghitung nilai dan
 *   TIDAK disimpan ke spreadsheet. Yang disimpan hanya rekap hasil akhir.
 * - Idempotent: pengiriman ulang untuk sesi yang sama mengembalikan hasil yang sudah tersimpan,
 *   tidak membuat baris baru.
 */

const SUBMIT_REASONS = ['MANUAL', 'TIMEOUT', 'LIMIT'];

function apiSubmitExam_(p) {
  const sessionId = str_(p.sessionId);
  if (!sessionId || sessionId.length > 64) fail_('INVALID_SESSION', 'Sesi ujian tidak valid.');
  if (!isValidToken_(p.deviceToken)) fail_('INVALID_SESSION', 'Token perangkat tidak valid.');
  const answers = normalizeAnswers_(p.answers);
  const devHash = deviceHash_(p.deviceToken);
  const reason = SUBMIT_REASONS.indexOf(p.reason) >= 0 ? p.reason : 'MANUAL';
  const clientViolations = clampInt_(p.violations, 0, LIMITS.MAX_VIOLATIONS_RECORDED, 0);

  return withLock_(function () {
    const ses = findSession_(sessionId);
    if (!ses) fail_('INVALID_SESSION', 'Sesi ujian tidak ditemukan. Hubungi guru pengawas.');
    if (ses.tokenHash && !safeEqual_(ses.tokenHash, devHash)) {
      fail_('SESSION_TAKEN', 'Sesi ujian ini terdaftar di perangkat lain. Hubungi guru pengawas.');
    }
    const student = studentMap_()[ses.studentId] ||
      { id: ses.studentId, nama: ses.nama, kelas: ses.kelas, noAbsen: ses.noAbsen };
    const cfg = loadConfig_();

    // Pengiriman ulang → kembalikan hasil yang sudah tersimpan.
    if (ses.status === STATUS.SESI_SELESAI) {
      const existing = findRows_(SHEETS.HASIL, 'ID_SESI', ses.id);
      if (existing.length) {
        return resultResponse_(resultFromRow_(existing[0].values, existing[0].row), student, ses, cfg, true);
      }
      fail_('SESSION_CLOSED', 'Sesi ujian sudah ditutup. Hubungi guru pengawas.');
    }
    if (ses.status !== STATUS.SESI_AKTIF) {
      fail_('SESSION_CLOSED', 'Sesi ujian ini telah dibatalkan oleh guru. Hubungi guru pengawas.');
    }
    if (!cfg.keyComplete) {
      fail_('KEY_INCOMPLETE', 'Server belum dapat menilai karena kunci jawaban belum lengkap. ' +
        'Jawabanmu tetap tersimpan di perangkat ini dan akan dikirim ulang otomatis.', true);
    }

    const now = Date.now();
    const graceMs = cfg.settings.masaTenggangMenit * 60000;
    const late = now > ses.end + graceMs;
    const score = scoreAnswers_(answers, cfg.key);
    const violations = Math.max(ses.violations, clientViolations);
    const flagged = late || violations >= cfg.settings.batasPeringatan ||
      ses.pengawasan === STATUS.PENGAWASAN_PERIKSA;
    const pengawasan = flagged ? STATUS.PENGAWASAN_PERIKSA : STATUS.PENGAWASAN_NORMAL;

    let status = STATUS.HASIL_SELESAI;
    if (late) status = STATUS.HASIL_TERLAMBAT;
    else if (reason === 'TIMEOUT' || now >= ses.end) status = STATUS.HASIL_WAKTU_HABIS;
    else if (reason === 'LIMIT') status = STATUS.HASIL_BATAS_PELANGGARAN;

    const durasi = formatDuration_(Math.min(now, ses.end) - ses.start);

    // Pengulangan resmi: hasil sah sebelumnya ditandai DIGANTIKAN (tetap tersimpan untuk audit).
    const statusCol = cols_(SHEETS.HASIL).STATUS + 1;
    validResultsOf_(ses.studentId).forEach(function (r) {
      sheet_(SHEETS.HASIL).getRange(r.row, statusCol).setValue(STATUS.HASIL_DIGANTIKAN);
    });

    const row = [
      new Date(now), student.id, student.nama, student.kelas, student.noAbsen,
      score.benar, score.salah, score.kosong, score.nilai, durasi, status,
      violations, pengawasan, ses.jenis, ses.id,
    ];
    appendRows_(SHEETS.HASIL, [row]);

    const fields = {
      STATUS_SESI: STATUS.SESI_SELESAI,
      JUMLAH_PELANGGARAN: violations,
      STATUS_PENGAWASAN: pengawasan,
      WAKTU_SELESAI: new Date(now),
    };
    if (late) fields.CATATAN = safeCell_(appendNote_(ses.catatan, 'Jawaban diterima setelah masa tenggang'));
    updateFields_(SHEETS.SESI, ses.row, fields);
    CacheService.getScriptCache().remove('cbt_live_' + ses.id);

    return resultResponse_(resultFromRow_(row, 0), student, ses, cfg, false);
  });
}

function resultResponse_(r, student, ses, cfg, duplicate) {
  const show = cfg.settings.tampilkanNilai;
  return {
    duplicate: !!duplicate,
    student: publicStudent_(student),
    sessionId: ses.id,
    jenis: r.jenis || ses.jenis,
    status: r.status,
    pengawasan: r.pengawasan,
    violations: r.violations,
    durasi: r.durasi,
    startedAt: ses.start,
    submittedAt: r.timestamp,
    totalQuestions: APP.TOTAL_QUESTIONS,
    showScore: show,
    score: show ? { nilai: r.nilai, benar: r.benar, salah: r.salah, kosong: r.kosong } : null,
  };
}
