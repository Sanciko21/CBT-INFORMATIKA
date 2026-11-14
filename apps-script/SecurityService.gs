/**
 * SecurityService.gs — Autentikasi guru/admin, hashing password, sesi admin,
 * pembatasan percobaan login, dan verifikasi token perangkat peserta.
 *
 * - Password admin TIDAK disimpan di spreadsheet. Yang disimpan hanyalah
 *   salt + hash PBKDF2-HMAC-SHA256 di Script Properties (ADMIN_USERS).
 * - Token sesi admin acak 256-bit; yang disimpan di CacheService hanya hash-nya,
 *   dengan masa berlaku maksimal 6 jam.
 * - Token perangkat peserta dibuat oleh browser; server hanya menyimpan hash SHA-256.
 */

const ADMIN_USERS_PROP = 'ADMIN_USERS';

/* ------------------------------------------------------------------ */
/* Password hashing                                                    */
/* ------------------------------------------------------------------ */

function pbkdf2Hex_(password, saltHex, iterations) {
  const key = Utilities.newBlob(String(password)).getBytes();
  const salt = hexToBytes_(saltHex);
  let u = Utilities.computeHmacSha256Signature(salt.concat([0, 0, 0, 1]), key);
  const t = u.slice();
  for (let i = 1; i < iterations; i++) {
    u = Utilities.computeHmacSha256Signature(u, key);
    for (let j = 0; j < t.length; j++) t[j] = t[j] ^ u[j];
  }
  return bytesToHex_(t);
}

function readAdminUsers_() {
  const raw = PropertiesService.getScriptProperties().getProperty(ADMIN_USERS_PROP);
  if (!raw) return {};
  try { return JSON.parse(raw) || {}; } catch (e) { return {}; }
}

function writeAdminUsers_(users) {
  PropertiesService.getScriptProperties().setProperty(ADMIN_USERS_PROP, JSON.stringify(users));
}

function normalizeUsername_(u) {
  return str_(u).toLowerCase();
}

/** Membuat / mengganti password akun admin. Dipanggil dari menu spreadsheet. */
function setAdminPassword_(username, password) {
  const user = normalizeUsername_(username);
  if (!/^[a-z0-9._-]{3,32}$/.test(user)) {
    fail_('BAD_USERNAME', 'Nama pengguna 3–32 karakter: huruf kecil, angka, titik, garis bawah, atau tanda hubung.');
  }
  validatePasswordStrength_(password);
  const users = readAdminUsers_();
  const salt = randomHex_().slice(0, 32);
  users[user] = {
    salt: salt,
    hash: pbkdf2Hex_(password, salt, LIMITS.PBKDF2_ITERATIONS),
    iter: LIMITS.PBKDF2_ITERATIONS,
    updatedAt: new Date().toISOString(),
  };
  writeAdminUsers_(users);
  return user;
}

function validatePasswordStrength_(password) {
  const p = String(password || '');
  if (p.length < LIMITS.PASSWORD_MIN_LENGTH) {
    fail_('WEAK_PASSWORD', 'Password minimal ' + LIMITS.PASSWORD_MIN_LENGTH + ' karakter.');
  }
  if (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) {
    fail_('WEAK_PASSWORD', 'Password harus memuat huruf dan angka.');
  }
}

function verifyPassword_(record, password) {
  if (!record || !record.salt || !record.hash) return false;
  const h = pbkdf2Hex_(password, record.salt, record.iter || LIMITS.PBKDF2_ITERATIONS);
  return safeEqual_(h, record.hash);
}

/* ------------------------------------------------------------------ */
/* Rate limiting login                                                 */
/* ------------------------------------------------------------------ */

function loginFailKey_(user) {
  return 'cbt_lf_' + sha256Hex_(user).slice(0, 24);
}

function checkLoginAllowed_(user) {
  const cache = CacheService.getScriptCache();
  const userFails = toInt_(cache.get(loginFailKey_(user)), 0);
  const globalFails = toInt_(cache.get('cbt_lf_global'), 0);
  if (userFails >= LIMITS.LOGIN_MAX_FAILS_PER_USER || globalFails >= LIMITS.LOGIN_MAX_FAILS_GLOBAL) {
    fail_('LOGIN_LOCKED', 'Terlalu banyak percobaan login gagal. Coba lagi dalam 15 menit.');
  }
}

function recordLoginFail_(user) {
  const cache = CacheService.getScriptCache();
  const k = loginFailKey_(user);
  cache.put(k, String(toInt_(cache.get(k), 0) + 1), LIMITS.LOGIN_LOCK_SECONDS);
  cache.put('cbt_lf_global', String(toInt_(cache.get('cbt_lf_global'), 0) + 1), LIMITS.LOGIN_LOCK_SECONDS);
}

function clearLoginFails_(user) {
  CacheService.getScriptCache().remove(loginFailKey_(user));
}

/* ------------------------------------------------------------------ */
/* Sesi admin                                                          */
/* ------------------------------------------------------------------ */

function adminSessionKey_(token) {
  return 'cbt_adm_' + sha256Hex_(token);
}

function apiAdminLogin_(p) {
  const user = normalizeUsername_(p.username);
  const password = String(p.password || '');
  if (!user || !password) fail_('BAD_REQUEST', 'Nama pengguna dan password wajib diisi.');
  if (password.length > 200) fail_('BAD_REQUEST', 'Password terlalu panjang.');
  checkLoginAllowed_(user);

  const users = readAdminUsers_();
  if (!Object.keys(users).length) {
    fail_('ADMIN_NOT_SET', 'Akun admin belum dibuat. Buka spreadsheet lalu pilih menu "CBT Informatika › Atur Password Admin".');
  }
  if (!verifyPassword_(users[user], password)) {
    recordLoginFail_(user);
    Utilities.sleep(600);
    fail_('LOGIN_FAILED', 'Nama pengguna atau password salah.');
  }
  clearLoginFails_(user);

  const token = randomHex_();
  const exp = Date.now() + LIMITS.ADMIN_SESSION_SECONDS * 1000;
  CacheService.getScriptCache().put(
    adminSessionKey_(token), JSON.stringify({ user: user, exp: exp }), LIMITS.ADMIN_SESSION_SECONDS);
  audit_(user, 'LOGIN', 'Login dashboard berhasil');
  return { token: token, username: user, expiresAt: exp };
}

/** Wajib dipanggil di awal setiap endpoint admin. */
function requireAdmin_(p) {
  const token = p && p.token;
  if (!isValidToken_(token)) fail_('AUTH_REQUIRED', 'Silakan login sebagai guru/admin.');
  const raw = CacheService.getScriptCache().get(adminSessionKey_(token));
  if (!raw) fail_('AUTH_EXPIRED', 'Sesi login berakhir. Silakan login kembali.');
  const s = JSON.parse(raw);
  if (!s.exp || Date.now() > s.exp) {
    CacheService.getScriptCache().remove(adminSessionKey_(token));
    fail_('AUTH_EXPIRED', 'Sesi login berakhir. Silakan login kembali.');
  }
  const users = readAdminUsers_();
  if (!users[s.user]) fail_('AUTH_EXPIRED', 'Akun tidak lagi terdaftar. Silakan login kembali.');
  return s;
}

function apiAdminLogout_(p) {
  if (isValidToken_(p.token)) CacheService.getScriptCache().remove(adminSessionKey_(p.token));
  return { loggedOut: true };
}

function apiAdminMe_(p) {
  const s = requireAdmin_(p);
  return { username: s.user, expiresAt: s.exp };
}

function apiAdminChangePassword_(p) {
  const s = requireAdmin_(p);
  const users = readAdminUsers_();
  if (!verifyPassword_(users[s.user], p.oldPassword)) {
    recordLoginFail_(s.user);
    fail_('LOGIN_FAILED', 'Password lama tidak sesuai.');
  }
  if (String(p.newPassword || '') === String(p.oldPassword || '')) {
    fail_('WEAK_PASSWORD', 'Password baru harus berbeda dari password lama.');
  }
  setAdminPassword_(s.user, p.newPassword);
  audit_(s.user, 'GANTI_PASSWORD', 'Password akun diganti');
  return { changed: true };
}

/* ------------------------------------------------------------------ */
/* Token perangkat peserta                                             */
/* ------------------------------------------------------------------ */

function deviceHash_(token) {
  return isValidToken_(token) ? sha256Hex_('dev:' + token) : '';
}

/* ------------------------------------------------------------------ */
/* Log audit                                                           */
/* ------------------------------------------------------------------ */

function audit_(user, action, detail) {
  try {
    sheet_(SHEETS.LOG).appendRow([new Date(), safeCell_(user), safeCell_(action), safeCell_(detail)]);
  } catch (e) {
    console.error('Gagal menulis log audit: ' + e);
  }
}
