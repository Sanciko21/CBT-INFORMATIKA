/**
 * StudentService.gs — Data siswa dari sheet DATA_SISWA.
 *
 * Hanya 4 kolom yang dibaca: ID_SISWA, NO_ABSEN, KELAS, NAMA.
 * Kolom lain (jika ada) diabaikan dan tidak pernah dikirim ke browser.
 * Daftar siswa di-cache 10 menit dan dibersihkan otomatis saat sheet diedit.
 */

function getAllStudents_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get(CACHE_KEYS.STUDENTS);
  if (hit) {
    try { return JSON.parse(hit); } catch (e) { /* baca ulang dari sheet */ }
  }
  const list = [];
  readRows_(SHEETS.SISWA).forEach(function (r) {
    const id = str_(r[0]);
    const no = toInt_(r[1], 0);
    const kelas = normKelas_(r[2]);
    const nama = str_(r[3]);
    if (!id || !kelas || !nama) return;
    list.push({ id: id, noAbsen: no, kelas: kelas, nama: nama });
  });
  list.sort(compareStudent_);
  try {
    cache.put(CACHE_KEYS.STUDENTS, JSON.stringify(list), LIMITS.STUDENT_CACHE_SECONDS);
  } catch (e) {
    console.warn('Daftar siswa terlalu besar untuk cache: ' + e);
  }
  return list;
}

function compareStudent_(a, b) {
  const k = compareKelas_(a.kelas, b.kelas);
  if (k !== 0) return k;
  if (a.noAbsen !== b.noAbsen) return a.noAbsen - b.noAbsen;
  return a.nama.localeCompare(b.nama);
}

function studentMap_() {
  const map = {};
  getAllStudents_().forEach(function (s) { map[s.id] = s; });
  return map;
}

function getStudentOrFail_(id) {
  const sid = str_(id);
  if (!sid || sid.length > 40) fail_('STUDENT_NOT_FOUND', 'Identitas siswa tidak valid. Pilih kembali kelas dan nama.');
  const s = studentMap_()[sid];
  if (!s) fail_('STUDENT_NOT_FOUND', 'Data siswa tidak ditemukan di daftar peserta. Hubungi guru pengawas.');
  return s;
}

function listClasses_() {
  const counts = {};
  getAllStudents_().forEach(function (s) { counts[s.kelas] = (counts[s.kelas] || 0) + 1; });
  return Object.keys(counts).sort(compareKelas_).map(function (k) {
    return { kelas: k, jumlah: counts[k] };
  });
}

/** API publik: daftar siswa satu kelas (urut nomor absen). */
function apiStudents_(p) {
  const kelas = normKelas_(p.kelas);
  if (!kelas) fail_('BAD_REQUEST', 'Kelas wajib dipilih.');
  const students = getAllStudents_()
    .filter(function (s) { return s.kelas === kelas; })
    .map(function (s) { return { id: s.id, noAbsen: s.noAbsen, nama: s.nama }; });
  if (!students.length) fail_('CLASS_NOT_FOUND', 'Belum ada data siswa untuk kelas ' + kelas + '.');
  return { kelas: kelas, students: students };
}

/** Pemeriksaan kualitas DATA_SISWA untuk dashboard & menu kesiapan. */
function studentDataIssues_() {
  const sh = sheet_(SHEETS.SISWA);
  const issues = [];
  const lastCol = sh.getLastColumn();
  if (lastCol > HEADERS.DATA_SISWA.length) {
    const extra = sh.getRange(1, HEADERS.DATA_SISWA.length + 1, 1, lastCol - HEADERS.DATA_SISWA.length)
      .getValues()[0].filter(function (h) { return str_(h); });
    if (extra.length) {
      issues.push('DATA_SISWA memiliki kolom tambahan (' + extra.join(', ') +
        '). Sistem hanya memakai 4 kolom; hapus kolom tambahan yang memuat data pribadi.');
    }
  }
  const rows = readRows_(SHEETS.SISWA);
  const seenId = {};
  const seenPair = {};
  let missingId = 0;
  rows.forEach(function (r, i) {
    const id = str_(r[0]);
    const kelas = normKelas_(r[2]);
    const no = toInt_(r[1], 0);
    const nama = str_(r[3]);
    if (!nama && !id && !kelas) return;
    if (!id) missingId++;
    if (id) {
      if (seenId[id]) issues.push('ID_SISWA ganda: ' + id + ' (baris ' + (i + 2) + ').');
      seenId[id] = true;
    }
    const pair = kelas + '#' + no;
    if (seenPair[pair]) issues.push('Kombinasi kelas & no. absen ganda: ' + kelas + ' no. ' + no + ' (baris ' + (i + 2) + ').');
    seenPair[pair] = true;
    if (!nama) issues.push('Nama kosong pada baris ' + (i + 2) + '.');
    if (!no) issues.push('NO_ABSEN kosong/tidak valid pada baris ' + (i + 2) + '.');
  });
  if (missingId) {
    issues.push(missingId + ' siswa belum memiliki ID_SISWA (tidak akan muncul di daftar). Jalankan menu "Buat ID_SISWA Otomatis".');
  }
  return issues;
}

/**
 * Mengisi ID_SISWA yang kosong (format KELAS-NOABSEN, mis. VIII1-001), merapikan
 * penulisan kelas & nama, lalu mengurutkan berdasarkan kelas dan nomor absen.
 * ID yang sudah ada TIDAK diubah agar hasil ujian tetap terhubung.
 */
function generateStudentIds_() {
  const sh = sheet_(SHEETS.SISWA);
  const rows = readRows_(SHEETS.SISWA).filter(function (r) {
    return str_(r[0]) || str_(r[2]) || str_(r[3]);
  });
  const used = {};
  rows.forEach(function (r) { if (str_(r[0])) used[str_(r[0])] = true; });
  const pairs = {};
  const problems = [];
  let created = 0;

  const cleaned = rows.map(function (r, i) {
    const kelas = normKelas_(r[2]);
    const no = toInt_(r[1], 0);
    const nama = str_(r[3]).replace(/\s+/g, ' ');
    let id = str_(r[0]);
    const pair = kelas + '#' + no;
    if (!kelas || !no || !nama) {
      problems.push('Baris ' + (i + 2) + ': kelas, nomor absen, atau nama belum lengkap.');
    } else if (pairs[pair]) {
      problems.push('Baris ' + (i + 2) + ': ' + kelas + ' no. absen ' + no + ' ganda.');
    }
    pairs[pair] = true;
    if (!id && kelas && no && nama) {
      const candidate = kelasCode_(kelas) + '-' + ('00' + no).slice(-3);
      if (used[candidate]) {
        problems.push('Baris ' + (i + 2) + ': ID ' + candidate + ' sudah dipakai siswa lain; isi ID secara manual.');
      } else {
        id = candidate;
        used[id] = true;
        created++;
      }
    }
    return [id, no || '', kelas, nama];
  });

  cleaned.sort(function (a, b) {
    const k = compareKelas_(a[2], b[2]);
    return k !== 0 ? k : (Number(a[1]) || 0) - (Number(b[1]) || 0);
  });

  const last = sh.getLastRow();
  if (last >= 2) sh.getRange(2, 1, last - 1, HEADERS.DATA_SISWA.length).clearContent();
  if (cleaned.length) sh.getRange(2, 1, cleaned.length, HEADERS.DATA_SISWA.length).setValues(cleaned);
  clearAppCaches_();
  return { total: cleaned.length, created: created, problems: problems };
}

function clearAppCaches_() {
  CacheService.getScriptCache().removeAll([
    CACHE_KEYS.STUDENTS, CACHE_KEYS.BOOTSTRAP, CACHE_KEYS.CONFIG, CACHE_KEYS.SCHEDULE,
  ]);
}
