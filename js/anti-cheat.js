/**
 * anti-cheat.js — Indikator pengawasan berbasis kemampuan browser.
 *
 * Yang DAPAT dideteksi (dan hanya ini yang dipakai):
 *   - meninggalkan tab/jendela ujian  → document.visibilityState + visibilitychange
 *   - keluar dari mode fullscreen      → fullscreenchange
 * Yang TIDAK dapat dideteksi browser: isi tab lain, aplikasi lain, perangkat lain,
 * catatan kertas, dsb. Sistem ini adalah alat bantu pengawas, bukan jaminan.
 *
 * Deduplikasi: satu kejadian = satu pelanggaran. Pemicu yang terjadi sebelum siswa kembali
 * ke halaman ujian (atau < 1,5 detik setelah kembali) digabung ke kejadian yang sama —
 * mis. keluar fullscreen sekaligus pindah tab dihitung SATU kali.
 * Saat mencapai batas: status ditandai untuk pemeriksaan guru; ujian TIDAK dihentikan
 * (kecuali guru memilih kebijakan "tandai dan kumpulkan"). Setelah batas, kejadian tetap
 * dicatat tanpa overlay yang mengganggu.
 */
import { isFullscreen, requestFullscreen, onFullscreenChange } from './fullscreen.js';

const MERGE_WINDOW_MS = 1500;
const ARM_GRACE_MS = 800;

/* ------------------------------------------------------------------ */
/* Suara peringatan (Web Audio, diaktifkan setelah interaksi pengguna) */
/* ------------------------------------------------------------------ */

let audioCtx = null;

/** Panggil di dalam handler klik (mis. tombol MULAI SEKARANG). */
export function unlockAudio() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audioCtx = audioCtx || new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    gain.gain.value = 0;
    osc.connect(gain).connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.02);
  } catch {
    audioCtx = null;
  }
}

function playAlarm(level) {
  if (!audioCtx) return;
  try {
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t0 = audioCtx.currentTime + 0.02;
    const pattern = level >= 3 ? [880, 660, 880, 660] : level === 2 ? [880, 660, 880] : [880, 660];
    pattern.forEach((freq, i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'square';
      osc.frequency.value = freq;
      const t = t0 + i * 0.18;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.12, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t);
      osc.stop(t + 0.17);
    });
  } catch { /* abaikan */ }
}

/* ------------------------------------------------------------------ */

/** 1 = kuning (1–3), 2 = oranye (4–6), 3 = merah (7–9), 4 = merah gelap (≥ batas). Diskalakan bila batas ≠ 10. */
export function warningLevel(count, max) {
  if (count >= max) return 4;
  const ratio = count / max;
  if (ratio > 0.6) return 3;
  if (ratio > 0.3) return 2;
  return 1;
}

const MESSAGES = {
  tab: 'Kamu terdeteksi meninggalkan halaman ujian (berpindah tab, jendela, atau aplikasi).',
  fullscreen: 'Kamu terdeteksi keluar dari mode layar penuh (fullscreen).',
  reload: 'Halaman ujian dimuat ulang atau ditutup ketika ujian sedang berlangsung.',
};

/**
 * @param {object} o
 * @param {boolean} o.detectTab
 * @param {boolean} o.detectFullscreen
 * @param {boolean} o.sound
 * @param {number}  o.maxWarnings
 * @param {string}  o.policy  TANDAI_PEMERIKSAAN | TANDAI_DAN_KUMPULKAN
 * @param {number}  o.initialCount
 * @param {(info:{count:number,type:string,at:number})=>void} o.onViolation
 * @param {(count:number)=>void} o.onLimit
 * @param {object}  o.ui  elemen: overlay, card, count, max, text, note, btnOk, btnFs, banner, bannerBtn
 */
export function createAntiCheat(o) {
  const ui = o.ui;
  let armed = false;
  let armedAt = 0;
  let count = o.initialCount || 0;
  let incident = null; // { at, returnedAt, types:Set }
  let unloading = false;
  let limitShown = count >= o.maxWarnings;
  let pendingSound = 0;
  const cleanups = [];

  ui.max.textContent = o.maxWarnings;

  const needsFullscreen = () => o.detectFullscreen && !isFullscreen();

  function syncFullscreenUi() {
    ui.btnFs.hidden = !needsFullscreen();
    ui.banner.hidden = !(armed && needsFullscreen() && ui.overlay.hidden);
  }

  function showOverlay(type) {
    const atLimit = count >= o.maxWarnings;
    ui.card.dataset.level = String(warningLevel(count, o.maxWarnings));
    ui.count.textContent = count;
    ui.text.textContent = MESSAGES[type] || MESSAGES.tab;
    ui.note.textContent = atLimit
      ? (o.policy === 'TANDAI_DAN_KUMPULKAN'
        ? 'Batas peringatan tercapai. Sesuai kebijakan guru, jawabanmu akan dikumpulkan sekarang.'
        : 'Batas peringatan tercapai. Aktivitasmu ditandai untuk diperiksa guru. Kamu tetap dapat melanjutkan ujian.')
      : `Setiap pelanggaran tercatat. Pada peringatan ke-${o.maxWarnings}, aktivitasmu akan ditandai untuk diperiksa guru.`;
    ui.overlay.hidden = false;
    ui.overlay.classList.remove('is-in');
    void ui.overlay.offsetWidth;
    ui.overlay.classList.add('is-in');
    syncFullscreenUi();
    (needsFullscreen() ? ui.btnFs : ui.btnOk).focus({ preventScroll: true });
  }

  function trigger(type, force = false) {
    if (!force && (!armed || unloading)) return;
    if (!force && Date.now() - armedAt < ARM_GRACE_MS) return;
    if (type === 'tab' && !o.detectTab) return;
    if (type === 'fullscreen' && !o.detectFullscreen) return;
    const now = Date.now();
    if (incident && (incident.returnedAt === null || now - incident.returnedAt < MERGE_WINDOW_MS)) {
      incident.types.add(type);
      return;
    }
    count += 1;
    const visible = document.visibilityState === 'visible';
    incident = { at: now, returnedAt: visible && type !== 'tab' ? now : null, types: new Set([type]) };
    o.onViolation({ count, type, at: now });

    const firstAtLimit = count >= o.maxWarnings && !limitShown;
    if (count < o.maxWarnings || firstAtLimit) showOverlay(type);
    if (firstAtLimit) {
      limitShown = true;
      o.onLimit(count);
    }
    if (o.sound) {
      const level = warningLevel(count, o.maxWarnings);
      if (visible) playAlarm(level);
      else pendingSound = level;
    }
    syncFullscreenUi();
  }

  const onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      trigger('tab');
      return;
    }
    if (incident) incident.returnedAt = Date.now();
    if (pendingSound && armed) playAlarm(pendingSound);
    pendingSound = 0;
    syncFullscreenUi();
  };
  const onFs = () => {
    if (!isFullscreen()) trigger('fullscreen');
    syncFullscreenUi();
  };
  const onBeforeUnload = () => {
    unloading = true;
    setTimeout(() => { unloading = false; }, 1500);
  };

  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('beforeunload', onBeforeUnload);
  cleanups.push(() => document.removeEventListener('visibilitychange', onVisibility));
  cleanups.push(() => window.removeEventListener('beforeunload', onBeforeUnload));
  cleanups.push(onFullscreenChange(onFs));

  const hideOverlay = () => {
    ui.overlay.hidden = true;
    syncFullscreenUi();
  };
  const backToFullscreen = () => {
    // Dipanggil langsung dari klik → diizinkan browser.
    requestFullscreen().catch(() => {}).finally(hideOverlay);
  };
  ui.btnOk.addEventListener('click', hideOverlay);
  ui.btnFs.addEventListener('click', backToFullscreen);
  ui.bannerBtn.addEventListener('click', backToFullscreen);

  return {
    arm() {
      armed = true;
      armedAt = Date.now();
      syncFullscreenUi();
    },
    disarm() {
      armed = false;
      incident = null;
      ui.overlay.hidden = true;
      ui.banner.hidden = true;
    },
    destroy() {
      this.disarm();
      cleanups.forEach((fn) => fn());
    },
    /** Mencatat pelanggaran yang terdeteksi di luar listener (mis. halaman dimuat ulang). */
    record(type) {
      trigger(type, true);
    },
    get count() { return count; },
    get armed() { return armed; },
  };
}
