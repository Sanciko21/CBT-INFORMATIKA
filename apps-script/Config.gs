/**
 * Config.gs — Konstanta aplikasi, skema sheet, dan nilai bawaan.
 *
 * File ini hanya berisi deklarasi. Jangan menaruh kredensial, password,
 * atau kunci jawaban di sini. Kunci jawaban disimpan di sheet KONFIGURASI,
 * kredensial admin disimpan (dalam bentuk hash) di Script Properties.
 */

const APP_VERSION = '1.0.0';

const APP = {
  NAME: 'DIGITAL ASSESSMENT — CBT INFORMATIKA',
  SUBTITLE: 'Bab IV: Jejak Bermedia Digital',
  MAPEL: 'Informatika',
  JENJANG: 'SMP/MTs Kelas VIII · Kurikulum Merdeka',
  TOTAL_QUESTIONS: 40,
  QUESTIONS_PER_PAGE: 10,
  CHOICES: ['A', 'B', 'C', 'D'],
  DEFAULT_TIMEZONE: 'Asia/Makassar',
};

const SHEETS = {
  SISWA: 'DATA_SISWA',
  HASIL: 'HASIL_UJIAN',
  KONFIG: 'KONFIGURASI',
  SESI: 'SESI_UJIAN',
  JADWAL: 'JADWAL',
  IZIN: 'IZIN_SUSULAN',
  LOG: 'LOG_AUDIT',
};

/** Urutan kolom setiap sheet. Jangan mengubah urutan kolom di spreadsheet. */
const HEADERS = {
  DATA_SISWA: ['ID_SISWA', 'NO_ABSEN', 'KELAS', 'NAMA'],
  HASIL_UJIAN: [
    'TIMESTAMP', 'ID_SISWA', 'NAMA', 'KELAS', 'NO_ABSEN', 'JUMLAH_BENAR', 'JUMLAH_SALAH',
    'TIDAK_DIJAWAB', 'NILAI', 'DURASI', 'STATUS', 'JUMLAH_PELANGGARAN', 'STATUS_PENGAWASAN',
    'JENIS_UJIAN', 'ID_SESI',
  ],
  KONFIGURASI: ['KUNCI', 'NILAI', 'KETERANGAN'],
  SESI_UJIAN: [
    'ID_SESI', 'ID_SISWA', 'KELAS', 'WAKTU_MULAI', 'WAKTU_BERAKHIR', 'STATUS_SESI', 'JENIS_UJIAN',
    'JUMLAH_PELANGGARAN', 'STATUS_PENGAWASAN', 'NAMA', 'NO_ABSEN', 'WAKTU_SELESAI', 'TOKEN_HASH',
    'ID_IZIN', 'CATATAN',
  ],
  JADWAL: ['KELAS', 'HARI', 'TANGGAL', 'JAM_MULAI', 'JAM_SELESAI', 'STATUS', 'KETERANGAN'],
  IZIN_SUSULAN: [
    'ID_IZIN', 'ID_SISWA', 'NAMA', 'KELAS', 'JENIS', 'MULAI_AKSES', 'BATAS_AKSES', 'DURASI_MENIT',
    'STATUS', 'ALASAN', 'DIBUAT_OLEH', 'DIBUAT_PADA', 'DIGUNAKAN_PADA', 'ID_SESI',
  ],
  LOG_AUDIT: ['WAKTU', 'PENGGUNA', 'AKSI', 'DETAIL'],
};

/** Nilai status yang dipakai di seluruh sistem. */
const STATUS = {
  SESI_AKTIF: 'AKTIF',
  SESI_SELESAI: 'SELESAI',
  SESI_DIBATALKAN: 'DIBATALKAN',

  HASIL_SELESAI: 'SELESAI',
  HASIL_WAKTU_HABIS: 'SELESAI_WAKTU_HABIS',
  HASIL_BATAS_PELANGGARAN: 'SELESAI_BATAS_PELANGGARAN',
  HASIL_TERLAMBAT: 'TERLAMBAT',
  HASIL_DIGANTIKAN: 'DIGANTIKAN',

  PENGAWASAN_NORMAL: 'NORMAL',
  PENGAWASAN_PERIKSA: 'PERLU_PEMERIKSAAN',

  JENIS_UTAMA: 'UTAMA',
  JENIS_SUSULAN: 'SUSULAN',

  IZIN_SUSULAN: 'SUSULAN',
  IZIN_PENGULANGAN: 'PENGULANGAN',
  IZIN_AKTIF: 'AKTIF',
  IZIN_DIGUNAKAN: 'DIGUNAKAN',
  IZIN_DICABUT: 'DICABUT',

  JADWAL_TUTUP: 'TUTUP',
  JADWAL_BUKA: 'BUKA',
  JADWAL_TERJADWAL: 'TERJADWAL',
};

/** Baris bawaan sheet KONFIGURASI: [KUNCI, NILAI, KETERANGAN]. */
function defaultConfigRows_() {
  const rows = [
    ['STATUS_UJIAN', 'AKTIF', 'AKTIF = siswa dapat masuk sesuai jadwal/izin. NONAKTIF = seluruh akses siswa ditutup.'],
    ['DURASI_MENIT', 80, 'Durasi ujian setiap peserta (menit).'],
    ['MASA_TENGGANG_MENIT', 10, 'Toleransi pengiriman setelah waktu habis karena gangguan jaringan (menit). Lewat dari ini hasil ditandai TERLAMBAT.'],
    ['DETEKSI_TAB', 'YA', 'YA/TIDAK — catat pelanggaran saat siswa meninggalkan tab ujian.'],
    ['DETEKSI_FULLSCREEN', 'YA', 'YA/TIDAK — wajib fullscreen dan catat pelanggaran saat keluar fullscreen.'],
    ['SUARA_PERINGATAN', 'YA', 'YA/TIDAK — bunyikan suara saat peringatan muncul.'],
    ['BATAS_PERINGATAN', 10, 'Jumlah peringatan sebelum status pengawasan menjadi PERLU_PEMERIKSAAN.'],
    ['KEBIJAKAN_BATAS', 'TANDAI_PEMERIKSAAN', 'TANDAI_PEMERIKSAAN (bawaan, ujian tetap berlanjut) atau TANDAI_DAN_KUMPULKAN.'],
    ['TAMPILKAN_NILAI', 'YA', 'YA/TIDAK — tampilkan nilai kepada siswa setelah ujian dikumpulkan.'],
    ['KUNCI_DIPERBARUI', '', 'Diisi otomatis saat kunci jawaban disimpan melalui dashboard.'],
  ];
  for (let i = 1; i <= APP.TOTAL_QUESTIONS; i++) {
    rows.push([keyName_(i), '', 'Kunci jawaban soal ' + i + ' (A/B/C/D). Diisi guru melalui dashboard.']);
  }
  return rows;
}

function keyName_(no) {
  return 'KUNCI_' + (no < 10 ? '0' : '') + no;
}

/** Jadwal utama bawaan. Tanggal & jam sengaja dikosongkan — diatur guru di dashboard. */
function defaultScheduleRows_() {
  return [
    ['VIII.10', 'Senin', '', '', '', STATUS.JADWAL_TUTUP, 'Jadwal utama'],
    ['VIII.11', 'Senin', '', '', '', STATUS.JADWAL_TUTUP, 'Jadwal utama'],
    ['VIII.9', 'Senin', '', '', '', STATUS.JADWAL_TUTUP, 'Jadwal utama'],
    ['VIII.4', 'Selasa', '', '', '', STATUS.JADWAL_TUTUP, 'Jadwal utama'],
    ['VIII.5', 'Selasa', '', '', '', STATUS.JADWAL_TUTUP, 'Jadwal utama'],
    ['VIII.1', 'Rabu', '', '', '', STATUS.JADWAL_TUTUP, 'Jadwal utama'],
    ['VIII.8', 'Rabu', '', '', '', STATUS.JADWAL_TUTUP, 'Jadwal utama'],
    ['VIII.7', 'Kamis', '', '', '', STATUS.JADWAL_TUTUP, 'Jadwal utama'],
    ['VIII.3', 'Kamis', '', '', '', STATUS.JADWAL_TUTUP, 'Jadwal utama'],
    ['VIII.6', 'Kamis', '', '', '', STATUS.JADWAL_TUTUP, 'Jadwal utama'],
    ['VIII.2', 'Jumat', '', '', '', STATUS.JADWAL_TUTUP, 'Jadwal utama'],
  ];
}

const CACHE_KEYS = {
  STUDENTS: 'cbt_students_v1',
  BOOTSTRAP: 'cbt_bootstrap_v1',
  CONFIG: 'cbt_config_v1',
  SCHEDULE: 'cbt_schedule_v1',
};

const LIMITS = {
  MAX_PAYLOAD_CHARS: 100000,
  LOCK_WAIT_MS: 28000,
  STUDENT_CACHE_SECONDS: 600,
  BOOTSTRAP_CACHE_SECONDS: 60,
  /** Cache pengaturan & jadwal untuk jalur siswa. Dibersihkan otomatis saat guru mengubahnya. */
  CONFIG_CACHE_SECONDS: 60,
  ADMIN_SESSION_SECONDS: 6 * 60 * 60,
  LOGIN_MAX_FAILS_PER_USER: 5,
  LOGIN_MAX_FAILS_GLOBAL: 30,
  LOGIN_LOCK_SECONDS: 15 * 60,
  PASSWORD_MIN_LENGTH: 8,
  PBKDF2_ITERATIONS: 1000,
  MAX_VIOLATIONS_RECORDED: 999,
};
