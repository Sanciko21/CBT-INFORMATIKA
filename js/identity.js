/**
 * identity.js — Halaman depan: pemilihan kelas & nama, konfirmasi identitas,
 * pemeriksaan hak akses ke server, dan pengiriman ulang jawaban yang tertunda.
 *
 * Halaman ini TIDAK memakai fullscreen. Fullscreen baru diminta di exam.html
 * setelah siswa menekan MULAI SEKARANG.
 */
import { isApiConfigured } from './config.js';
import { api } from './api.js';
import { session, KEYS, listExams, deviceTokenFor, loadExam, saveExam, clearExamData, answersArray } from './store.js';
import { $, esc, renderIcons, iconSvg, toast, setBusy, setTimezone, fmtIsoDate, pad2 } from './ui.js';

const S = { boot: null, students: new Map(), selected: null };

const TITLES = {
  ALREADY_COMPLETED: 'Ujian sudah pernah dikerjakan',
  NOT_SCHEDULED: 'Ujian belum dapat diakses',
  EXAM_CLOSED: 'Ujian sedang ditutup',
  EXAM_NOT_READY: 'Ujian belum siap',
  SESSION_OTHER_DEVICE: 'Sesi aktif di perangkat lain',
  SESSION_EXPIRED: 'Waktu ujian sudah berakhir',
  STUDENT_NOT_FOUND: 'Data siswa tidak ditemukan',
  NETWORK: 'Koneksi bermasalah',
};

function alertHtml(kind, title, text) {
  const icon = { error: 'circle-alert', warn: 'triangle-alert', info: 'info', success: 'circle-check' }[kind];
  return `<div class="alert alert-${kind}">${iconSvg(icon)}<div><strong>${esc(title)}</strong>${esc(text)}</div></div>`;
}

function showGlobal(kind, title, text) {
  const el = $('#globalAlert');
  el.innerHTML = alertHtml(kind, title, text);
  el.hidden = false;
  el.style.marginBottom = '16px';
}

function showFormError(err) {
  const el = $('#formError');
  el.className = 'alert alert-error';
  el.innerHTML = `${iconSvg('circle-alert')}<div><strong>${esc(TITLES[err.code] || 'Tidak dapat melanjutkan')}</strong>${esc(err.message)}</div>`;
  el.hidden = false;
}

/* ------------------------------------------------------------------ */

async function init() {
  renderIcons(document);
  $('#year').textContent = new Date().getFullYear();
  if (!isApiConfigured()) {
    showGlobal('error', 'Aplikasi belum dikonfigurasi', 'URL server Google Apps Script belum diisi pada js/config.js. Hubungi guru/admin.');
    $('#kelas').innerHTML = '<option>Belum dikonfigurasi</option>';
    return;
  }
  renderLocalExams();
  bind();
  try {
    S.boot = await api('bootstrap', {}, { retries: 3 });
  } catch (e) {
    showGlobal('error', 'Tidak dapat terhubung ke server', `${e.message} Muat ulang halaman beberapa saat lagi.`);
    $('#kelas').innerHTML = '<option>Gagal memuat</option>';
    $('#scheduleBody').innerHTML = '<tr><td colspan="5" class="hint">Jadwal tidak dapat dimuat.</td></tr>';
    return;
  }
  setTimezone(S.boot.timezone);
  $('#statDuration').textContent = S.boot.exam.durationMinutes;
  renderClasses();
  renderSchedule();
  if (S.boot.exam.status !== 'AKTIF') {
    showGlobal('warn', 'Ujian sedang ditutup', 'Guru belum membuka ujian. Silakan tunggu arahan guru pengawas.');
  } else if (!S.boot.exam.ready) {
    showGlobal('warn', 'Ujian belum siap', 'Guru masih menyiapkan ujian. Silakan tunggu arahan guru pengawas.');
  }
}

function bind() {
  $('#kelas').addEventListener('change', onClassChange);
  $('#siswa').addEventListener('change', onStudentChange);
  $('#agree').addEventListener('change', () => { $('#startBtn').disabled = !($('#agree').checked && S.selected); });
  $('#identityForm').addEventListener('submit', onSubmit);
}

function renderClasses() {
  const sel = $('#kelas');
  sel.innerHTML = '<option value="">Pilih kelas</option>' +
    S.boot.classes.map((c) => `<option value="${esc(c.kelas)}">${esc(c.kelas)}</option>`).join('');
  sel.disabled = false;
}

const STATE_TEXT = {
  BUKA: ['badge-green', 'Dibuka'],
  BERLANGSUNG: ['badge-green', 'Berlangsung'],
  AKAN_DATANG: ['', 'Terjadwal'],
  BERAKHIR: ['badge-gray', 'Selesai'],
  TUTUP: ['badge-gray', 'Belum dibuka'],
  BELUM_DIATUR: ['badge-gray', 'Belum diatur'],
};

function renderSchedule() {
  const rows = S.boot.schedule;
  $('#scheduleBody').innerHTML = rows.length ? rows.map((e) => {
    const [cls, label] = STATE_TEXT[e.state] || STATE_TEXT.TUTUP;
    return `<tr>
      <td><b>${esc(e.kelas)}</b></td>
      <td>${esc(e.hari || '—')}</td>
      <td>${e.tanggal ? esc(fmtIsoDate(e.tanggal)) : '<span class="hint">Menunggu jadwal</span>'}</td>
      <td>${e.jamMulai && e.jamSelesai ? `${esc(e.jamMulai)}–${esc(e.jamSelesai)}` : '—'}</td>
      <td><span class="badge badge-dot ${cls}">${label}</span></td>
    </tr>`;
  }).join('') : '<tr><td colspan="5" class="hint">Jadwal belum diatur.</td></tr>';
}

function scheduleText(kelas) {
  const e = S.boot?.schedule.find((x) => x.kelas === kelas);
  if (!e) return 'Jadwal kelas ini belum diatur.';
  const when = e.tanggal ? `${fmtIsoDate(e.tanggal)}${e.jamMulai ? `, ${e.jamMulai}–${e.jamSelesai}` : ''}` : (e.hari ? `hari ${e.hari}` : '');
  switch (e.state) {
    case 'BUKA': return `Ujian kelas ${kelas} sedang dibuka.`;
    case 'BERLANGSUNG': return `Ujian kelas ${kelas} sedang berlangsung (${when}).`;
    case 'AKAN_DATANG': return `Jadwal kelas ${kelas}: ${when}.`;
    case 'BERAKHIR': return `Jadwal utama kelas ${kelas} telah berakhir. Ujian susulan memerlukan izin guru.`;
    default: return `Jadwal utama kelas ${kelas}${when ? ` (${when})` : ''} belum dibuka.`;
  }
}

async function onClassChange() {
  const kelas = $('#kelas').value;
  const siswa = $('#siswa');
  S.selected = null;
  updateConfirm();
  $('#formError').hidden = true;
  const line = $('#scheduleLine');
  if (!kelas) {
    siswa.innerHTML = '<option value="">Pilih kelas terlebih dahulu</option>';
    siswa.disabled = true;
    line.hidden = true;
    return;
  }
  line.querySelector('span').textContent = scheduleText(kelas);
  line.hidden = false;
  siswa.disabled = true;
  siswa.innerHTML = '<option value="">Memuat nama siswa…</option>';
  try {
    if (!S.students.has(kelas)) {
      const res = await api('students', { kelas }, { retries: 3 });
      S.students.set(kelas, res.students);
    }
    if ($('#kelas').value !== kelas) return;
    const list = S.students.get(kelas);
    siswa.innerHTML = '<option value="">Pilih nama</option>' +
      list.map((s) => `<option value="${esc(s.id)}">${pad2(s.noAbsen)}. ${esc(s.nama)}</option>`).join('');
    siswa.disabled = false;
    siswa.focus();
  } catch (e) {
    siswa.innerHTML = '<option value="">Gagal memuat — pilih kelas lagi</option>';
    showFormError(e);
  }
}

function onStudentChange() {
  const kelas = $('#kelas').value;
  const id = $('#siswa').value;
  const s = (S.students.get(kelas) || []).find((x) => x.id === id) || null;
  S.selected = s ? { ...s, kelas } : null;
  $('#formError').hidden = true;
  updateConfirm();
}

function updateConfirm() {
  const s = S.selected;
  $('#confirmCard').hidden = !s;
  $('#agreeWrap').hidden = !s;
  $('#agree').checked = false;
  $('#startBtn').disabled = true;
  if (!s) return;
  $('#cNama').textContent = s.nama;
  $('#cKelas').textContent = s.kelas;
  $('#cAbsen').textContent = s.noAbsen;
}

async function onSubmit(e) {
  e.preventDefault();
  const s = S.selected;
  if (!s || !$('#agree').checked) return;
  const btn = $('#startBtn');
  $('#formError').hidden = true;
  setBusy(btn, true, 'Memeriksa hak akses…');
  try {
    // Token perangkat hanya dikirim bila sudah ada (melanjutkan sesi); token baru dibuat saat ujian dimulai.
    const existing = deviceTokenFor(s.id, false);
    const res = await api('checkAccess', { studentId: s.id, deviceToken: existing || undefined }, {
      retries: 4,
      onRetry: ({ attempt, retries }) => setBusy(btn, true, `Server sibuk, mencoba lagi (${attempt}/${retries})…`),
    });
    session.set(KEYS.pending, {
      student: res.student,
      mode: res.mode,
      jenis: res.jenis,
      durationMinutes: res.durationMinutes,
      endTime: res.endTime,
      antiCheat: res.antiCheat,
      at: Date.now(),
    });
    location.href = 'exam.html';
  } catch (err) {
    setBusy(btn, false);
    if (err.code === 'SESSION_EXPIRED' && err.extra?.sessionId && loadExam(err.extra.sessionId)) {
      location.href = `exam.html?resume=${encodeURIComponent(err.extra.sessionId)}`;
      return;
    }
    showFormError(err);
  }
}

/* ------------------------------------------------------------------ */
/* Ujian yang tersimpan di perangkat ini                               */
/* ------------------------------------------------------------------ */

function isExpired(rec) {
  return Date.now() + (rec.clockOffset || 0) >= rec.endTime;
}

function renderLocalExams() {
  const recs = listExams().filter((r) => r.phase !== 'done' && r.student);
  const box = $('#localExams');
  if (!recs.length) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  box.innerHTML = recs.map((r) => {
    const pending = r.phase === 'submitting' || isExpired(r);
    return `<div class="local-exam" data-sid="${esc(r.sessionId)}">
      ${iconSvg(pending ? 'cloud-upload' : 'rotate-ccw-clock')}
      <div class="grow"><b>${esc(r.student.nama)} · ${esc(r.student.kelas)}</b>
        <span data-status>${pending ? 'Jawaban tertunda — sedang dikirim ulang…' : 'Ujian sedang berlangsung di perangkat ini.'}</span></div>
      ${pending ? '' : `<a class="btn btn-sm btn-dark" href="exam.html?resume=${encodeURIComponent(r.sessionId)}">Lanjutkan</a>`}
    </div>`;
  }).join('');
  box.hidden = false;
  recs.filter((r) => r.phase === 'submitting' || isExpired(r)).forEach(submitPending);
}

async function submitPending(rec) {
  rec.phase = 'submitting';
  rec.submitReason = rec.submitReason || 'TIMEOUT';
  saveExam(rec);
  const row = () => document.querySelector(`.local-exam[data-sid="${CSS.escape(rec.sessionId)}"] [data-status]`);
  try {
    await api('submitExam', {
      sessionId: rec.sessionId,
      deviceToken: rec.deviceToken,
      answers: answersArray(rec),
      violations: rec.violations || 0,
      reason: rec.submitReason,
    }, { retries: 4 });
    clearExamData(rec);
    toast(`Jawaban tertunda atas nama ${rec.student.nama} berhasil dikirim.`, 'success', 6000);
    renderLocalExams();
  } catch (e) {
    if (['SESSION_CLOSED', 'SESSION_TAKEN', 'INVALID_SESSION'].includes(e.code)) {
      clearExamData(rec);
      toast(`Data ujian ${rec.student.nama} di perangkat ini tidak berlaku lagi: ${e.message}`, 'warn', 8000);
      renderLocalExams();
      return;
    }
    const el = row();
    if (el) {
      el.innerHTML = `Belum terkirim (${esc(e.message)}). <a href="exam.html?resume=${encodeURIComponent(rec.sessionId)}">Kirim ulang</a>`;
    }
  }
}

init();
