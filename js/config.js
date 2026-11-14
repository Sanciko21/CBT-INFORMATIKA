/**
 * config.js — SATU-SATUNYA tempat konfigurasi frontend.
 *
 * Ganti API_URL dengan URL Web App Google Apps Script hasil deploy
 * (berakhiran /exec). Lihat README bagian "Konfigurasi URL Web App".
 *
 * JANGAN menaruh password, token admin, atau kunci jawaban di file ini —
 * file ini dapat dibaca siapa pun yang membuka website.
 */
export const CONFIG = Object.freeze({
  API_URL: 'https://script.google.com/macros/s/AKfycbx9yeQNHjBG1O9SQAjCWELotEHpTkFy-s42Hl6Z4q8fVGDMBXMe_71iJwKhMwPwPitb5g/exec',

  /** Batas waktu satu permintaan (ms). Apps Script bisa lambat saat ramai. */
  REQUEST_TIMEOUT_MS: 45000,
  /** Jumlah percobaan ulang otomatis untuk gangguan jaringan / server sibuk. */
  MAX_RETRIES: 6,
  /** Interval sinkronisasi ringan selama ujian (ms). Bukan polling per detik. */
  HEARTBEAT_MS: 150000,
  /** Zona waktu sekolah untuk tampilan tanggal/jam (server tetap sumber kebenaran). */
  SCHOOL_TIMEZONE: 'Asia/Makassar',
  APP_VERSION: '1.0.0',
});

/**
 * URL valid: https://script.google.com/macros/s/<ID>/exec
 *        atau https://script.google.com/a/macros/<domain-sekolah>/s/<ID>/exec (akun Google Workspace)
 *        atau path relatif (server pengembangan lokal).
 */
export function isApiConfigured() {
  const url = CONFIG.API_URL;
  if (url.includes('GANTI_DENGAN')) return false;
  if (url.startsWith('/')) return true;
  return /^https:\/\/script\.google\.com\/(a\/macros\/[^/]+|macros)\/s\/[^/]+\/exec$/.test(url);
}
