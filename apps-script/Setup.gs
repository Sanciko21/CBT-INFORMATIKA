/**
 * Setup.gs — Menu spreadsheet, inisialisasi struktur sheet, pemeriksaan kesiapan,
 * pengaturan password admin, dan data uji beban (khusus salinan uji).
 *
 * Semua fungsi menu dijalankan oleh pemilik spreadsheet dari menu "CBT Informatika".
 */

function onOpen() {
  const ui = SpreadsheetApp.getUi();
  ui.createMenu('CBT Informatika')
    .addItem('1. Inisialisasi Spreadsheet', 'menuInitialize')
    .addItem('2. Atur Password Admin', 'menuSetAdminPassword')
    .addItem('3. Buat ID_SISWA Otomatis & Rapikan Data', 'menuGenerateStudentIds')
    .addSeparator()
    .addItem('Periksa Kesiapan Sistem', 'menuHealthCheck')
    .addItem('Bersihkan Cache', 'menuClearCache')
    .addItem('Daftar Akun Admin', 'menuListAdmins')
    .addSeparator()
    .addSubMenu(ui.createMenu('Uji Beban (KHUSUS salinan uji)')
      .addItem('Buat data uji (kelas UJI)', 'menuCreateLoadTestData')
      .addItem('Hapus data uji', 'menuDeleteLoadTestData'))
    .addToUi();
}

/** Simple trigger: bersihkan cache saat data siswa/konfigurasi/jadwal diedit langsung di sheet. */
function onEdit(e) {
  try {
    const name = e && e.range ? e.range.getSheet().getName() : '';
    if ([SHEETS.SISWA, SHEETS.KONFIG, SHEETS.JADWAL].indexOf(name) >= 0) clearAppCaches_();
  } catch (err) {
    // abaikan — cache akan kedaluwarsa sendiri
  }
}

/* ------------------------------------------------------------------ */
/* Inisialisasi                                                        */
/* ------------------------------------------------------------------ */

function initializeSpreadsheet_() {
  const ss = ss_();
  const created = [];
  Object.keys(HEADERS).forEach(function (name) {
    let sh = ss.getSheetByName(name);
    if (!sh) {
      sh = ss.insertSheet(name);
      created.push(name);
    }
    const headers = HEADERS[name];
    const current = sh.getRange(1, 1, 1, headers.length).getValues()[0];
    const empty = current.every(function (c) { return str_(c) === ''; });
    if (empty) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    } else {
      headers.forEach(function (h, i) {
        if (str_(current[i]) !== h) {
          throw new Error('Header sheet ' + name + ' kolom ' + (i + 1) + ' seharusnya "' + h +
            '" tetapi berisi "' + current[i] + '". Perbaiki urutan kolom terlebih dahulu.');
        }
      });
    }
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, headers.length)
      .setFontWeight('bold').setBackground('#0f1b3d').setFontColor('#ffffff');
  });

  // Format teks agar Sheets tidak mengubah ID, jam, tanggal, dan durasi menjadi angka/tanggal.
  const textCols = {
    DATA_SISWA: ['ID_SISWA', 'KELAS', 'NAMA'],
    HASIL_UJIAN: ['ID_SISWA', 'KELAS', 'DURASI', 'ID_SESI'],
    SESI_UJIAN: ['ID_SESI', 'ID_SISWA', 'KELAS', 'TOKEN_HASH', 'ID_IZIN'],
    JADWAL: ['KELAS', 'TANGGAL', 'JAM_MULAI', 'JAM_SELESAI', 'STATUS'],
    IZIN_SUSULAN: ['ID_IZIN', 'ID_SISWA', 'KELAS', 'ID_SESI'],
    KONFIGURASI: ['KUNCI'],
  };
  const dateCols = {
    HASIL_UJIAN: ['TIMESTAMP'],
    SESI_UJIAN: ['WAKTU_MULAI', 'WAKTU_BERAKHIR', 'WAKTU_SELESAI'],
    IZIN_SUSULAN: ['MULAI_AKSES', 'BATAS_AKSES', 'DIBUAT_PADA', 'DIGUNAKAN_PADA'],
    LOG_AUDIT: ['WAKTU'],
  };
  Object.keys(textCols).forEach(function (name) {
    const sh = ss.getSheetByName(name);
    textCols[name].forEach(function (c) {
      sh.getRange(2, cols_(name)[c] + 1, sh.getMaxRows() - 1, 1).setNumberFormat('@');
    });
  });
  Object.keys(dateCols).forEach(function (name) {
    const sh = ss.getSheetByName(name);
    dateCols[name].forEach(function (c) {
      sh.getRange(2, cols_(name)[c] + 1, sh.getMaxRows() - 1, 1).setNumberFormat('yyyy-mm-dd hh:mm:ss');
    });
  });

  // Konfigurasi bawaan (hanya menambah kunci yang belum ada; nilai yang sudah diisi tidak diubah).
  const konfig = ss.getSheetByName(SHEETS.KONFIG);
  const existingKeys = {};
  readRows_(SHEETS.KONFIG).forEach(function (r) { existingKeys[str_(r[0]).toUpperCase()] = true; });
  const missing = defaultConfigRows_().filter(function (r) { return !existingKeys[r[0]]; });
  if (missing.length) konfig.getRange(konfig.getLastRow() + 1, 1, missing.length, 3).setValues(missing);

  // Jadwal bawaan (hanya bila sheet JADWAL masih kosong).
  const jadwal = ss.getSheetByName(SHEETS.JADWAL);
  if (jadwal.getLastRow() < 2) {
    const rows = defaultScheduleRows_();
    jadwal.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
  }

  // Hapus sheet bawaan kosong (Sheet1 / Lembar1) jika ada.
  ss.getSheets().forEach(function (sh) {
    const n = sh.getName();
    if (!HEADERS[n] && /^(Sheet|Lembar|Sheet )\d+$/.test(n) && sh.getLastRow() === 0 && ss.getSheets().length > 1) {
      ss.deleteSheet(sh);
    }
  });

  clearAppCaches_();
  return created;
}

/* ------------------------------------------------------------------ */
/* Pemeriksaan kesiapan                                                */
/* ------------------------------------------------------------------ */

function healthReport_() {
  const lines = [];
  const warn = [];
  const cfg = loadConfig_();
  const students = getAllStudents_();
  const classes = listClasses_();
  lines.push('Siswa terdaftar: ' + students.length + ' (' + classes.map(function (c) { return c.kelas + ': ' + c.jumlah; }).join(', ') + ')');
  lines.push('Kunci jawaban: ' + cfg.keyFilled + '/' + APP.TOTAL_QUESTIONS + (cfg.keyComplete ? ' (lengkap)' : ' (BELUM LENGKAP)'));
  lines.push('Status ujian: ' + cfg.settings.statusUjian + ' · Durasi ' + cfg.settings.durasiMenit + ' menit · Batas peringatan ' + cfg.settings.batasPeringatan);
  lines.push('Zona waktu skrip: ' + tz_() + ' · Zona waktu spreadsheet: ' + ss_().getSpreadsheetTimeZone());
  const admins = Object.keys(readAdminUsers_());
  lines.push('Akun admin: ' + (admins.length ? admins.join(', ') : 'BELUM ADA'));
  const now = Date.now();
  loadSchedule_().forEach(function (e) {
    lines.push('Jadwal ' + e.kelas + ': ' + e.status + (e.tanggal ? ' ' + e.tanggal + ' ' + e.jamMulai + '–' + e.jamSelesai : '') + ' → ' + scheduleState_(e, now));
  });
  if (!cfg.keyComplete) warn.push('Lengkapi kunci jawaban melalui dashboard admin.');
  if (!admins.length) warn.push('Buat akun admin melalui menu "Atur Password Admin".');
  if (tz_() !== ss_().getSpreadsheetTimeZone()) warn.push('Samakan zona waktu skrip & spreadsheet (File › Setelan).');
  studentDataIssues_().forEach(function (i) { warn.push(i); });
  return { lines: lines, warnings: warn };
}

/* ------------------------------------------------------------------ */
/* Fungsi menu                                                         */
/* ------------------------------------------------------------------ */

function menuInitialize() {
  const ui = SpreadsheetApp.getUi();
  try {
    const created = initializeSpreadsheet_();
    ui.alert('Inisialisasi selesai',
      (created.length ? 'Sheet dibuat: ' + created.join(', ') + '.\n\n' : 'Semua sheet sudah tersedia.\n\n') +
      'Langkah berikutnya:\n' +
      '1) Isi DATA_SISWA (KELAS, NO_ABSEN, NAMA) lalu jalankan menu "Buat ID_SISWA Otomatis".\n' +
      '2) Jalankan menu "Atur Password Admin".\n' +
      '3) Deploy sebagai Web App, lalu isi kunci jawaban & jadwal melalui dashboard.',
      ui.ButtonSet.OK);
  } catch (e) {
    ui.alert('Inisialisasi gagal', String(e.message || e), ui.ButtonSet.OK);
  }
}

function menuSetAdminPassword() {
  const ui = SpreadsheetApp.getUi();
  const u = ui.prompt('Atur Password Admin', 'Nama pengguna (mis. guru):', ui.ButtonSet.OK_CANCEL);
  if (u.getSelectedButton() !== ui.Button.OK) return;
  const p1 = ui.prompt('Atur Password Admin', 'Password baru (min. 8 karakter, berisi huruf & angka):', ui.ButtonSet.OK_CANCEL);
  if (p1.getSelectedButton() !== ui.Button.OK) return;
  const p2 = ui.prompt('Atur Password Admin', 'Ulangi password:', ui.ButtonSet.OK_CANCEL);
  if (p2.getSelectedButton() !== ui.Button.OK) return;
  if (p1.getResponseText() !== p2.getResponseText()) {
    ui.alert('Password tidak sama. Silakan ulangi.');
    return;
  }
  try {
    const user = setAdminPassword_(u.getResponseText(), p1.getResponseText());
    audit_('pemilik-spreadsheet', 'ATUR_PASSWORD_ADMIN', 'Akun ' + user + ' dibuat/diperbarui');
    ui.alert('Berhasil', 'Akun "' + user + '" siap digunakan untuk login dashboard.\nPassword disimpan sebagai hash di Script Properties (tidak di spreadsheet).', ui.ButtonSet.OK);
  } catch (e) {
    ui.alert('Gagal', String(e.message || e), ui.ButtonSet.OK);
  }
}

function menuListAdmins() {
  const ui = SpreadsheetApp.getUi();
  const users = readAdminUsers_();
  const names = Object.keys(users);
  if (!names.length) {
    ui.alert('Belum ada akun admin.');
    return;
  }
  const res = ui.prompt('Akun admin: ' + names.join(', '),
    'Untuk MENGHAPUS akun, ketik nama penggunanya lalu OK. Tekan Batal untuk menutup.', ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  const target = normalizeUsername_(res.getResponseText());
  if (!users[target]) {
    ui.alert('Akun "' + target + '" tidak ditemukan.');
    return;
  }
  if (names.length === 1) {
    ui.alert('Tidak dapat menghapus satu-satunya akun admin.');
    return;
  }
  delete users[target];
  writeAdminUsers_(users);
  audit_('pemilik-spreadsheet', 'HAPUS_AKUN_ADMIN', target);
  ui.alert('Akun "' + target + '" dihapus.');
}

function menuGenerateStudentIds() {
  const ui = SpreadsheetApp.getUi();
  try {
    const r = generateStudentIds_();
    ui.alert('DATA_SISWA dirapikan',
      'Total siswa: ' + r.total + '\nID_SISWA baru dibuat: ' + r.created +
      (r.problems.length ? '\n\nPerlu diperiksa:\n- ' + r.problems.slice(0, 20).join('\n- ') : '\n\nTidak ada masalah.'),
      ui.ButtonSet.OK);
  } catch (e) {
    ui.alert('Gagal', String(e.message || e), ui.ButtonSet.OK);
  }
}

function menuHealthCheck() {
  const ui = SpreadsheetApp.getUi();
  try {
    const r = healthReport_();
    ui.alert('Kesiapan Sistem', r.lines.join('\n') +
      (r.warnings.length ? '\n\nPERLU TINDAKAN:\n- ' + r.warnings.join('\n- ') : '\n\nSemua pemeriksaan lolos.'),
      ui.ButtonSet.OK);
  } catch (e) {
    ui.alert('Gagal', String(e.message || e), ui.ButtonSet.OK);
  }
}

function menuClearCache() {
  clearAppCaches_();
  ss_().toast('Cache daftar siswa & konfigurasi dibersihkan.', 'CBT Informatika', 5);
}

/* ------------------------------------------------------------------ */
/* Data uji beban — HANYA untuk salinan spreadsheet uji                */
/* ------------------------------------------------------------------ */

const LOAD_TEST_CLASS = 'UJI';
/** Jumlah peserta fiktif = jumlah siswa terbanyak dalam satu kelas. */
const LOAD_TEST_COUNT = 38;

function createLoadTestData_(count) {
  const n = Math.max(1, Math.min(200, count || LOAD_TEST_COUNT));
  const sh = sheet_(SHEETS.SISWA);
  const existing = readRows_(SHEETS.SISWA).filter(function (r) { return normKelas_(r[2]) === LOAD_TEST_CLASS; }).length;
  if (existing) return { created: 0, existing: existing };
  const rows = [];
  for (let i = 1; i <= n; i++) {
    rows.push([LOAD_TEST_CLASS + '-' + ('00' + i).slice(-3), i, LOAD_TEST_CLASS, 'PESERTA UJI ' + ('0' + i).slice(-2)]);
  }
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, 4).setValues(rows);
  const jadwal = sheet_(SHEETS.JADWAL);
  const hasRow = loadSchedule_().some(function (e) { return e.kelas === LOAD_TEST_CLASS; });
  if (!hasRow) jadwal.appendRow([LOAD_TEST_CLASS, '', '', '', '', STATUS.JADWAL_BUKA, 'Data uji beban']);
  clearAppCaches_();
  return { created: n, existing: 0 };
}

function deleteLoadTestData_() {
  const isTest = function (id) { return /^UJI-\d+$/.test(str_(id)); };
  const removed = {};
  [[SHEETS.SISWA, 0], [SHEETS.HASIL, 1], [SHEETS.SESI, 1], [SHEETS.IZIN, 1], [SHEETS.JADWAL, -1]].forEach(function (spec) {
    const name = spec[0];
    const col = spec[1];
    const sh = sheet_(name);
    const rows = readRows_(name);
    const keep = rows.filter(function (r) {
      return col >= 0 ? !isTest(r[col]) : normKelas_(r[0]) !== LOAD_TEST_CLASS;
    });
    removed[name] = rows.length - keep.length;
    if (removed[name]) {
      sh.getRange(2, 1, rows.length, HEADERS[name].length).clearContent();
      if (keep.length) sh.getRange(2, 1, keep.length, HEADERS[name].length).setValues(keep);
    }
  });
  clearAppCaches_();
  return removed;
}

function menuCreateLoadTestData() {
  const ui = SpreadsheetApp.getUi();
  const res = ui.prompt('Buat data uji (kelas UJI)',
    'Berapa peserta uji yang dibuat? (1–200, kosongkan = ' + LOAD_TEST_COUNT + ')\n\n' +
    '• 1 → untuk mencoba ujian sendiri lewat website. Boleh di spreadsheet utama.\n' +
    '• ' + LOAD_TEST_COUNT + ' → untuk uji beban. HANYA di salinan spreadsheet.\n\n' +
    'Kelas UJI ikut tampil di daftar kelas siswa sampai dihapus lewat menu "Hapus data uji" — ' +
    'hapus sebelum ujian sungguhan dimulai.',
    ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  const text = str_(res.getResponseText());
  const n = text ? toInt_(text, 0) : LOAD_TEST_COUNT;
  if (!/^\d*$/.test(text) || n < 1 || n > 200) {
    ui.alert('Jumlah peserta harus angka 1 sampai 200.');
    return;
  }
  const r = createLoadTestData_(n);
  if (!r.created) {
    ui.alert('Data uji sudah ada (' + r.existing + ' peserta). Jalankan "Hapus data uji" dulu bila ingin membuat ulang.');
  } else if (r.created === 1) {
    ui.alert('1 peserta uji dibuat:\nKelas UJI · PESERTA UJI 01 (UJI-001)\nJadwal kelas UJI sudah dibuka.\n\n' +
      'Setelah selesai mencoba, jalankan menu "Hapus data uji".');
  } else {
    ui.alert(r.created + ' peserta uji dibuat (UJI-001 s.d. UJI-' + ('00' + r.created).slice(-3) + ').');
  }
}

function menuDeleteLoadTestData() {
  const ui = SpreadsheetApp.getUi();
  const ok = ui.alert('Hapus data uji beban',
    'Menghapus seluruh peserta kelas UJI beserta sesi, hasil, dan izinnya. Data siswa sungguhan tidak tersentuh.\n\nLanjutkan?',
    ui.ButtonSet.YES_NO);
  if (ok !== ui.Button.YES) return;
  const r = deleteLoadTestData_();
  ui.alert('Data uji dihapus: ' + Object.keys(r).map(function (k) { return k + ' ' + r[k]; }).join(', '));
}
