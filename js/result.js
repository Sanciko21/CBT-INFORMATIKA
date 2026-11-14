/**
 * result.js — Menampilkan hasil yang SUDAH dikonfirmasi tersimpan oleh server.
 * Tidak menampilkan kunci jawaban, jawaban per nomor, pembahasan, atau tombol ulang.
 */
import { session, KEYS } from './store.js';
import { $, esc, renderIcons, iconSvg, fmtDateLong, fmtTimeSec, setTimezone } from './ui.js';
import { exitFullscreen } from './fullscreen.js';

const RING = 2 * Math.PI * 52;

const STATUS_TEXT = {
  SELESAI: 'Selesai',
  SELESAI_WAKTU_HABIS: 'Selesai (waktu habis)',
  SELESAI_BATAS_PELANGGARAN: 'Selesai (batas peringatan)',
  TERLAMBAT: 'Diterima terlambat',
};

function countUp(el, ring, target) {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const duration = reduce ? 0 : 1400;
  const start = performance.now();
  const step = (now) => {
    const t = duration ? Math.min(1, (now - start) / duration) : 1;
    const eased = 1 - (1 - t) ** 3;
    const v = Math.round(target * eased);
    el.textContent = v;
    ring.style.strokeDashoffset = String(RING * (1 - (target * eased) / 100));
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function init() {
  exitFullscreen();
  renderIcons(document);
  const r = session.get(KEYS.result);
  if (!r || !r.student) {
    $('#emptyCard').hidden = false;
    return;
  }
  setTimezone(r.timezone);
  const st = r.student;
  $('#rInitials').textContent = st.nama.split(/\s+/).slice(0, 2).map((w) => w[0]).join('');
  $('#rNama').textContent = st.nama;
  $('#rMeta').textContent = `Kelas ${st.kelas} · No. Absen ${st.noAbsen}`;
  $('#rJenis').textContent = r.jenis === 'SUSULAN' ? 'UJIAN SUSULAN' : 'UJIAN UTAMA';
  if (r.jenis === 'SUSULAN') $('#rJenis').classList.add('badge-violet');
  $('#rTanggal').textContent = fmtDateLong(r.startedAt);
  $('#rWaktu').textContent = fmtTimeSec(r.submittedAt);
  const [m, s] = String(r.durasi || '0:0').split(':').map(Number);
  $('#rDurasi').textContent = `${m} menit ${s} detik`;

  const flagged = r.pengawasan === 'PERLU_PEMERIKSAAN';
  $('#rStatus').innerHTML = flagged
    ? `<span class="badge badge-amber">${iconSvg('shield-alert')} PERLU PEMERIKSAAN</span>`
    : `<span class="badge badge-green">${iconSvg('shield-check')} ${esc((STATUS_TEXT[r.status] || 'Selesai').toUpperCase())}</span>`;
  if (flagged) {
    $('#rNote').innerHTML = `<div class="alert alert-warn">${iconSvg('triangle-alert')}<div><strong>Aktivitas perlu diperiksa guru.</strong>Tercatat ${esc(r.violations)} peringatan selama ujian${r.status === 'TERLAMBAT' ? ' dan jawaban diterima setelah batas waktu' : ''}. Nilai tetap tersimpan; guru akan meninjau catatan pengawasan.</div></div>`;
  }

  if (r.showScore && r.score) {
    $('#sBenar').textContent = r.score.benar;
    $('#sSalah').textContent = r.score.salah;
    $('#sKosong').textContent = r.score.kosong;
    countUp($('#scoreValue'), $('#scoreRing'), r.score.nilai);
  } else {
    $('#scoreBlock').hidden = true;
    $('#scoreHidden').hidden = false;
  }
  $('#resultCard').hidden = false;
}

init();
