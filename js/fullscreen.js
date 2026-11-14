/**
 * fullscreen.js — Pembungkus Fullscreen API.
 *
 * PENTING: requestFullscreen() HARUS dipanggil langsung (sinkron) dari event klik pengguna.
 * Jangan memanggilnya dari onload, setTimeout, atau setelah await.
 *
 * Fullscreen BUKAN kiosk mode: siswa tetap dapat menekan Esc atau berpindah aplikasi.
 * Sistem hanya dapat MENDETEKSI keluar-fullscreen, bukan mencegahnya.
 */

export function isFullscreenSupported() {
  return !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
}

export function isFullscreen() {
  return !!(document.fullscreenElement || document.webkitFullscreenElement);
}

/**
 * Meminta fullscreen. Resolve setelah fullscreen benar-benar aktif, reject bila gagal.
 * Panggil langsung di dalam handler klik.
 */
export function requestFullscreen() {
  const el = document.documentElement;
  const fn = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!fn) return Promise.reject(new Error('FULLSCREEN_UNSUPPORTED'));
  let ret;
  try {
    ret = fn.call(el, { navigationUI: 'hide' });
  } catch (e) {
    return Promise.reject(e);
  }
  const confirm = () => new Promise((resolve, reject) => {
    if (isFullscreen()) return resolve();
    const started = performance.now();
    const check = () => {
      if (isFullscreen()) resolve();
      else if (performance.now() - started > 1500) reject(new Error('FULLSCREEN_NOT_ACTIVE'));
      else setTimeout(check, 50);
    };
    check();
  });
  return ret && typeof ret.then === 'function' ? ret.then(confirm) : confirm();
}

export async function exitFullscreen() {
  if (!isFullscreen()) return;
  try {
    if (document.exitFullscreen) await document.exitFullscreen();
    else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
  } catch {
    /* abaikan — mungkin sudah keluar */
  }
}

export function onFullscreenChange(handler) {
  document.addEventListener('fullscreenchange', handler);
  document.addEventListener('webkitfullscreenchange', handler);
  return () => {
    document.removeEventListener('fullscreenchange', handler);
    document.removeEventListener('webkitfullscreenchange', handler);
  };
}
