/**
 * AccessService.gs — Jadwal utama, izin susulan/pengulangan, dan keputusan hak akses.
 *
 * Aturan akses (dievaluasi ulang di dalam LockService saat sesi dibuat):
 *  1. STATUS_UJIAN harus AKTIF dan kunci jawaban lengkap.
 *  2. Jika siswa punya sesi AKTIF yang belum lewat batas → lanjutkan (hanya di perangkat yang sama,
 *     atau setelah guru membuka kunci perangkat).
 *  3. Jika siswa sudah punya hasil sah → hanya boleh dengan izin PENGULANGAN yang aktif.
 *  4. Jika sesi sebelumnya habis tanpa pengumpulan → butuh izin baru dari guru.
 *  5. Jika jadwal utama kelasnya sedang dibuka → UTAMA.
 *  6. Jika punya izin SUSULAN yang aktif → SUSULAN.
 *  7. Selain itu ditolak.
 */

/* ------------------------------------------------------------------ */
/* Jadwal                                                              */
/* ------------------------------------------------------------------ */

function normScheduleStatus_(v) {
  const s = str_(v).toUpperCase();
  if (s === STATUS.JADWAL_BUKA || s === STATUS.JADWAL_TERJADWAL) return s;
  return STATUS.JADWAL_TUTUP;
}

function loadSchedule_() {
  const list = [];
  readRows_(SHEETS.JADWAL).forEach(function (r, i) {
    const kelas = normKelas_(r[0]);
    if (!kelas) return;
    list.push({
      kelas: kelas,
      hari: str_(r[1]),
      tanggal: normDate_(r[2]),
      jamMulai: normTime_(r[3]),
      jamSelesai: normTime_(r[4]),
      status: normScheduleStatus_(r[5]),
      keterangan: str_(r[6]),
      row: i + 2,
    });
  });
  return list;
}

/** loadSchedule_ ber-cache untuk jalur siswa (lihat cachedConfig_). */
function cachedSchedule_() {
  return cachedJson_(CACHE_KEYS.SCHEDULE, LIMITS.CONFIG_CACHE_SECONDS, loadSchedule_);
}

function scheduleByKelas_(schedule) {
  const map = {};
  schedule.forEach(function (e) { map[e.kelas] = e; });
  return map;
}

function scheduleWindow_(e) {
  if (!e || !e.tanggal || !e.jamMulai || !e.jamSelesai) return null;
  const start = parseLocal_(e.tanggal, e.jamMulai).getTime();
  const end = parseLocal_(e.tanggal, e.jamSelesai).getTime();
  return end > start ? { start: start, end: end } : null;
}

function isScheduleOpen_(e, now) {
  if (!e) return false;
  if (e.status === STATUS.JADWAL_BUKA) return true;
  if (e.status === STATUS.JADWAL_TERJADWAL) {
    const w = scheduleWindow_(e);
    return !!w && now >= w.start && now < w.end;
  }
  return false;
}

/** Keadaan jadwal untuk ditampilkan: BUKA, BERLANGSUNG, AKAN_DATANG, BERAKHIR, TUTUP, BELUM_DIATUR. */
function scheduleState_(e, now) {
  if (!e) return 'BELUM_DIATUR';
  if (e.status === STATUS.JADWAL_BUKA) return 'BUKA';
  if (e.status === STATUS.JADWAL_TUTUP) return 'TUTUP';
  const w = scheduleWindow_(e);
  if (!w) return 'BELUM_DIATUR';
  if (now < w.start) return 'AKAN_DATANG';
  if (now >= w.end) return 'BERAKHIR';
  return 'BERLANGSUNG';
}

function schedulePublic_(e, now) {
  return {
    kelas: e.kelas,
    hari: e.hari,
    tanggal: e.tanggal,
    jamMulai: e.jamMulai,
    jamSelesai: e.jamSelesai,
    status: e.status,
    state: scheduleState_(e, now),
    open: isScheduleOpen_(e, now),
  };
}

function describeSchedule_(e) {
  if (!e) return 'Jadwal untuk kelas ini belum diatur.';
  if (e.status === STATUS.JADWAL_TERJADWAL && e.tanggal && e.jamMulai && e.jamSelesai) {
    return 'Jadwal kelas ' + e.kelas + ': ' + (e.hari ? e.hari + ', ' : '') + e.tanggal +
      ' pukul ' + e.jamMulai + '–' + e.jamSelesai + '.';
  }
  return 'Jadwal kelas ' + e.kelas + (e.hari ? ' (hari ' + e.hari + ')' : '') + ' belum dibuka oleh guru.';
}

/* ------------------------------------------------------------------ */
/* Baris sheet → objek                                                 */
/* ------------------------------------------------------------------ */

function sessionFromRow_(v, row) {
  return {
    id: str_(v[0]),
    studentId: str_(v[1]),
    kelas: str_(v[2]),
    start: toMillis_(v[3]),
    end: toMillis_(v[4]),
    status: str_(v[5]),
    jenis: str_(v[6]) || STATUS.JENIS_UTAMA,
    violations: toInt_(v[7], 0),
    pengawasan: str_(v[8]) || STATUS.PENGAWASAN_NORMAL,
    nama: str_(v[9]),
    noAbsen: toInt_(v[10], 0),
    finishedAt: toMillis_(v[11]),
    tokenHash: str_(v[12]),
    permitId: str_(v[13]),
    catatan: str_(v[14]),
    row: row,
  };
}

function resultFromRow_(v, row) {
  return {
    timestamp: toMillis_(v[0]),
    studentId: str_(v[1]),
    nama: str_(v[2]),
    kelas: str_(v[3]),
    noAbsen: toInt_(v[4], 0),
    benar: toInt_(v[5], 0),
    salah: toInt_(v[6], 0),
    kosong: toInt_(v[7], 0),
    nilai: toInt_(v[8], 0),
    durasi: str_(v[9]),
    status: str_(v[10]),
    violations: toInt_(v[11], 0),
    pengawasan: str_(v[12]),
    jenis: str_(v[13]),
    sessionId: str_(v[14]),
    row: row,
  };
}

function permitFromRow_(v, row) {
  return {
    id: str_(v[0]),
    studentId: str_(v[1]),
    nama: str_(v[2]),
    kelas: str_(v[3]),
    jenis: str_(v[4]).toUpperCase(),
    mulai: toMillis_(v[5]),
    batas: toMillis_(v[6]),
    durasi: toInt_(v[7], 0),
    status: str_(v[8]).toUpperCase(),
    alasan: str_(v[9]),
    dibuatOleh: str_(v[10]),
    dibuatPada: toMillis_(v[11]),
    digunakanPada: toMillis_(v[12]),
    sessionId: str_(v[13]),
    row: row,
  };
}

/** true bila dua daftar sesi (hasil sessionsOf_) identik: baris, ID, status, perangkat, batas waktu. */
function sameSessions_(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (x.row !== y.row || x.id !== y.id || x.status !== y.status ||
      x.tokenHash !== y.tokenHash || x.end !== y.end) return false;
  }
  return true;
}

function sessionsOf_(studentId) {
  return findRows_(SHEETS.SESI, 'ID_SISWA', studentId)
    .map(function (x) { return sessionFromRow_(x.values, x.row); })
    .sort(function (a, b) { return b.start - a.start; });
}

function validResultsOf_(studentId) {
  return findRows_(SHEETS.HASIL, 'ID_SISWA', studentId)
    .map(function (x) { return resultFromRow_(x.values, x.row); })
    .filter(function (r) { return r.status !== STATUS.HASIL_DIGANTIKAN; });
}

function permitsOf_(studentId) {
  return findRows_(SHEETS.IZIN, 'ID_SISWA', studentId)
    .map(function (x) { return permitFromRow_(x.values, x.row); })
    .sort(function (a, b) { return b.dibuatPada - a.dibuatPada; });
}

/** Izin yang berstatus AKTIF, jenisnya cocok, dan waktu sekarang berada di rentang akses. */
function pickPermit_(permits, jenisList, now, createdAfter) {
  for (let i = 0; i < permits.length; i++) {
    const p = permits[i];
    if (p.status !== STATUS.IZIN_AKTIF) continue;
    if (jenisList.indexOf(p.jenis) < 0) continue;
    if (createdAfter && p.dibuatPada <= createdAfter) continue;
    if (now >= p.mulai && now <= p.batas) return p;
  }
  return null;
}

function upcomingPermit_(permits, jenisList, now) {
  return permits.filter(function (p) {
    return p.status === STATUS.IZIN_AKTIF && jenisList.indexOf(p.jenis) >= 0 && now < p.mulai;
  }).sort(function (a, b) { return a.mulai - b.mulai; })[0] || null;
}

/* ------------------------------------------------------------------ */
/* Keputusan akses                                                     */
/* ------------------------------------------------------------------ */

function deny_(code, message, extra) {
  return { allowed: false, code: code, message: message, extra: extra || null };
}

/**
 * @param {Object} student  data siswa dari DATA_SISWA
 * @param {string} devHash  hash token perangkat ('' jika tidak ada)
 * @param {number} now      waktu server (ms)
 * @param {Object} cfg      hasil loadConfig_()
 * @param {Object} schedMap jadwal per kelas
 * @param {Object=} facts  data siswa yang sudah dibaca {sessions, permits, hasResult}; bagian yang
 *                         kosong dibaca dari sheet bila diperlukan lalu disimpan ke objek ini,
 *                         sehingga pemanggil dapat memakainya ulang (lihat apiStartExam_).
 */
function evaluateAccess_(student, devHash, now, cfg, schedMap, facts) {
  const s = cfg.settings;
  const graceMs = s.masaTenggangMenit * 60000;
  facts = facts || {};

  if (!facts.sessions) facts.sessions = sessionsOf_(student.id);
  const sessions = facts.sessions;
  const active = sessions.filter(function (x) { return x.status === STATUS.SESI_AKTIF; });

  // (2) Sesi yang masih berjalan → lanjutkan.
  for (let i = 0; i < active.length; i++) {
    const ses = active[i];
    if (now <= ses.end + graceMs) {
      if (!ses.tokenHash || (devHash && safeEqual_(ses.tokenHash, devHash))) {
        return { allowed: true, mode: 'RESUME', jenis: ses.jenis, session: ses };
      }
      return deny_('SESSION_OTHER_DEVICE',
        'Ujian atas nama ' + student.nama + ' sedang berlangsung di perangkat lain. ' +
        'Jika ini memang kamu, minta guru pengawas membuka kunci perangkat melalui dashboard.');
    }
  }

  // (1) Status global — dicek setelah sesi berjalan agar peserta yang sedang ujian tidak terputus.
  if (s.statusUjian !== 'AKTIF') {
    return deny_('EXAM_CLOSED', 'Ujian sedang ditutup oleh guru. Silakan tunggu arahan guru pengawas.');
  }
  if (!cfg.keyComplete) {
    return deny_('EXAM_NOT_READY', 'Ujian belum siap: kunci jawaban belum lengkap diisi guru. Hubungi guru pengawas.');
  }

  if (!facts.permits) facts.permits = permitsOf_(student.id);
  const permits = facts.permits;
  const expired = active.filter(function (x) { return now > x.end + graceMs; });

  // (3) Sudah punya hasil sah.
  if (facts.hasResult === undefined) facts.hasResult = validResultsOf_(student.id).length > 0;
  if (facts.hasResult) {
    const retake = pickPermit_(permits, [STATUS.IZIN_PENGULANGAN], now, 0);
    if (retake) {
      return { allowed: true, mode: 'NEW', jenis: STATUS.JENIS_SUSULAN, permit: retake, cancel: expired };
    }
    return deny_('ALREADY_COMPLETED',
      'Kamu sudah menyelesaikan ujian ini. Ujian tidak dapat diulang tanpa izin dari guru.');
  }

  // (4) Sesi sebelumnya habis tanpa pengumpulan.
  if (expired.length) {
    const last = expired[0];
    const fresh = pickPermit_(permits, [STATUS.IZIN_SUSULAN, STATUS.IZIN_PENGULANGAN], now, last.start);
    if (fresh) {
      return { allowed: true, mode: 'NEW', jenis: STATUS.JENIS_SUSULAN, permit: fresh, cancel: expired };
    }
    const sameDevice = !!(devHash && last.tokenHash && safeEqual_(last.tokenHash, devHash));
    return deny_('SESSION_EXPIRED',
      'Waktu ujianmu sudah berakhir, tetapi jawaban belum diterima server. ' +
      (sameDevice ? 'Sistem akan mencoba mengirim jawaban yang tersimpan di perangkat ini. '
        : 'Gunakan perangkat yang sama seperti saat memulai ujian, atau ') +
      'hubungi guru pengawas bila perlu ujian susulan.',
      sameDevice ? { sessionId: last.id } : null);
  }

  // (5) Jadwal utama.
  const entry = schedMap[student.kelas];
  if (isScheduleOpen_(entry, now)) {
    return { allowed: true, mode: 'NEW', jenis: STATUS.JENIS_UTAMA, permit: null, cancel: [] };
  }

  // (6) Izin susulan.
  const makeup = pickPermit_(permits, [STATUS.IZIN_SUSULAN, STATUS.IZIN_PENGULANGAN], now, 0);
  if (makeup) {
    return { allowed: true, mode: 'NEW', jenis: STATUS.JENIS_SUSULAN, permit: makeup, cancel: [] };
  }

  // (7) Ditolak.
  const soon = upcomingPermit_(permits, [STATUS.IZIN_SUSULAN, STATUS.IZIN_PENGULANGAN], now);
  if (soon) {
    return deny_('NOT_SCHEDULED',
      'Izin ujian susulanmu baru dapat digunakan mulai ' + fmtDate_(new Date(soon.mulai), 'dd/MM/yyyy HH:mm') + '.');
  }
  return deny_('NOT_SCHEDULED', 'Ujian belum dapat diakses saat ini. ' + describeSchedule_(entry) +
    ' Jika kamu tidak hadir pada jadwal utama, minta izin ujian susulan kepada guru.');
}
