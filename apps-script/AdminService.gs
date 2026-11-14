/**
 * AdminService.gs — Endpoint dashboard guru/admin.
 * SETIAP fungsi api* di file ini memanggil requireAdmin_() terlebih dahulu.
 */

/* ------------------------------------------------------------------ */
/* Dashboard & hasil                                                   */
/* ------------------------------------------------------------------ */

function apiAdminDashboard_(p) {
  requireAdmin_(p);
  const now = Date.now();
  const cfg = loadConfig_();
  const graceMs = cfg.settings.masaTenggangMenit * 60000;
  const students = getAllStudents_();
  const known = {};
  students.forEach(function (s) { known[s.id] = s; });

  const valid = {};
  readRows_(SHEETS.HASIL).forEach(function (v, i) {
    const r = resultFromRow_(v, i + 2);
    if (!r.studentId || r.status === STATUS.HASIL_DIGANTIKAN) return;
    if (!valid[r.studentId] || r.timestamp > valid[r.studentId].timestamp) valid[r.studentId] = r;
  });
  const latestSession = {};
  readRows_(SHEETS.SESI).forEach(function (v, i) {
    const s = sessionFromRow_(v, i + 2);
    if (!s.studentId || s.status === STATUS.SESI_DIBATALKAN) return;
    if (!latestSession[s.studentId] || s.start > latestSession[s.studentId].start) latestSession[s.studentId] = s;
  });

  const rows = students.map(function (s) { return dashboardRow_(s, valid[s.id], latestSession[s.id], now, graceMs, false); });
  Object.keys(valid).forEach(function (id) {
    if (!known[id]) {
      const r = valid[id];
      rows.push(dashboardRow_({ id: id, nama: r.nama, kelas: r.kelas, noAbsen: r.noAbsen }, r, null, now, graceMs, true));
    }
  });

  return {
    generatedAt: now,
    stats: dashboardStats_(rows),
    rows: rows,
    keyComplete: cfg.keyComplete,
    keyFilled: cfg.keyFilled,
    settings: cfg.settings,
    issues: studentDataIssues_(),
  };
}

function dashboardRow_(s, r, ses, now, graceMs, orphan) {
  let status = 'BELUM_UJIAN';
  if (r) status = r.status;
  else if (ses && ses.status === STATUS.SESI_AKTIF) {
    status = now <= ses.end + graceMs ? 'SEDANG_UJIAN' : 'TIDAK_MENGUMPULKAN';
  }
  return {
    id: s.id,
    noAbsen: s.noAbsen,
    nama: s.nama,
    kelas: s.kelas,
    status: status,
    nilai: r ? r.nilai : null,
    benar: r ? r.benar : null,
    salah: r ? r.salah : null,
    kosong: r ? r.kosong : null,
    durasi: r ? r.durasi : '',
    violations: r ? r.violations : (ses ? ses.violations : 0),
    pengawasan: r ? r.pengawasan : (ses ? ses.pengawasan : ''),
    jenis: r ? r.jenis : (ses ? ses.jenis : ''),
    timestamp: r ? r.timestamp : null,
    sessionId: r ? r.sessionId : (ses ? ses.id : ''),
    orphan: !!orphan,
  };
}

function dashboardStats_(rows) {
  const registered = rows.filter(function (r) { return !r.orphan; });
  const done = registered.filter(function (r) { return r.nilai !== null; });
  const scores = done.map(function (r) { return r.nilai; });
  const sum = scores.reduce(function (a, b) { return a + b; }, 0);
  const perClass = {};
  registered.forEach(function (r) {
    const c = perClass[r.kelas] || (perClass[r.kelas] = { kelas: r.kelas, total: 0, done: 0, active: 0, sum: 0, flagged: 0 });
    c.total++;
    if (r.nilai !== null) { c.done++; c.sum += r.nilai; }
    if (r.status === 'SEDANG_UJIAN') c.active++;
    if (r.pengawasan === STATUS.PENGAWASAN_PERIKSA) c.flagged++;
  });
  const distribution = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  scores.forEach(function (n) { distribution[Math.min(9, Math.floor(n / 10))]++; });
  return {
    totalStudents: registered.length,
    done: done.length,
    notDone: registered.length - done.length,
    active: registered.filter(function (r) { return r.status === 'SEDANG_UJIAN'; }).length,
    notSubmitted: registered.filter(function (r) { return r.status === 'TIDAK_MENGUMPULKAN'; }).length,
    average: done.length ? Math.round((sum / done.length) * 10) / 10 : null,
    highest: done.length ? Math.max.apply(null, scores) : null,
    lowest: done.length ? Math.min.apply(null, scores) : null,
    flagged: rows.filter(function (r) { return r.pengawasan === STATUS.PENGAWASAN_PERIKSA && r.nilai !== null; }).length,
    perClass: Object.keys(perClass).sort(compareKelas_).map(function (k) {
      const c = perClass[k];
      return {
        kelas: c.kelas, total: c.total, done: c.done, active: c.active, flagged: c.flagged,
        average: c.done ? Math.round((c.sum / c.done) * 10) / 10 : null,
      };
    }),
    distribution: distribution,
  };
}

/** Pemantauan langsung: sesi yang sedang berjalan + hasil yang baru masuk. */
function apiAdminMonitor_(p) {
  requireAdmin_(p);
  const now = Date.now();
  const cfg = loadConfig_();
  const graceMs = cfg.settings.masaTenggangMenit * 60000;
  const active = [];
  const stale = [];
  readRows_(SHEETS.SESI).forEach(function (v, i) {
    const s = sessionFromRow_(v, i + 2);
    if (s.status !== STATUS.SESI_AKTIF) return;
    if (now <= s.end + graceMs) active.push(s);
    else if (now - s.end < 24 * 3600 * 1000) stale.push(s);
  });
  const live = active.length
    ? CacheService.getScriptCache().getAll(active.map(function (s) { return 'cbt_live_' + s.id; }))
    : {};
  const recent = [];
  readRows_(SHEETS.HASIL).forEach(function (v, i) {
    const r = resultFromRow_(v, i + 2);
    if (now - r.timestamp <= 90 * 60000) recent.push(r);
  });
  recent.sort(function (a, b) { return b.timestamp - a.timestamp; });
  const mapSession = function (s) {
    let info = null;
    try { info = live['cbt_live_' + s.id] ? JSON.parse(live['cbt_live_' + s.id]) : null; } catch (e) { info = null; }
    return {
      sessionId: s.id, studentId: s.studentId, nama: s.nama, kelas: s.kelas, noAbsen: s.noAbsen,
      jenis: s.jenis, start: s.start, end: s.end,
      violations: Math.max(s.violations, info ? info.v : 0),
      pengawasan: s.pengawasan,
      answered: info ? info.a : null,
      lastSeen: info ? info.t : null,
      deviceLocked: !!s.tokenHash,
    };
  };
  return {
    now: now,
    maxWarnings: cfg.settings.batasPeringatan,
    active: active.sort(function (a, b) { return compareKelas_(a.kelas, b.kelas) || a.noAbsen - b.noAbsen; }).map(mapSession),
    stale: stale.map(mapSession),
    recent: recent.slice(0, 50).map(function (r) {
      return {
        nama: r.nama, kelas: r.kelas, noAbsen: r.noAbsen, nilai: r.nilai, status: r.status,
        pengawasan: r.pengawasan, violations: r.violations, timestamp: r.timestamp, jenis: r.jenis,
      };
    }),
  };
}

/* ------------------------------------------------------------------ */
/* Pengaturan                                                          */
/* ------------------------------------------------------------------ */

function apiAdminGetSettings_(p) {
  requireAdmin_(p);
  const now = Date.now();
  const cfg = loadConfig_();
  return {
    settings: cfg.settings,
    keyFilled: cfg.keyFilled,
    keyComplete: cfg.keyComplete,
    keyUpdatedAt: cfg.keyUpdatedAt,
    schedule: loadSchedule_().map(function (e) {
      const out = schedulePublic_(e, now);
      out.keterangan = e.keterangan;
      return out;
    }),
    timezone: tz_(),
    today: todayStr_(now),
  };
}

function apiAdminSaveSettings_(p) {
  const admin = requireAdmin_(p);
  const s = p.settings || {};
  const yn = function (v) { return v ? 'YA' : 'TIDAK'; };
  const status = str_(s.statusUjian).toUpperCase();
  if (status !== 'AKTIF' && status !== 'NONAKTIF') fail_('BAD_REQUEST', 'Status ujian harus AKTIF atau NONAKTIF.');
  const policy = str_(s.kebijakanBatas).toUpperCase();
  if (['TANDAI_PEMERIKSAAN', 'TANDAI_DAN_KUMPULKAN'].indexOf(policy) < 0) {
    fail_('BAD_REQUEST', 'Kebijakan batas peringatan tidak dikenal.');
  }
  const updates = {
    STATUS_UJIAN: status,
    DURASI_MENIT: clampInt_(s.durasiMenit, 5, 300, 80),
    MASA_TENGGANG_MENIT: clampInt_(s.masaTenggangMenit, 0, 120, 10),
    DETEKSI_TAB: yn(!!s.deteksiTab),
    DETEKSI_FULLSCREEN: yn(!!s.deteksiFullscreen),
    SUARA_PERINGATAN: yn(!!s.suaraPeringatan),
    BATAS_PERINGATAN: clampInt_(s.batasPeringatan, 1, 100, 10),
    KEBIJAKAN_BATAS: policy,
    TAMPILKAN_NILAI: yn(!!s.tampilkanNilai),
  };
  withLock_(function () { writeConfigValues_(updates); });
  clearAppCaches_();
  audit_(admin.user, 'SIMPAN_PENGATURAN', Object.keys(updates).map(function (k) { return k + '=' + updates[k]; }).join('; '));
  return { saved: true, settings: loadConfig_().settings };
}

/* ------------------------------------------------------------------ */
/* Kunci jawaban                                                       */
/* ------------------------------------------------------------------ */

function apiAdminGetAnswerKey_(p) {
  requireAdmin_(p);
  const cfg = loadConfig_();
  return {
    key: cfg.key,
    keyFilled: cfg.keyFilled,
    keyComplete: cfg.keyComplete,
    keyUpdatedAt: cfg.keyUpdatedAt,
    resultsCount: Math.max(0, sheet_(SHEETS.HASIL).getLastRow() - 1),
    sections: SECTIONS,
    questions: questionPayload_().questions,
  };
}

function apiAdminSaveAnswerKey_(p) {
  const admin = requireAdmin_(p);
  if (!Array.isArray(p.key) || p.key.length !== APP.TOTAL_QUESTIONS) {
    fail_('BAD_REQUEST', 'Kunci jawaban harus berisi ' + APP.TOTAL_QUESTIONS + ' nomor.');
  }
  const key = p.key.map(function (k) {
    const c = normChoice_(k);
    if (str_(k) && !c) fail_('BAD_REQUEST', 'Kunci jawaban hanya boleh A, B, C, atau D.');
    return c;
  });
  return withLock_(function () {
    const cfg = loadConfig_();
    const changed = [];
    key.forEach(function (k, i) { if (k !== cfg.key[i]) changed.push(i + 1); });
    if (!changed.length) return { saved: true, changed: [], keyFilled: cfg.keyFilled };
    const results = Math.max(0, sheet_(SHEETS.HASIL).getLastRow() - 1);
    const modifiesExisting = changed.some(function (n) { return cfg.key[n - 1]; });
    if (results > 0 && modifiesExisting && !p.confirm) {
      fail_('CONFIRM_REQUIRED',
        'Sudah ada ' + results + ' hasil ujian. Nilai yang sudah tersimpan TIDAK akan dihitung ulang ' +
        'karena jawaban individual tidak disimpan. Lanjutkan perubahan kunci?', false,
        { resultsCount: results, changed: changed });
    }
    const updates = { KUNCI_DIPERBARUI: fmtDate_(new Date(), 'yyyy-MM-dd HH:mm') };
    key.forEach(function (k, i) { updates[keyName_(i + 1)] = k; });
    writeConfigValues_(updates);
    const filled = key.filter(Boolean).length;
    audit_(admin.user, 'SIMPAN_KUNCI_JAWABAN',
      'Terisi ' + filled + '/' + APP.TOTAL_QUESTIONS + '; nomor diubah: ' + changed.join(', ') +
      (results ? '; saat itu sudah ada ' + results + ' hasil' : ''));
    clearAppCaches_();
    return { saved: true, changed: changed, keyFilled: filled };
  });
}

/* ------------------------------------------------------------------ */
/* Jadwal                                                              */
/* ------------------------------------------------------------------ */

function apiAdminSaveSchedule_(p) {
  const admin = requireAdmin_(p);
  if (!Array.isArray(p.rows) || !p.rows.length || p.rows.length > 50) fail_('BAD_REQUEST', 'Data jadwal tidak valid.');
  const incoming = p.rows.map(function (r) {
    const kelas = normKelas_(r.kelas);
    const tanggal = str_(r.tanggal) ? normDate_(r.tanggal) : '';
    const jamMulai = str_(r.jamMulai) ? normTime_(r.jamMulai) : '';
    const jamSelesai = str_(r.jamSelesai) ? normTime_(r.jamSelesai) : '';
    const status = normScheduleStatus_(r.status);
    if (!kelas) fail_('BAD_REQUEST', 'Kelas pada jadwal wajib diisi.');
    if (str_(r.tanggal) && !tanggal) fail_('BAD_REQUEST', 'Format tanggal ' + kelas + ' tidak valid.');
    if ((str_(r.jamMulai) && !jamMulai) || (str_(r.jamSelesai) && !jamSelesai)) {
      fail_('BAD_REQUEST', 'Format jam ' + kelas + ' tidak valid (gunakan JJ:MM).');
    }
    if (status === STATUS.JADWAL_TERJADWAL) {
      if (!tanggal || !jamMulai || !jamSelesai) {
        fail_('BAD_REQUEST', 'Jadwal ' + kelas + ' berstatus TERJADWAL wajib memiliki tanggal, jam mulai, dan jam selesai.');
      }
      if (jamSelesai <= jamMulai) fail_('BAD_REQUEST', 'Jam selesai ' + kelas + ' harus setelah jam mulai.');
    }
    return {
      kelas: kelas, hari: str_(r.hari).slice(0, 20), tanggal: tanggal, jamMulai: jamMulai,
      jamSelesai: jamSelesai, status: status, keterangan: str_(r.keterangan).slice(0, 120),
    };
  });

  withLock_(function () {
    const current = loadSchedule_();
    const byKelas = scheduleByKelas_(current);
    incoming.forEach(function (r) {
      const prev = byKelas[r.kelas];
      byKelas[r.kelas] = {
        kelas: r.kelas,
        hari: r.hari || (prev ? prev.hari : ''),
        tanggal: r.tanggal, jamMulai: r.jamMulai, jamSelesai: r.jamSelesai, status: r.status,
        keterangan: r.keterangan || (prev ? prev.keterangan : ''),
      };
    });
    const order = current.map(function (e) { return e.kelas; });
    incoming.forEach(function (r) { if (order.indexOf(r.kelas) < 0) order.push(r.kelas); });
    const values = order.map(function (k) {
      const e = byKelas[k];
      return [e.kelas, safeCell_(e.hari), e.tanggal, e.jamMulai, e.jamSelesai, e.status, safeCell_(e.keterangan)];
    });
    const sh = sheet_(SHEETS.JADWAL);
    const last = sh.getLastRow();
    if (last >= 2) sh.getRange(2, 1, last - 1, HEADERS.JADWAL.length).clearContent();
    sh.getRange(2, 1, values.length, HEADERS.JADWAL.length).setValues(values);
  });
  clearAppCaches_();
  audit_(admin.user, 'SIMPAN_JADWAL', incoming.map(function (r) {
    return r.kelas + ':' + r.status + (r.tanggal ? ' ' + r.tanggal + ' ' + r.jamMulai + '-' + r.jamSelesai : '');
  }).join('; '));
  return { saved: true };
}

/* ------------------------------------------------------------------ */
/* Izin susulan & pengulangan                                          */
/* ------------------------------------------------------------------ */

function permitState_(pm, now) {
  if (pm.status === STATUS.IZIN_DIGUNAKAN) return 'DIGUNAKAN';
  if (pm.status === STATUS.IZIN_DICABUT) return 'DICABUT';
  if (now > pm.batas) return 'KEDALUWARSA';
  if (now < pm.mulai) return 'AKAN_DATANG';
  return 'AKTIF';
}

function apiAdminListPermits_(p) {
  requireAdmin_(p);
  const now = Date.now();
  const list = readRows_(SHEETS.IZIN).map(function (v, i) { return permitFromRow_(v, i + 2); })
    .filter(function (pm) { return pm.id; })
    .sort(function (a, b) { return b.dibuatPada - a.dibuatPada; })
    .map(function (pm) {
      return {
        id: pm.id, studentId: pm.studentId, nama: pm.nama, kelas: pm.kelas, jenis: pm.jenis,
        mulai: pm.mulai, batas: pm.batas, durasi: pm.durasi || null, status: pm.status,
        state: permitState_(pm, now), alasan: pm.alasan, dibuatOleh: pm.dibuatOleh,
        dibuatPada: pm.dibuatPada, digunakanPada: pm.digunakanPada || null, sessionId: pm.sessionId,
      };
    });
  return { now: now, permits: list };
}

function newPermitId_(now, i) {
  return 'IZ' + fmtDate_(new Date(now), 'yyMMddHHmmss') + '-' + randomHex_().slice(0, 4).toUpperCase() + (i || '');
}

function apiAdminGrantPermits_(p) {
  const admin = requireAdmin_(p);
  const jenis = str_(p.jenis).toUpperCase();
  if (jenis !== STATUS.IZIN_SUSULAN && jenis !== STATUS.IZIN_PENGULANGAN) {
    fail_('BAD_REQUEST', 'Jenis izin harus SUSULAN atau PENGULANGAN.');
  }
  const mulai = parseDateTimeInput_(p.mulai);
  const batas = parseDateTimeInput_(p.batas);
  if (!mulai || !batas) fail_('BAD_REQUEST', 'Waktu mulai dan batas akses wajib diisi.');
  if (batas.getTime() <= mulai.getTime()) fail_('BAD_REQUEST', 'Batas akses harus setelah waktu mulai.');
  if (batas.getTime() <= Date.now()) fail_('BAD_REQUEST', 'Batas akses sudah lewat.');
  const durasi = str_(p.durasiMenit) ? clampInt_(p.durasiMenit, 5, 300, 80) : '';
  const alasan = str_(p.alasan).slice(0, 300);
  if (jenis === STATUS.IZIN_PENGULANGAN && alasan.length < 5) {
    fail_('BAD_REQUEST', 'Alasan pengulangan wajib diisi (minimal 5 karakter) dan akan tercatat.');
  }

  const map = studentMap_();
  let targets;
  let targetLabel;
  if (str_(p.kelas)) {
    const kelas = normKelas_(p.kelas);
    targets = getAllStudents_().filter(function (s) { return s.kelas === kelas; });
    if (!targets.length) fail_('BAD_REQUEST', 'Kelas ' + kelas + ' tidak memiliki siswa.');
    targetLabel = 'kelas ' + kelas;
  } else {
    const ids = Array.isArray(p.studentIds) ? p.studentIds.slice(0, 500) : [];
    if (!ids.length) fail_('BAD_REQUEST', 'Pilih minimal satu siswa atau satu kelas.');
    targets = ids.map(function (id) {
      const s = map[str_(id)];
      if (!s) fail_('BAD_REQUEST', 'Siswa dengan ID ' + id + ' tidak ditemukan.');
      return s;
    });
    targetLabel = targets.length + ' siswa';
  }

  return withLock_(function () {
    const now = Date.now();
    const hasResult = {};
    readRows_(SHEETS.HASIL).forEach(function (v) {
      const r = resultFromRow_(v, 0);
      if (r.status !== STATUS.HASIL_DIGANTIKAN) hasResult[r.studentId] = true;
    });
    const openPermit = {};
    readRows_(SHEETS.IZIN).forEach(function (v, i) {
      const pm = permitFromRow_(v, i + 2);
      if (pm.status === STATUS.IZIN_AKTIF && pm.jenis === jenis && pm.batas >= now) openPermit[pm.studentId] = pm;
    });

    const created = [];
    const skipped = [];
    let updated = 0;
    const seen = {};
    targets.forEach(function (st, i) {
      if (seen[st.id]) return;
      seen[st.id] = true;
      if (jenis === STATUS.IZIN_SUSULAN && hasResult[st.id]) {
        skipped.push({ nama: st.nama, kelas: st.kelas, alasan: 'Sudah memiliki hasil ujian (gunakan izin pengulangan bila perlu).' });
        return;
      }
      if (jenis === STATUS.IZIN_PENGULANGAN && !hasResult[st.id]) {
        skipped.push({ nama: st.nama, kelas: st.kelas, alasan: 'Belum memiliki hasil ujian (gunakan izin susulan).' });
        return;
      }
      const existing = openPermit[st.id];
      if (existing) {
        updateFields_(SHEETS.IZIN, existing.row, {
          MULAI_AKSES: mulai, BATAS_AKSES: batas, DURASI_MENIT: durasi,
          ALASAN: safeCell_(alasan || existing.alasan),
        });
        updated++;
        return;
      }
      created.push([
        newPermitId_(now, i), st.id, st.nama, st.kelas, jenis, mulai, batas, durasi,
        STATUS.IZIN_AKTIF, safeCell_(alasan), admin.user, new Date(now), '', '',
      ]);
    });
    appendRows_(SHEETS.IZIN, created);
    audit_(admin.user, 'BERI_IZIN_' + jenis,
      'Target ' + targetLabel + '; ' + created.length + ' baru, ' + updated + ' diperbarui, ' +
      skipped.length + ' dilewati; akses ' + fmtDate_(mulai, 'yyyy-MM-dd HH:mm') + ' s.d. ' +
      fmtDate_(batas, 'yyyy-MM-dd HH:mm') + (durasi ? '; durasi ' + durasi + ' menit' : '') +
      (alasan ? '; alasan: ' + alasan : ''));
    return { created: created.length, updated: updated, skipped: skipped };
  });
}

function apiAdminRevokePermit_(p) {
  const admin = requireAdmin_(p);
  const id = str_(p.permitId);
  if (!id) fail_('BAD_REQUEST', 'ID izin wajib diisi.');
  return withLock_(function () {
    const found = findRows_(SHEETS.IZIN, 'ID_IZIN', id);
    if (!found.length) fail_('NOT_FOUND', 'Izin tidak ditemukan.');
    const pm = permitFromRow_(found[0].values, found[0].row);
    if (pm.status !== STATUS.IZIN_AKTIF) fail_('BAD_REQUEST', 'Izin ini sudah ' + pm.status.toLowerCase() + ' dan tidak dapat dicabut.');
    updateFields_(SHEETS.IZIN, pm.row, { STATUS: STATUS.IZIN_DICABUT });
    audit_(admin.user, 'CABUT_IZIN', pm.id + ' (' + pm.jenis + ') ' + pm.nama + ' ' + pm.kelas);
    return { revoked: true };
  });
}

/* ------------------------------------------------------------------ */
/* Pengelolaan sesi                                                    */
/* ------------------------------------------------------------------ */

/** Membuka kunci perangkat agar peserta dapat melanjutkan sesi di perangkat lain. */
function apiAdminReleaseDevice_(p) {
  const admin = requireAdmin_(p);
  return withLock_(function () {
    const ses = findSession_(p.sessionId);
    if (!ses) fail_('NOT_FOUND', 'Sesi tidak ditemukan.');
    if (ses.status !== STATUS.SESI_AKTIF) fail_('BAD_REQUEST', 'Sesi sudah tidak aktif.');
    updateFields_(SHEETS.SESI, ses.row, {
      TOKEN_HASH: '',
      CATATAN: safeCell_(appendNote_(ses.catatan, 'Kunci perangkat dibuka oleh ' + admin.user + ' ' + fmtDate_(new Date(), 'HH:mm'))),
    });
    audit_(admin.user, 'BUKA_KUNCI_PERANGKAT', ses.id + ' ' + ses.nama + ' ' + ses.kelas);
    return { released: true };
  });
}

/** Membatalkan sesi aktif (mis. siswa salah memilih nama). Tidak menghapus data apa pun. */
function apiAdminCancelSession_(p) {
  const admin = requireAdmin_(p);
  const alasan = str_(p.alasan).slice(0, 200);
  if (alasan.length < 5) fail_('BAD_REQUEST', 'Alasan pembatalan wajib diisi (minimal 5 karakter).');
  return withLock_(function () {
    const ses = findSession_(p.sessionId);
    if (!ses) fail_('NOT_FOUND', 'Sesi tidak ditemukan.');
    if (ses.status !== STATUS.SESI_AKTIF) fail_('BAD_REQUEST', 'Sesi sudah tidak aktif.');
    updateFields_(SHEETS.SESI, ses.row, {
      STATUS_SESI: STATUS.SESI_DIBATALKAN,
      WAKTU_SELESAI: new Date(),
      CATATAN: safeCell_(appendNote_(ses.catatan, 'Dibatalkan oleh ' + admin.user + ': ' + alasan)),
    });
    CacheService.getScriptCache().remove('cbt_live_' + ses.id);
    audit_(admin.user, 'BATALKAN_SESI', ses.id + ' ' + ses.nama + ' ' + ses.kelas + '; alasan: ' + alasan);
    return { cancelled: true };
  });
}

/* ------------------------------------------------------------------ */
/* Lain-lain                                                           */
/* ------------------------------------------------------------------ */

function apiAdminRefreshCache_(p) {
  const admin = requireAdmin_(p);
  clearAppCaches_();
  audit_(admin.user, 'BERSIHKAN_CACHE', 'Cache daftar siswa & konfigurasi dibersihkan');
  return { cleared: true, students: getAllStudents_().length };
}

function apiAdminAuditLog_(p) {
  requireAdmin_(p);
  const sh = sheet_(SHEETS.LOG);
  const last = sh.getLastRow();
  const limit = clampInt_(p.limit, 10, 1000, 300);
  if (last < 2) return { rows: [] };
  const start = Math.max(2, last - limit + 1);
  const rows = sh.getRange(start, 1, last - start + 1, HEADERS.LOG_AUDIT.length).getValues()
    .map(function (v) { return { waktu: toMillis_(v[0]), pengguna: str_(v[1]), aksi: str_(v[2]), detail: str_(v[3]) }; })
    .reverse();
  return { rows: rows };
}
