/**
 * Utils.gs — Utilitas umum: error, akses sheet, waktu, kriptografi ringan, validasi.
 */

class AppError extends Error {
  constructor(code, message, retryable, extra) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.retryable = !!retryable;
    this.extra = extra || null;
  }
}

function fail_(code, message, retryable, extra) {
  throw new AppError(code, message, retryable, extra);
}

/* ------------------------------------------------------------------ */
/* Spreadsheet                                                         */
/* ------------------------------------------------------------------ */

let SS_MEMO_ = null;
const COLS_MEMO_ = {};
const SHEET_MEMO_ = {};

/**
 * Mengembalikan spreadsheet database. Jika Script Property SPREADSHEET_ID diisi,
 * spreadsheet tersebut yang dipakai (untuk skrip standalone). Jika kosong,
 * dipakai spreadsheet induk (skrip terikat / container-bound).
 */
function ss_() {
  if (SS_MEMO_) return SS_MEMO_;
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  SS_MEMO_ = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!SS_MEMO_) fail_('NOT_INITIALIZED', 'Spreadsheet database tidak ditemukan. Periksa pengaturan SPREADSHEET_ID.');
  return SS_MEMO_;
}

/** Objek sheet diingat selama satu eksekusi agar tidak berulang kali meminta ke server Google. */
function sheet_(name) {
  if (SHEET_MEMO_[name]) return SHEET_MEMO_[name];
  const sh = ss_().getSheetByName(name);
  if (!sh) fail_('NOT_INITIALIZED', 'Sheet ' + name + ' belum tersedia. Jalankan menu "CBT Informatika › Inisialisasi Spreadsheet".');
  SHEET_MEMO_[name] = sh;
  return sh;
}

/**
 * Membaca nilai dari CacheService; bila belum ada, memanggil loader() lalu menyimpannya.
 * Dipakai untuk data yang jarang berubah (pengaturan, jadwal) di jalur siswa.
 */
function cachedJson_(key, seconds, loader) {
  const cache = CacheService.getScriptCache();
  const hit = cache.get(key);
  if (hit) {
    try { return JSON.parse(hit); } catch (e) { /* muat ulang dari sheet */ }
  }
  const value = loader();
  try { cache.put(key, JSON.stringify(value), seconds); } catch (e) { /* abaikan */ }
  return value;
}

/** Peta nama kolom → indeks (0-based) untuk sheet tertentu. */
function cols_(name) {
  if (!COLS_MEMO_[name]) {
    const map = {};
    HEADERS[name].forEach(function (h, i) { map[h] = i; });
    COLS_MEMO_[name] = map;
  }
  return COLS_MEMO_[name];
}

/** Membaca seluruh baris data (tanpa header) sebanyak kolom skema. */
function readRows_(name) {
  const sh = sheet_(name);
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, HEADERS[name].length).getValues();
}

/**
 * Mencari baris berdasarkan nilai persis pada satu kolom menggunakan TextFinder
 * (jauh lebih cepat daripada membaca seluruh sheet untuk setiap permintaan).
 * @return {Array<{row:number, values:Array}>}
 */
function findRows_(name, colName, value) {
  const sh = sheet_(name);
  const last = sh.getLastRow();
  if (last < 2 || value === '' || value === null || value === undefined) return [];
  const width = HEADERS[name].length;
  const col = cols_(name)[colName] + 1;
  const ranges = sh.getRange(2, col, last - 1, 1)
    .createTextFinder(String(value))
    .matchEntireCell(true)
    .matchCase(true)
    .findAll();
  return ranges.map(function (r) {
    const row = r.getRow();
    return { row: row, values: sh.getRange(row, 1, 1, width).getValues()[0] };
  });
}

function appendRows_(name, rows) {
  if (!rows.length) return;
  const sh = sheet_(name);
  // Satu baris: appendRow bersifat atomik dan hanya satu kali permintaan ke server Google.
  if (rows.length === 1) {
    sh.appendRow(rows[0]);
    return;
  }
  const start = sh.getLastRow() + 1;
  const needed = start + rows.length - 1 - sh.getMaxRows();
  if (needed > 0) sh.insertRowsAfter(sh.getMaxRows(), needed + 200);
  sh.getRange(start, 1, rows.length, rows[0].length).setValues(rows);
}

/** Melindungi sel dari interpretasi rumus (formula injection). */
function safeCell_(v) {
  const s = String(v === null || v === undefined ? '' : v);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

/* ------------------------------------------------------------------ */
/* Lock                                                                */
/* ------------------------------------------------------------------ */

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(LIMITS.LOCK_WAIT_MS)) {
    fail_('SERVER_BUSY', 'Server sedang melayani banyak peserta. Mencoba kembali…', true);
  }
  try {
    const out = fn();
    SpreadsheetApp.flush();
    return out;
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Waktu                                                               */
/* ------------------------------------------------------------------ */

function tz_() {
  return Session.getScriptTimeZone() || APP.DEFAULT_TIMEZONE;
}

function fmtDate_(date, pattern) {
  return Utilities.formatDate(date, tz_(), pattern);
}

function todayStr_(now) {
  return fmtDate_(now ? new Date(now) : new Date(), 'yyyy-MM-dd');
}

/** Normalisasi nilai sel tanggal → 'yyyy-MM-dd' atau ''. */
function normDate_(v) {
  if (v instanceof Date) return fmtDate_(v, 'yyyy-MM-dd');
  const s = String(v === null || v === undefined ? '' : v).trim();
  if (!s) return '';
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return m[1] + '-' + pad2_(m[2]) + '-' + pad2_(m[3]);
  m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (m) return m[3] + '-' + pad2_(m[2]) + '-' + pad2_(m[1]);
  return '';
}

/** Normalisasi nilai sel jam → 'HH:mm' atau ''. */
function normTime_(v) {
  if (v instanceof Date) return fmtDate_(v, 'HH:mm');
  const s = String(v === null || v === undefined ? '' : v).trim();
  const m = s.match(/^(\d{1,2})[:.](\d{2})$/);
  if (!m) return '';
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return '';
  return pad2_(h) + ':' + pad2_(mi);
}

function pad2_(n) {
  n = String(n);
  return n.length < 2 ? '0' + n : n;
}

/** Mengubah 'yyyy-MM-dd' + 'HH:mm' (zona waktu skrip) → Date. */
function parseLocal_(dateStr, timeStr) {
  return Utilities.parseDate(dateStr + ' ' + timeStr, tz_(), 'yyyy-MM-dd HH:mm');
}

/** Mengubah 'yyyy-MM-ddTHH:mm' (input datetime-local) → Date atau null. */
function parseDateTimeInput_(s) {
  const m = String(s || '').trim().match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
  if (!m) return null;
  return parseLocal_(m[1], m[2]);
}

function toMillis_(v) {
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'number') return v;
  const s = String(v || '').trim();
  if (!s) return 0;
  const d = new Date(s);
  return isNaN(d.getTime()) ? 0 : d.getTime();
}

function formatDuration_(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return pad2_(m) + ':' + pad2_(s);
}

function durationToSeconds_(text) {
  const m = String(text || '').match(/^(\d+):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
}

/* ------------------------------------------------------------------ */
/* Kriptografi ringan                                                  */
/* ------------------------------------------------------------------ */

function bytesToHex_(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i] & 0xff;
    out += (b < 16 ? '0' : '') + b.toString(16);
  }
  return out;
}

function hexToBytes_(hex) {
  const out = [];
  for (let i = 0; i < hex.length; i += 2) {
    const b = parseInt(hex.substr(i, 2), 16);
    out.push(b > 127 ? b - 256 : b);
  }
  return out;
}

function sha256Hex_(text) {
  return bytesToHex_(Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8));
}

/** Token acak 256-bit (heksadesimal). */
function randomHex_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

function safeEqual_(a, b) {
  a = String(a || '');
  b = String(b || '');
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* ------------------------------------------------------------------ */
/* Validasi & konversi                                                 */
/* ------------------------------------------------------------------ */

function str_(v) {
  return String(v === null || v === undefined ? '' : v).trim();
}

function toInt_(v, fallback) {
  const n = parseInt(v, 10);
  return isNaN(n) ? (fallback === undefined ? 0 : fallback) : n;
}

function clampInt_(v, min, max, fallback) {
  const n = toInt_(v, fallback);
  return Math.min(max, Math.max(min, n));
}

function isYes_(v) {
  return /^(YA|Y|YES|TRUE|1|AKTIF|ON)$/i.test(str_(v));
}

/** 'VIII. 1' / 'viii.1' / 'VIII1' → 'VIII.1'. Nilai lain (mis. 'UJI') diseragamkan huruf besar. */
function normKelas_(v) {
  const s = str_(v).toUpperCase().replace(/\s+/g, '');
  const m = s.match(/^VIII\.?(\d{1,2})$/);
  return m ? 'VIII.' + Number(m[1]) : s;
}

/** Kode kelas untuk ID_SISWA: 'VIII.10' → 'VIII10'. */
function kelasCode_(kelas) {
  return normKelas_(kelas).replace(/[^A-Z0-9]/g, '');
}

function kelasSortKey_(kelas) {
  const m = String(kelas).match(/(\d+)$/);
  return m ? Number(m[1]) : 9999;
}

function compareKelas_(a, b) {
  const d = kelasSortKey_(a) - kelasSortKey_(b);
  return d !== 0 ? d : String(a).localeCompare(String(b));
}

function isValidToken_(t) {
  return typeof t === 'string' && /^[a-f0-9]{32,128}$/.test(t);
}
