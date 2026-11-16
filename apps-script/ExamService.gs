/**
 * ExamService.gs — Informasi ujian publik, pemeriksaan akses, pembuatan/pemulihan sesi,
 * dan sinkronisasi ringan selama ujian berlangsung.
 *
 * Catatan desain:
 * - Satu siswa tidak dapat memiliki dua sesi aktif. Sesi jadwal utama dibuat TANPA lock
 *   (tulis lalu verifikasi, lihat startMainWithoutLock_) agar satu kelas dapat mulai bersamaan.
 *   Lanjut sesi, susulan, dan pengulangan tetap memakai LockService (jarang & tidak serentak).
 * - Token perangkat dibuat browser sebelum memanggil startExam. Server menyimpan hash-nya,
 *   sehingga permintaan ulang (retry) dari perangkat yang sama bersifat idempotent.
 * - Jawaban peserta TIDAK dikirim saat sinkronisasi; hanya jumlah terjawab & pelanggaran.
 */

function publicStudent_(s) {
  return { id: s.id, nama: s.nama, kelas: s.kelas, noAbsen: s.noAbsen };
}

function durationFor_(permit, cfg) {
  return permit && permit.durasi ? permit.durasi : cfg.settings.durasiMenit;
}

function newSessionId_(now) {
  return 'S' + fmtDate_(new Date(now), 'yyMMddHHmmss') + '-' + randomHex_().slice(0, 6).toUpperCase();
}

/** Menulis beberapa kolom pada satu baris (berdasarkan nama kolom). */
function updateFields_(sheetName, row, fields) {
  const sh = sheet_(sheetName);
  const map = cols_(sheetName);
  Object.keys(fields).forEach(function (name) {
    sh.getRange(row, map[name] + 1).setValue(fields[name]);
  });
}

function findSession_(sessionId) {
  const id = str_(sessionId);
  if (!id || id.length > 64) return null;
  const found = findRows_(SHEETS.SESI, 'ID_SESI', id);
  return found.length ? sessionFromRow_(found[0].values, found[0].row) : null;
}

/* ------------------------------------------------------------------ */
/* API publik                                                          */
/* ------------------------------------------------------------------ */

/**
 * Penanda versi kode server. Buka URL /exec di browser: bila "build" belum sama dengan nilai ini,
 * berarti deployment belum diperbarui (Kelola deployment › Edit › Versi baru).
 * "build" hanya membuktikan file INI sudah baru; kelengkapan file lain dilaporkan "missingFiles".
 */
const SERVER_BUILD = '2026-11-14d';

/**
 * File .gs yang belum versi terbaru di editor Apps Script (dideteksi dari fungsi/konstanta yang
 * baru ditambahkan di file itu). Bila daftar ini tidak kosong, salin ulang file tersebut lalu
 * buat versi deployment baru — tanpa itu, sebagian aksi gagal dengan INTERNAL_ERROR.
 */
function missingFiles_() {
  const checks = {
    'Config.gs': typeof CACHE_KEYS !== 'undefined' && !!CACHE_KEYS.CONFIG && !!CACHE_KEYS.SCHEDULE &&
      typeof LIMITS !== 'undefined' && !!LIMITS.CONFIG_CACHE_SECONDS,
    'Utils.gs': typeof cachedJson_ === 'function',
    'AnswerService.gs': typeof cachedConfig_ === 'function',
    'AccessService.gs': typeof cachedSchedule_ === 'function' && typeof sameSessions_ === 'function',
    'ResultService.gs': typeof checkSubmittable_ === 'function' && typeof storedResult_ === 'function' &&
      typeof reloadSession_ === 'function',
    'StudentService.gs': typeof clearAppCaches_ === 'function' &&
      String(clearAppCaches_).indexOf('SCHEDULE') >= 0,
    'Setup.gs': typeof LOAD_TEST_COUNT !== 'undefined',
  };
  return Object.keys(checks).filter(function (f) { return !checks[f]; });
}

function apiPing_() {
  const missing = missingFiles_();
  return {
    app: APP.NAME,
    version: APP_VERSION,
    build: SERVER_BUILD,
    status: missing.length ? 'incomplete' : 'online',
    missingFiles: missing,
    timezone: tz_(),
  };
}

/** Data awal halaman depan: identitas aplikasi, daftar kelas, jadwal, pengaturan anti-cheat. */
function apiBootstrap_() {
  const cache = CacheService.getScriptCache();
  let base = null;
  const hit = cache.get(CACHE_KEYS.BOOTSTRAP);
  if (hit) {
    try { base = JSON.parse(hit); } catch (e) { base = null; }
  }
  if (!base) {
    const cfg = cachedConfig_();
    base = {
      app: {
        name: APP.NAME,
        subtitle: APP.SUBTITLE,
        mapel: APP.MAPEL,
        jenjang: APP.JENJANG,
        version: APP_VERSION,
      },
      exam: {
        durationMinutes: cfg.settings.durasiMenit,
        totalQuestions: APP.TOTAL_QUESTIONS,
        perPage: APP.QUESTIONS_PER_PAGE,
        sections: SECTIONS,
        status: cfg.settings.statusUjian,
        ready: cfg.keyComplete,
      },
      antiCheat: antiCheatPublic_(cfg.settings),
      classes: listClasses_(),
      schedule: cachedSchedule_().map(function (e) {
        return {
          kelas: e.kelas, hari: e.hari, tanggal: e.tanggal, jamMulai: e.jamMulai,
          jamSelesai: e.jamSelesai, status: e.status,
        };
      }),
    };
    try { cache.put(CACHE_KEYS.BOOTSTRAP, JSON.stringify(base), LIMITS.BOOTSTRAP_CACHE_SECONDS); } catch (e) { /* abaikan */ }
  }
  const now = Date.now();
  base.schedule = base.schedule.map(function (e) { return schedulePublic_(e, now); });
  base.timezone = tz_();
  return base;
}

/** Pemeriksaan hak akses sebelum layar konfirmasi (tanpa menulis apa pun). */
function apiCheckAccess_(p) {
  const student = getStudentOrFail_(p.studentId);
  const devHash = deviceHash_(p.deviceToken);
  const now = Date.now();
  const cfg = cachedConfig_();
  const d = evaluateAccess_(student, devHash, now, cfg, scheduleByKelas_(cachedSchedule_()));
  if (!d.allowed) fail_(d.code, d.message, false, d.extra);
  const isResume = d.mode === 'RESUME';
  return {
    student: publicStudent_(student),
    mode: d.mode,
    jenis: d.jenis,
    durationMinutes: isResume
      ? Math.round((d.session.end - d.session.start) / 60000)
      : durationFor_(d.permit, cfg),
    endTime: isResume ? d.session.end : null,
    antiCheat: antiCheatPublic_(cfg.settings),
  };
}

/**
 * Membuat sesi baru atau melanjutkan sesi yang ada, lalu mengirim soal (tanpa kunci).
 * Dipanggil oleh browser SETELAH fullscreen berhasil.
 */
function apiStartExam_(p) {
  if (!isValidToken_(p.deviceToken)) {
    fail_('BAD_REQUEST', 'Token perangkat tidak valid. Muat ulang halaman lalu coba lagi.');
  }
  const student = getStudentOrFail_(p.studentId);
  const devHash = deviceHash_(p.deviceToken);
  const cfg = cachedConfig_();
  const schedMap = scheduleByKelas_(cachedSchedule_());

  // Tahap 1 — di LUAR lock (hanya membaca): pemeriksaan lengkap. Penolakan selesai di sini
  // tanpa ikut antre, dan data yang terbaca (sesi, izin, hasil) disimpan di `facts`.
  const facts = {};
  const pre = evaluateAccess_(student, devHash, Date.now(), cfg, schedMap, facts);
  if (!pre.allowed) fail_(pre.code, pre.message, false, pre.extra);

  // Tahap 2a — kasus terbanyak (sesi baru dari jadwal utama, tanpa izin & tanpa sesi lama yang
  // harus dibatalkan): TANPA lock, sehingga satu kelas dapat mulai bersamaan tanpa antre.
  // Tahap 2b — selain itu (lanjut sesi, susulan, pengulangan): di dalam lock seperti biasa.
  const fast = pre.mode === 'NEW' && !pre.permit && !(pre.cancel || []).length;
  const out = fast ? startMainWithoutLock_(student, devHash, cfg, pre.jenis) : withLock_(function () {
    const now = Date.now();
    const current = sessionsOf_(student.id);
    const unchanged = sameSessions_(facts.sessions, current);
    const reusePermits = unchanged && !!facts.permits;
    let d = evaluateAccess_(student, devHash, now, cfg, schedMap, unchanged
      ? { sessions: current, permits: facts.permits, hasResult: facts.hasResult }
      : { sessions: current });
    // Izin akan dipakai → baca ulang izin agar izin yang baru saja dicabut guru tidak terpakai.
    if (d.allowed && d.permit && reusePermits) {
      d = evaluateAccess_(student, devHash, now, cfg, schedMap, { sessions: current, hasResult: facts.hasResult });
    }
    if (!d.allowed) fail_(d.code, d.message, false, d.extra);

    if (d.mode === 'RESUME') {
      const ses = d.session;
      if (!ses.tokenHash) {
        updateFields_(SHEETS.SESI, ses.row, {
          TOKEN_HASH: devHash,
          CATATAN: safeCell_(appendNote_(ses.catatan, 'Dilanjutkan di perangkat baru ' + fmtDate_(new Date(now), 'HH:mm'))),
        });
      }
      return { cfg: cfg, resumed: true, session: ses };
    }

    const minutes = durationFor_(d.permit, cfg);
    const id = newSessionId_(now);
    const end = now + minutes * 60000;
    appendRows_(SHEETS.SESI, [[
      id, student.id, student.kelas, new Date(now), new Date(end), STATUS.SESI_AKTIF, d.jenis,
      0, STATUS.PENGAWASAN_NORMAL, student.nama, student.noAbsen, '', devHash,
      d.permit ? d.permit.id : '', '',
    ]]);
    (d.cancel || []).forEach(function (old) {
      updateFields_(SHEETS.SESI, old.row, {
        STATUS_SESI: STATUS.SESI_DIBATALKAN,
        CATATAN: safeCell_(appendNote_(old.catatan, 'Berakhir tanpa pengumpulan; digantikan sesi ' + id)),
      });
    });
    if (d.permit) {
      updateFields_(SHEETS.IZIN, d.permit.row, {
        STATUS: STATUS.IZIN_DIGUNAKAN,
        DIGUNAKAN_PADA: new Date(now),
        ID_SESI: id,
      });
    }
    return {
      cfg: cfg,
      resumed: false,
      session: { id: id, start: now, end: end, jenis: d.jenis, violations: 0, pengawasan: STATUS.PENGAWASAN_NORMAL },
    };
  });

  const ses = out.session;
  const bank = questionPayload_();
  return {
    resumed: out.resumed,
    session: {
      id: ses.id,
      jenis: ses.jenis,
      startTime: ses.start,
      endTime: ses.end,
      durationMinutes: Math.round((ses.end - ses.start) / 60000),
      violations: ses.violations || 0,
    },
    student: publicStudent_(student),
    exam: {
      title: APP.NAME,
      subtitle: APP.SUBTITLE,
      totalQuestions: APP.TOTAL_QUESTIONS,
      perPage: APP.QUESTIONS_PER_PAGE,
      sections: bank.sections,
      questions: bank.questions,
    },
    antiCheat: antiCheatPublic_(out.cfg.settings),
  };
}

/**
 * Membuat sesi jadwal utama tanpa LockService: tulis dulu, lalu verifikasi.
 *
 * appendRow bersifat atomik, sehingga urutan baris di SESI_UJIAN = urutan pembuatan sesi.
 * Setelah menulis, sesi siswa ini dibaca ulang. Aturannya: dari semua sesi AKTIF yang masih
 * berlaku, yang barisnya PALING ATAS yang sah. Bila dua permintaan untuk siswa yang sama
 * datang bersamaan, permintaan yang menulis belakangan pasti melihat baris yang lebih awal,
 * lalu membatalkan sesinya sendiri. Jadi tetap hanya ada satu sesi aktif per siswa.
 */
function startMainWithoutLock_(student, devHash, cfg, jenis) {
  const now = Date.now();
  const end = now + durationFor_(null, cfg) * 60000;
  const id = newSessionId_(now);
  appendRows_(SHEETS.SESI, [[
    id, student.id, student.kelas, new Date(now), new Date(end), STATUS.SESI_AKTIF, jenis,
    0, STATUS.PENGAWASAN_NORMAL, student.nama, student.noAbsen, '', devHash, '', '',
  ]]);
  SpreadsheetApp.flush();

  const graceMs = cfg.settings.masaTenggangMenit * 60000;
  const sessions = sessionsOf_(student.id);
  const mine = sessions.filter(function (s) { return s.id === id; })[0];
  if (!mine) {
    // Baris tidak terbaca (sangat jarang) → minta browser mencoba lagi; pemeriksaan ulang aman.
    fail_('SERVER_BUSY', 'Server sedang melayani banyak peserta. Mencoba kembali…', true);
  }
  const winner = sessions
    .filter(function (s) { return s.status === STATUS.SESI_AKTIF && now <= s.end + graceMs; })
    .sort(function (a, b) { return a.row - b.row; })[0];
  if (winner.id === id) {
    return {
      cfg: cfg,
      resumed: false,
      session: { id: id, start: now, end: end, jenis: jenis, violations: 0, pengawasan: STATUS.PENGAWASAN_NORMAL },
    };
  }

  // Ada sesi lain yang lebih dulu → sesi ini dibatalkan.
  updateFields_(SHEETS.SESI, mine.row, {
    STATUS_SESI: STATUS.SESI_DIBATALKAN,
    CATATAN: safeCell_('Permintaan ganda bersamaan; yang berlaku sesi ' + winner.id),
  });
  if (winner.tokenHash && safeEqual_(winner.tokenHash, devHash)) {
    return { cfg: cfg, resumed: true, session: winner }; // perangkat yang sama → lanjutkan sesi itu
  }
  if (!winner.tokenHash) {
    // Sesi itu sedang dilepas guru dari perangkat lama → coba lagi lewat jalur biasa (dengan lock).
    fail_('SERVER_BUSY', 'Server sedang melayani banyak peserta. Mencoba kembali…', true);
  }
  fail_('SESSION_OTHER_DEVICE',
    'Ujian atas nama ' + student.nama + ' sedang berlangsung di perangkat lain. ' +
    'Jika ini memang kamu, minta guru pengawas membuka kunci perangkat melalui dashboard.');
}

function appendNote_(prev, note) {
  return prev ? prev + ' | ' + note : note;
}

/**
 * Sinkronisasi ringan (±2–3 menit sekali atau setelah pelanggaran):
 * memperbarui jumlah pelanggaran (tidak pernah berkurang) dan status kehadiran
 * untuk pemantauan guru. Tidak memakai lock karena hanya menulis baris sesi milik siswa itu.
 */
function apiSyncSession_(p) {
  const ses = findSession_(p.sessionId);
  if (!ses) fail_('INVALID_SESSION', 'Sesi ujian tidak ditemukan. Hubungi guru pengawas.');
  const devHash = deviceHash_(p.deviceToken);
  if (ses.tokenHash && !safeEqual_(ses.tokenHash, devHash)) {
    fail_('SESSION_TAKEN', 'Sesi ujian ini sedang digunakan di perangkat lain. Hubungi guru pengawas.');
  }
  const now = Date.now();
  if (ses.status === STATUS.SESI_AKTIF) {
    const violations = clampInt_(p.violations, 0, LIMITS.MAX_VIOLATIONS_RECORDED, 0);
    const answered = clampInt_(p.answered, 0, APP.TOTAL_QUESTIONS, 0);
    if (violations > ses.violations) {
      const limit = apiBootstrap_().antiCheat.maxWarnings;
      const fields = { JUMLAH_PELANGGARAN: violations };
      if (violations >= limit) fields.STATUS_PENGAWASAN = STATUS.PENGAWASAN_PERIKSA;
      updateFields_(SHEETS.SESI, ses.row, fields);
    }
    CacheService.getScriptCache().put('cbt_live_' + ses.id,
      JSON.stringify({ a: answered, v: Math.max(violations, ses.violations), t: now }), 21600);
  }
  return { status: ses.status, startTime: ses.start, endTime: ses.end };
}
