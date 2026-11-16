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
  const cfg = cachedConfig_();

  // Tahap 1 — di LUAR lock (hanya membaca): validasi, pengiriman ulang, penilaian.
  const pre = checkSubmittable_(findSession_(sessionId), devHash);
  const student = studentMap_()[pre.studentId] ||
    { id: pre.studentId, nama: pre.nama, kelas: pre.kelas, noAbsen: pre.noAbsen };
  if (pre.status === STATUS.SESI_SELESAI) {
    // Pengiriman ulang (retry) → kembalikan hasil tersimpan tanpa ikut antre lock.
    const dup = storedResult_(pre, student, cfg);
    if (dup) return dup;
  } else if (pre.status !== STATUS.SESI_AKTIF) {
    fail_('SESSION_CLOSED', 'Sesi ujian ini telah dibatalkan oleh guru. Hubungi guru pengawas.');
  }
  if (pre.status === STATUS.SESI_AKTIF && !cfg.keyComplete) {
    fail_('KEY_INCOMPLETE', 'Server belum dapat menilai karena kunci jawaban belum lengkap. ' +
      'Jawabanmu tetap tersimpan di perangkat ini dan akan dikirim ulang otomatis.', true);
  }
  const score = scoreAnswers_(answers, cfg.key);
  // Hasil sah sebelumnya (hanya ada pada pengulangan resmi). Aman dibaca di luar lock: siswa hanya
  // dapat memiliki satu sesi aktif, dan pengiriman sesi ini sendiri tertangkap oleh cek status di bawah.
  const previous = pre.status === STATUS.SESI_AKTIF ? validResultsOf_(pre.studentId) : [];

  // Tahap 2 — di DALAM lock, sesingkat mungkin: baca ulang sesi, lalu tulis hasil.
  // Seluruh pengumpulan antre di lock ini (saat waktu habis, satu kelas mengumpulkan bersamaan),
  // jadi hanya SATU kali baca ke sheet di sini; pekerjaan lain dilakukan sebelum/sesudah lock.
  const out = withLock_(function () {
    const ses = checkSubmittable_(reloadSession_(pre), devHash);

    // Pengiriman ulang → kembalikan hasil yang sudah tersimpan.
    if (ses.status === STATUS.SESI_SELESAI) {
      const dup = storedResult_(ses, student, cfg);
      if (dup) return dup;
      fail_('SESSION_CLOSED', 'Sesi ujian sudah ditutup. Hubungi guru pengawas.');
    }
    if (ses.status !== STATUS.SESI_AKTIF) {
      fail_('SESSION_CLOSED', 'Sesi ujian ini telah dibatalkan oleh guru. Hubungi guru pengawas.');
    }

    const now = Date.now();
    const graceMs = cfg.settings.masaTenggangMenit * 60000;
    const late = now > ses.end + graceMs;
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
    previous.forEach(function (r) {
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

    return resultResponse_(resultFromRow_(row, 0), student, ses, cfg, false);
  });

  // Data pantauan langsung sesi ini tidak diperlukan lagi (di luar lock agar antrean tidak tertahan).
  try { CacheService.getScriptCache().remove('cbt_live_' + sessionId); } catch (e) { /* abaikan */ }
  return out;
}

/**
 * Membaca ulang sesi langsung dari nomor barisnya: satu kali baca, tanpa pencarian TextFinder.
 * Bila baris sudah bergeser (mis. data uji dihapus di tengah pengujian), dicari ulang seperti biasa.
 */
function reloadSession_(ses) {
  const width = HEADERS[SHEETS.SESI].length;
  const v = sheet_(SHEETS.SESI).getRange(ses.row, 1, 1, width).getValues()[0];
  const fresh = sessionFromRow_(v, ses.row);
  return fresh.id === ses.id ? fresh : findSession_(ses.id);
}

/** Sesi harus ada dan milik perangkat ini. Mengembalikan sesi tersebut. */
function checkSubmittable_(ses, devHash) {
  if (!ses) fail_('INVALID_SESSION', 'Sesi ujian tidak ditemukan. Hubungi guru pengawas.');
  if (ses.tokenHash && !safeEqual_(ses.tokenHash, devHash)) {
    fail_('SESSION_TAKEN', 'Sesi ujian ini terdaftar di perangkat lain. Hubungi guru pengawas.');
  }
  return ses;
}

/** Respons untuk pengiriman ulang: hasil tersimpan milik sesi ini, atau null bila belum ada. */
function storedResult_(ses, student, cfg) {
  const existing = findRows_(SHEETS.HASIL, 'ID_SESI', ses.id);
  if (!existing.length) return null;
  return resultResponse_(resultFromRow_(existing[0].values, existing[0].row), student, ses, cfg, true);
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
