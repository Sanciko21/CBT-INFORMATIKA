/**
 * api.js — Klien API ke Google Apps Script Web App.
 *
 * - POST dengan Content-Type text/plain → "simple request", tanpa preflight CORS.
 * - Redirect 302 Apps Script → script.googleusercontent.com diikuti otomatis.
 * - Percobaan ulang bertahap (exponential backoff + jitter) untuk gangguan jaringan
 *   dan server sibuk. Semua aksi siswa yang mengubah data bersifat idempotent di server.
 * - Menyinkronkan jam dengan serverTime agar timer tidak bergantung pada jam perangkat.
 */
import { CONFIG } from './config.js';

export class ApiError extends Error {
  constructor(code, message, { retryable = false, extra = null, network = false } = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.retryable = retryable;
    this.extra = extra;
    this.network = network;
  }
}

/* ------------------------------------------------------------------ */
/* Jam server                                                          */
/* ------------------------------------------------------------------ */

const clock = { base: null, perf: 0, offset: 0, bestRtt: Infinity };

/** Perkiraan waktu server saat ini (ms). Memakai performance.now() yang monoton. */
export function serverNow() {
  if (clock.base !== null) return clock.base + (performance.now() - clock.perf);
  return Date.now() + clock.offset;
}

/** Selisih jam server − jam perangkat (ms), disimpan untuk pemulihan luring. */
export function clockOffset() {
  return clock.base !== null ? serverNow() - Date.now() : clock.offset;
}

export function restoreClockOffset(offset) {
  if (clock.base === null && Number.isFinite(offset)) clock.offset = offset;
}

export function hasServerClock() {
  return clock.base !== null;
}

function syncClock(serverTime, t0, t1) {
  if (!Number.isFinite(serverTime)) return;
  const rtt = t1 - t0;
  // Sampel dengan perjalanan pulang-pergi yang jauh lebih lambat kurang akurat; abaikan.
  if (clock.base !== null && rtt > clock.bestRtt * 2 + 1500) return;
  clock.bestRtt = Math.min(clock.bestRtt, rtt);
  clock.base = serverTime;
  clock.perf = t1 - Math.min(rtt / 2, 1500);
}

/* ------------------------------------------------------------------ */
/* Permintaan                                                          */
/* ------------------------------------------------------------------ */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function backoffDelay(attempt) {
  const base = Math.min(15000, 900 * 2 ** attempt);
  return Math.round(base * (0.7 + Math.random() * 0.6));
}

async function requestOnce(action, payload, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const t0 = performance.now();
  let res;
  try {
    res = await fetch(CONFIG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, payload }),
      redirect: 'follow',
      cache: 'no-store',
      credentials: 'omit',
      signal: ctrl.signal,
    });
  } catch (e) {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    throw new ApiError('NETWORK',
      offline ? 'Perangkat tidak terhubung ke internet.'
        : e.name === 'AbortError' ? 'Server terlalu lama merespons.' : 'Gagal terhubung ke server.',
      { retryable: true, network: true });
  } finally {
    clearTimeout(timer);
  }
  const t1 = performance.now();
  if (!res.ok) {
    throw new ApiError(`HTTP_${res.status}`, `Server merespons dengan kode ${res.status}.`,
      { retryable: res.status >= 500 || res.status === 429 || res.status === 408 });
  }
  let body;
  try {
    body = await res.json();
  } catch {
    throw new ApiError('BAD_RESPONSE', 'Respons server tidak terbaca (server mungkin sedang sibuk).', { retryable: true });
  }
  syncClock(body.serverTime, t0, t1);
  if (!body.ok) {
    throw new ApiError(body.code || 'ERROR', body.message || 'Terjadi kesalahan.', {
      retryable: !!body.retryable,
      extra: body.extra || null,
    });
  }
  return body.data;
}

/**
 * Memanggil aksi API dengan percobaan ulang otomatis.
 * @param {string} action
 * @param {object} payload
 * @param {{retries?:number, timeoutMs?:number, onRetry?:Function}} opts
 */
export async function api(action, payload = {}, opts = {}) {
  const retries = opts.retries ?? CONFIG.MAX_RETRIES;
  const timeoutMs = opts.timeoutMs ?? CONFIG.REQUEST_TIMEOUT_MS;
  for (let attempt = 0; ; attempt++) {
    try {
      return await requestOnce(action, payload, timeoutMs);
    } catch (e) {
      if (!(e instanceof ApiError) || !e.retryable || attempt >= retries) throw e;
      const wait = backoffDelay(attempt);
      opts.onRetry?.({ attempt: attempt + 1, retries, wait, error: e });
      await sleep(wait);
    }
  }
}
