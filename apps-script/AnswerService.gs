/**
 * AnswerService.gs — Konfigurasi ujian, kunci jawaban, validasi jawaban, dan penilaian.
 *
 * Kunci jawaban hanya dibaca di server (penilaian) dan oleh admin terautentikasi.
 * Tidak ada fungsi publik yang mengembalikan kunci jawaban.
 */

/**
 * Membaca sheet KONFIGURASI sekali dan memisahkan pengaturan dari kunci jawaban.
 * @return {{settings:Object, key:string[], keyFilled:number, keyComplete:boolean, keyUpdatedAt:string}}
 */
function loadConfig_() {
  const raw = {};
  readRows_(SHEETS.KONFIG).forEach(function (r) {
    const k = str_(r[0]).toUpperCase();
    if (k) raw[k] = r[1];
  });
  const key = [];
  for (let i = 1; i <= APP.TOTAL_QUESTIONS; i++) key.push(normChoice_(raw[keyName_(i)]));
  const filled = key.filter(Boolean).length;
  const yesDefault = function (v) { return v === undefined || str_(v) === '' ? true : isYes_(v); };
  const policy = str_(raw.KEBIJAKAN_BATAS).toUpperCase() === 'TANDAI_DAN_KUMPULKAN'
    ? 'TANDAI_DAN_KUMPULKAN' : 'TANDAI_PEMERIKSAAN';
  const updated = raw.KUNCI_DIPERBARUI instanceof Date
    ? fmtDate_(raw.KUNCI_DIPERBARUI, 'yyyy-MM-dd HH:mm') : str_(raw.KUNCI_DIPERBARUI);
  return {
    settings: {
      statusUjian: str_(raw.STATUS_UJIAN).toUpperCase() === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF',
      durasiMenit: clampInt_(raw.DURASI_MENIT, 5, 300, 80),
      masaTenggangMenit: clampInt_(raw.MASA_TENGGANG_MENIT, 0, 120, 10),
      deteksiTab: yesDefault(raw.DETEKSI_TAB),
      deteksiFullscreen: yesDefault(raw.DETEKSI_FULLSCREEN),
      suaraPeringatan: yesDefault(raw.SUARA_PERINGATAN),
      batasPeringatan: clampInt_(raw.BATAS_PERINGATAN, 1, 100, 10),
      kebijakanBatas: policy,
      tampilkanNilai: yesDefault(raw.TAMPILKAN_NILAI),
    },
    key: key,
    keyFilled: filled,
    keyComplete: filled === APP.TOTAL_QUESTIONS,
    keyUpdatedAt: updated,
  };
}

/**
 * loadConfig_ ber-cache untuk jalur siswa (checkAccess, startExam, submitExam).
 * Cache dibersihkan saat guru menyimpan pengaturan/kunci di dashboard atau mengedit
 * sheet KONFIGURASI (onEdit), dan kedaluwarsa sendiri dalam 60 detik.
 * Dashboard admin tetap membaca langsung dari sheet.
 */
function cachedConfig_() {
  return cachedJson_(CACHE_KEYS.CONFIG, LIMITS.CONFIG_CACHE_SECONDS, loadConfig_);
}

function normChoice_(v) {
  const s = str_(v).toUpperCase();
  return APP.CHOICES.indexOf(s) >= 0 ? s : '';
}

/** Pengaturan anti-cheat yang aman dikirim ke peserta. */
function antiCheatPublic_(settings) {
  return {
    detectTab: settings.deteksiTab,
    detectFullscreen: settings.deteksiFullscreen,
    sound: settings.suaraPeringatan,
    maxWarnings: settings.batasPeringatan,
    policy: settings.kebijakanBatas,
  };
}

/**
 * Menulis beberapa pasangan KUNCI → NILAI ke sheet KONFIGURASI dalam satu operasi.
 * Kunci yang belum ada ditambahkan di akhir sheet.
 */
function writeConfigValues_(updates) {
  const sh = sheet_(SHEETS.KONFIG);
  const last = sh.getLastRow();
  const n = Math.max(0, last - 1);
  const keys = n ? sh.getRange(2, 1, n, 1).getValues() : [];
  const values = n ? sh.getRange(2, 2, n, 1).getValues() : [];
  const index = {};
  keys.forEach(function (r, i) { index[str_(r[0]).toUpperCase()] = i; });
  const appended = [];
  Object.keys(updates).forEach(function (k) {
    if (index[k] !== undefined) values[index[k]][0] = updates[k];
    else appended.push([k, updates[k], '']);
  });
  if (n) sh.getRange(2, 2, n, 1).setValues(values);
  if (appended.length) sh.getRange(last + 1, 1, appended.length, 3).setValues(appended);
}

/**
 * Validasi struktur jawaban peserta: tepat 40 elemen, masing-masing A/B/C/D atau kosong.
 * @return {string[]}
 */
function normalizeAnswers_(answers) {
  if (!Array.isArray(answers) || answers.length !== APP.TOTAL_QUESTIONS) {
    fail_('INVALID_ANSWERS', 'Struktur jawaban tidak valid (harus ' + APP.TOTAL_QUESTIONS + ' jawaban).');
  }
  return answers.map(function (a) {
    if (a === null || a === undefined || a === '') return '';
    const s = String(a).toUpperCase();
    if (APP.CHOICES.indexOf(s) < 0) fail_('INVALID_ANSWERS', 'Terdapat pilihan jawaban yang tidak valid.');
    return s;
  });
}

/**
 * Penilaian: benar = 1, salah = 0, kosong = 0.
 * NILAI = round(benar / 40 × 100). Dihitung dari bilangan bulat agar pembulatan .5 konsisten.
 */
function scoreAnswers_(answers, key) {
  let benar = 0;
  let salah = 0;
  let kosong = 0;
  for (let i = 0; i < APP.TOTAL_QUESTIONS; i++) {
    if (!answers[i]) kosong++;
    else if (answers[i] === key[i]) benar++;
    else salah++;
  }
  return {
    benar: benar,
    salah: salah,
    kosong: kosong,
    nilai: Math.round((benar * 100) / APP.TOTAL_QUESTIONS),
  };
}
