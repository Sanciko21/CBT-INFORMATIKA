/**
 * exam.js — Pengendali halaman ujian.
 *
 * Alur: konfirmasi → klik MULAI SEKARANG → requestFullscreen (langsung dari klik)
 *       → fullscreen terkonfirmasi → audio diaktifkan → startExam (server membuat sesi)
 *       → soal ditampilkan, timer berjalan dari tenggat server, pemantauan diaktifkan.
 *
 * Jawaban disimpan di localStorage perangkat (bukan di spreadsheet) dan baru dihapus
 * setelah server mengonfirmasi hasil tersimpan.
 */
import { CONFIG, isApiConfigured } from './config.js';
import { api, ApiError, serverNow, clockOffset, restoreClockOffset, backoffDelay } from './api.js';
import { local, session, KEYS, deviceTokenFor, loadExam, saveExam, clearExamData, answersArray } from './store.js';
import { $, $$, esc, richText, renderIcons, iconSvg, toast, debounce, fmtTimeSec } from './ui.js';
import { requestFullscreen, exitFullscreen, isFullscreenSupported } from './fullscreen.js';
import { createTimer } from './timer.js';
import { createAntiCheat, unlockAudio, warningLevel } from './anti-cheat.js';

const TOTAL = 40;
const PER_PAGE = 10;
const KEYS_ABCD = ['A', 'B', 'C', 'D'];
const RING = 2 * Math.PI * 16;

const S = {
  identity: null,
  mode: 'NEW',
  jenis: 'UTAMA',
  antiCheat: null,
  durationMinutes: 80,
  endTime: null,
  rec: null,
  exam: null,
  page: 1,
  timer: null,
  ac: null,
  heartbeat: null,
  started: false,
  submitting: false,
  locked: false,
  offline: false,
  lastLevel: 'normal',
  retryNow: null,
};

/* ------------------------------------------------------------------ */
/* Tampilan dasar                                                      */
/* ------------------------------------------------------------------ */

function show(id) {
  ['loading', 'gate', 'blocked', 'exam'].forEach((s) => { $(`#${s}`).hidden = s !== id; });
}

function setLoading(title, text = '') {
  $('#loadingTitle').textContent = title;
  $('#loadingText').textContent = text;
}

function initials(name) {
  return String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}

function gateError(message) {
  const el = $('#gateError');
  el.innerHTML = `${iconSvg('circle-alert')}<div>${esc(message)}</div>`;
  el.hidden = false;
}

function stopEverything() {
  S.ac?.destroy();
  S.ac = null;
  S.timer?.stop();
  clearTimeout(S.heartbeat);
  window.removeEventListener('beforeunload', onBeforeUnload);
}

function block(title, text) {
  stopEverything();
  exitFullscreen();
  $('#submitOverlay').hidden = true;
  $('#blockedTitle').textContent = title;
  $('#blockedText').textContent = text;
  show('blocked');
}

const TITLES = {
  ALREADY_COMPLETED: 'Ujian sudah dikerjakan',
  NOT_SCHEDULED: 'Ujian belum dibuka',
  EXAM_CLOSED: 'Ujian ditutup',
  EXAM_NOT_READY: 'Ujian belum siap',
  SESSION_OTHER_DEVICE: 'Sesi aktif di perangkat lain',
  SESSION_EXPIRED: 'Waktu ujian sudah berakhir',
  SESSION_TAKEN: 'Sesi dipindahkan',
  SESSION_CLOSED: 'Sesi ujian dibatalkan',
  STUDENT_NOT_FOUND: 'Data siswa tidak ditemukan',
};

/* ------------------------------------------------------------------ */
/* Inisialisasi                                                        */
/* ------------------------------------------------------------------ */

function init() {
  renderIcons(document);
  if (!isApiConfigured()) {
    block('Aplikasi belum dikonfigurasi', 'URL server (Google Apps Script) belum diatur pada js/config.js. Hubungi guru/admin.');
    return;
  }
  const params = new URLSearchParams(location.search);
  const resumeId = params.get('resume');
  const pending = session.get(KEYS.pending);

  let rec = null;
  if (resumeId) rec = loadExam(resumeId);
  else if (!pending) rec = loadExam(local.get(KEYS.current));

  if (rec) {
    S.rec = rec;
    S.identity = rec.student;
    S.jenis = rec.jenis;
    S.antiCheat = rec.antiCheat;
    S.mode = 'RESUME';
    restoreClockOffset(rec.clockOffset);
    if (rec.phase === 'submitting') return resumeSubmission();
    if (serverNow() >= rec.endTime) {
      rec.submitReason = rec.submitReason || 'TIMEOUT';
      return resumeSubmission();
    }
    return showGate();
  }
  if (pending && pending.student) {
    S.identity = pending.student;
    S.mode = pending.mode || 'NEW';
    S.jenis = pending.jenis || 'UTAMA';
    S.antiCheat = pending.antiCheat || null;
    S.durationMinutes = pending.durationMinutes || 80;
    S.endTime = pending.endTime || null;
    return showGate();
  }
  location.replace('index.html');
}

function showGate() {
  const st = S.identity;
  $('#gateInitials').textContent = initials(st.nama);
  $('#gateName').textContent = st.nama;
  $('#gateAgreeName').textContent = st.nama;
  $('#gateMeta').textContent = `Kelas ${st.kelas} · No. Absen ${st.noAbsen}`;
  const susulan = S.jenis === 'SUSULAN';
  $('#gateJenis').textContent = susulan ? 'UJIAN SUSULAN' : 'UJIAN UTAMA';
  $('#gateJenis').className = `badge ${susulan ? 'badge-violet' : ''}`;
  $('#gateMaxWarn').textContent = S.antiCheat?.maxWarnings ?? 10;

  if (S.mode === 'RESUME') {
    const end = S.rec?.endTime ?? S.endTime;
    $('#gateTitle').textContent = 'Lanjutkan Ujian';
    $('#gateStartLabel').textContent = 'LANJUTKAN UJIAN';
    if (end) {
      $('#gateDuration').textContent = `± ${Math.max(0, Math.ceil((end - serverNow()) / 60000))} menit`;
      $('#gateDurationLabel').textContent = 'sisa waktu (terus berjalan)';
    }
  } else {
    $('#gateDuration').textContent = `${S.durationMinutes} menit`;
  }

  const agree = $('#gateAgree');
  const btn = $('#gateStart');
  agree.checked = false;
  btn.disabled = true;
  agree.onchange = () => { btn.disabled = !agree.checked; };
  btn.onclick = onStartClick;

  if ((S.antiCheat?.detectFullscreen ?? true) && !isFullscreenSupported()) {
    gateError('Browser/perangkat ini tidak mendukung mode fullscreen yang diwajibkan guru. Gunakan Chromebook, laptop, atau komputer dengan Google Chrome / Microsoft Edge versi terbaru.');
    agree.disabled = true;
  }
  show('gate');
}

/**
 * Handler klik MULAI/LANJUTKAN. requestFullscreen() dipanggil SINKRON di sini
 * agar dianggap berasal dari interaksi pengguna.
 */
function onStartClick() {
  const btn = $('#gateStart');
  if (!$('#gateAgree').checked || S.started) return;
  $('#gateError').hidden = true;
  btn.disabled = true;
  unlockAudio();
  const needFs = S.antiCheat?.detectFullscreen ?? true;
  requestFullscreen()
    .catch((e) => { if (needFs) throw e; })
    .then(
      () => beginSession(),
      () => {
        btn.disabled = false;
        gateError('Mode fullscreen gagal diaktifkan, sehingga ujian BELUM dimulai (tidak ada pelanggaran yang dicatat). Tekan tombol sekali lagi. Jika tetap gagal, gunakan Google Chrome / Microsoft Edge terbaru.');
      },
    );
}

async function beginSession() {
  S.started = true;
  show('loading');
  setLoading(S.mode === 'RESUME' ? 'Memulihkan sesi ujian…' : 'Membuat sesi ujian…', 'Menghubungi server. Jangan menutup halaman.');
  const st = S.identity;
  const token = S.rec?.deviceToken || deviceTokenFor(st.id);
  let data;
  try {
    data = await api('startExam', { studentId: st.id, deviceToken: token }, {
      onRetry: ({ attempt, retries, wait }) => setLoading('Server sedang melayani banyak peserta…',
        `Mencoba kembali dalam ${Math.ceil(wait / 1000)} detik (percobaan ${attempt}/${retries}). Waktu ujian belum berjalan bila sesi belum dibuat.`),
    });
  } catch (e) {
    const cached = S.rec && session.get(KEYS.questions(S.rec.sessionId));
    if (e instanceof ApiError && e.network && S.rec && cached && serverNow() < S.rec.endTime) {
      // Pemulihan luring: lanjutkan dengan data lokal, sinkronkan saat koneksi kembali.
      S.offline = true;
      return enterExam({
        exam: cached,
        student: S.rec.student,
        antiCheat: S.rec.antiCheat,
        session: { id: S.rec.sessionId, jenis: S.rec.jenis, startTime: S.rec.startTime, endTime: S.rec.endTime, violations: S.rec.violations },
      });
    }
    S.started = false;
    await exitFullscreen();
    if (e.code === 'SESSION_EXPIRED' && e.extra?.sessionId) {
      const old = loadExam(e.extra.sessionId);
      if (old) {
        S.rec = old;
        old.submitReason = old.submitReason || 'TIMEOUT';
        return resumeSubmission();
      }
    }
    if (e.network || e.retryable) {
      show('gate');
      gateError(`${e.message} Ujian belum dimulai. Periksa koneksi internet lalu tekan tombol lagi.`);
      $('#gateStart').disabled = !$('#gateAgree').checked;
      return;
    }
    block(TITLES[e.code] || 'Tidak dapat memulai ujian', e.message);
    return;
  }
  enterExam(data);
}

/* ------------------------------------------------------------------ */
/* Masuk ke ujian                                                      */
/* ------------------------------------------------------------------ */

function enterExam(data) {
  const ses = data.session;
  let rec = loadExam(ses.id) || (S.rec && S.rec.sessionId === ses.id ? S.rec : null);
  const reloaded = !!(rec && rec.armed);
  if (!rec) {
    rec = {
      sessionId: ses.id, studentId: data.student.id, answers: {}, flags: {}, visited: [1],
      violations: 0, violationLog: [], page: 1, phase: 'active', createdAt: Date.now(),
    };
  }
  rec.student = data.student;
  rec.deviceToken = rec.deviceToken || deviceTokenFor(data.student.id);
  rec.jenis = ses.jenis;
  rec.startTime = ses.startTime;
  rec.endTime = ses.endTime;
  rec.antiCheat = data.antiCheat;
  rec.violations = Math.max(rec.violations || 0, ses.violations || 0);
  rec.clockOffset = clockOffset();
  rec.armed = true;
  rec.phase = 'active';

  S.rec = rec;
  S.exam = data.exam;
  S.antiCheat = data.antiCheat;
  S.page = Math.min(4, Math.max(1, rec.page || 1));
  saveExam(rec);
  local.set(KEYS.current, rec.sessionId);
  session.set(KEYS.questions(rec.sessionId), data.exam);
  session.remove(KEYS.pending);

  renderExam();
  show('exam');
  setupAntiCheat(reloaded);
  startTimer();
  startHeartbeat();
  window.addEventListener('beforeunload', onBeforeUnload);
  updateNet();
  if (S.offline) toast('Koneksi terputus. Ujian dilanjutkan dengan data di perangkat ini.', 'warn', 7000);
  if (serverNow() >= rec.endTime) doSubmit('TIMEOUT');
}

function onBeforeUnload(e) {
  if (!S.rec || S.rec.phase === 'done') return;
  e.preventDefault();
  e.returnValue = '';
}

/* ------------------------------------------------------------------ */
/* Render                                                              */
/* ------------------------------------------------------------------ */

/** Bacaan/tabel bersama untuk beberapa soal; tampil sekali di atas kartu soal pertamanya. */
function stimulusHtml(s) {
  const t = s.table;
  const table = t ? `
      <div class="q-table-wrap">
        <table class="q-table">
          ${t.caption ? `<caption>${richText(t.caption)}</caption>` : ''}
          <thead><tr>${t.head.map((h) => `<th scope="col">${richText(h)}</th>`).join('')}</tr></thead>
          <tbody>${t.rows.map((r) => `<tr>${r.map((c) => `<td>${richText(c)}</td>`).join('')}</tr>`).join('')}</tbody>
        </table>
      </div>` : '';
  return `
    <section class="q-stimulus"${t?.caption ? ` aria-label="${esc(t.caption)}"` : ''}>
      ${s.intro ? `<p class="q-stim-intro">${richText(s.intro)}</p>` : ''}${table}
    </section>`;
}

function questionHtml(q) {
  const opts = KEYS_ABCD.map((k) => `
      <label class="opt" data-key="${k}">
        <input type="radio" name="q${q.no}" value="${k}">
        <span class="opt-key">${k}</span>
        <span class="opt-text">${richText(q.options[k])}</span>
      </label>`).join('');
  return `${q.stimulus ? stimulusHtml(q.stimulus) : ''}
    <article class="q-card" id="q-${q.no}" data-no="${q.no}">
      <header class="q-head">
        <span class="q-num">${q.no}</span>
        <span class="q-label">Soal ${q.no}</span>
        <div class="q-tools">
          <button type="button" class="q-tool" data-act="clear" hidden>${iconSvg('eraser')}<span>Kosongkan</span></button>
          <button type="button" class="q-tool" data-act="flag" aria-pressed="false">${iconSvg('flag')}<span>Ragu-ragu</span></button>
        </div>
      </header>
      <div class="q-text">${richText(q.text)}</div>
      ${q.list ? `<ol class="q-list">${q.list.map((i) => `<li>${richText(i)}</li>`).join('')}</ol>` : ''}
      ${q.after ? `<div class="q-text q-after">${richText(q.after)}</div>` : ''}
      <fieldset class="q-options">
        <legend class="sr-only">Pilihan jawaban soal ${q.no}</legend>${opts}
      </fieldset>
    </article>`;
}

function sectionOf(no) {
  return S.exam.sections.find((s) => no >= s.from && no <= s.to) || S.exam.sections[0];
}

function renderExam() {
  const st = S.rec.student;
  $('#topInitials').textContent = initials(st.nama);
  $('#topName').textContent = st.nama;
  $('#topMeta').textContent = `Kelas ${st.kelas} · No. ${st.noAbsen}${S.rec.jenis === 'SUSULAN' ? ' · Susulan' : ''}`;
  $('#sideWarnMax').textContent = S.antiCheat.maxWarnings;

  const byNo = new Map(S.exam.questions.map((q) => [q.no, q]));
  $('#questions').innerHTML = S.exam.sections.map((sec) => {
    const qs = [];
    for (let n = sec.from; n <= sec.to; n++) if (byNo.has(n)) qs.push(questionHtml(byNo.get(n)));
    return `<section class="qpage" data-page="${sec.page}" aria-label="${esc(sec.code)}. ${esc(sec.title)}" hidden>${qs.join('')}</section>`;
  }).join('');

  $('#sectionTabs').innerHTML = S.exam.sections.map((sec) => `
    <button type="button" class="stab" data-page="${sec.page}" data-state="empty">
      <span class="num">${esc(sec.code)}</span>
      <span class="txt"><b>${esc(sec.title)}</b><span data-count>0/10</span></span>
    </button>`).join('');

  $('#qGrid').innerHTML = S.exam.sections.map((sec) => {
    const btns = [];
    for (let n = sec.from; n <= sec.to; n++) btns.push(`<button type="button" class="qbtn" data-no="${n}" aria-label="Soal ${n}">${n}</button>`);
    return `<div><div class="q-group-label">${esc(sec.code)}. ${esc(sec.title)}</div><div class="q-group">${btns.join('')}</div></div>`;
  }).join('');

  $('#pageDots').innerHTML = S.exam.sections.map(() => '<span></span>').join('');

  for (let n = 1; n <= TOTAL; n++) paintQuestion(n);
  bindExamEvents();
  goPage(S.page, { scroll: false });
  updateCounts();
  updateWarnUi();
}

function paintQuestion(no) {
  const card = $(`#q-${no}`);
  if (!card) return;
  const val = S.rec.answers[no] || '';
  const flagged = !!S.rec.flags[no];
  $$('.opt', card).forEach((opt) => {
    const on = opt.dataset.key === val;
    opt.classList.toggle('is-selected', on);
    opt.querySelector('input').checked = on;
  });
  card.classList.toggle('is-answered', !!val);
  card.classList.toggle('is-flagged', flagged);
  card.querySelector('[data-act="clear"]').hidden = !val || S.locked;
  card.querySelector('[data-act="flag"]').setAttribute('aria-pressed', String(flagged));
  const qb = $(`.qbtn[data-no="${no}"]`);
  qb.classList.toggle('is-answered', !!val);
  qb.classList.toggle('is-flagged', flagged);
}

let eventsBound = false;
function bindExamEvents() {
  if (eventsBound) return;
  eventsBound = true;

  $('#questions').addEventListener('change', (e) => {
    const input = e.target.closest('input[type="radio"]');
    if (!input) return;
    const no = Number(input.name.slice(1));
    if (S.locked) {
      paintQuestion(no);
      return;
    }
    setAnswer(no, input.value);
  });
  $('#questions').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn || S.locked) return;
    const no = Number(btn.closest('.q-card').dataset.no);
    if (btn.dataset.act === 'flag') {
      S.rec.flags[no] = !S.rec.flags[no];
      if (!S.rec.flags[no]) delete S.rec.flags[no];
      persist();
    } else if (btn.dataset.act === 'clear') {
      setAnswer(no, '');
      return;
    }
    paintQuestion(no);
    updateCounts();
  });
  $('#sectionTabs').addEventListener('click', (e) => {
    const b = e.target.closest('.stab');
    if (b) goPage(Number(b.dataset.page));
  });
  $('#qGrid').addEventListener('click', (e) => {
    const b = e.target.closest('.qbtn');
    if (!b) return;
    jumpTo(Number(b.dataset.no));
    closeSide();
  });
  $('#prevBtn').addEventListener('click', () => goPage(S.page - 1));
  $('#nextBtn').addEventListener('click', () => goPage(S.page + 1));
  $('#finishBtn').addEventListener('click', openSubmitDialog);
  $('#submitBtn').addEventListener('click', () => { closeSide(); openSubmitDialog(); });
  $('#sideToggle').addEventListener('click', () => {
    $('#examSide').classList.toggle('is-open');
    $('#sideScrim').classList.toggle('is-open');
  });
  $('#sideScrim').addEventListener('click', closeSide);

  // Penghalang ringan salin/klik kanan selama ujian (bukan fitur keamanan).
  ['copy', 'cut', 'contextmenu', 'dragstart'].forEach((type) => {
    document.addEventListener(type, (e) => {
      if (S.ac?.armed && e.target.closest && e.target.closest('#exam')) e.preventDefault();
    });
  });
  window.addEventListener('online', () => { updateNet(); sync(); S.retryNow?.(); });
  window.addEventListener('offline', () => { S.offline = true; updateNet(); });
}

function closeSide() {
  $('#examSide').classList.remove('is-open');
  $('#sideScrim').classList.remove('is-open');
}

/* ------------------------------------------------------------------ */
/* Jawaban & navigasi                                                  */
/* ------------------------------------------------------------------ */

const flashSaved = debounce(() => {
  $('#saveHint span').textContent = `Tersimpan di perangkat ini · ${fmtTimeSec(Date.now())}`;
}, 150);

function persist() {
  if (!saveExam(S.rec)) {
    $('#saveHint span').textContent = 'Penyimpanan perangkat penuh/diblokir — jangan muat ulang halaman.';
  } else {
    flashSaved();
  }
}

function setAnswer(no, value) {
  if (S.locked) return;
  if (value) S.rec.answers[no] = value;
  else delete S.rec.answers[no];
  persist();
  paintQuestion(no);
  updateCounts();
}

const answeredCount = () => Object.keys(S.rec.answers).filter((k) => S.rec.answers[k]).length;

function updateCounts() {
  const answered = answeredCount();
  const flagged = Object.keys(S.rec.flags).length;
  $('#cntAnswered').textContent = answered;
  $('#cntEmpty').textContent = TOTAL - answered;
  $('#cntFlag').textContent = flagged;
  $('#sideToggleText').textContent = `${answered}/${TOTAL}`;
  $('#progressBar').style.width = `${(answered / TOTAL) * 100}%`;
  const visited = new Set(S.rec.visited || []);
  S.exam.sections.forEach((sec) => {
    let n = 0;
    for (let i = sec.from; i <= sec.to; i++) if (S.rec.answers[i]) n++;
    const tab = $(`.stab[data-page="${sec.page}"]`);
    const total = sec.to - sec.from + 1;
    tab.querySelector('[data-count]').textContent = `${n}/${total} terjawab`;
    let state = 'empty';
    if (n === total) state = 'done';
    else if (n > 0 || (visited.has(sec.page) && sec.page !== S.page)) state = 'partial';
    tab.dataset.state = state;
    if (sec.page === S.page) $('#pageStat').textContent = `${n}/${total} terjawab`;
  });
}

function goPage(page, { scroll = true } = {}) {
  const p = Math.min(S.exam.sections.length, Math.max(1, page));
  S.page = p;
  const sec = S.exam.sections[p - 1];
  $$('.qpage').forEach((el) => { el.hidden = Number(el.dataset.page) !== p; });
  $$('.stab').forEach((el) => {
    if (Number(el.dataset.page) === p) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
  $$('#pageDots span').forEach((d, i) => d.classList.toggle('on', i === p - 1));
  $$('.qbtn').forEach((b) => {
    const n = Number(b.dataset.no);
    b.classList.toggle('is-current-page', n >= sec.from && n <= sec.to);
  });
  $('#pageKicker').textContent = `Halaman ${p} dari ${S.exam.sections.length}`;
  $('#pageTitle').textContent = `${sec.code}. ${sec.title}`;
  $('#pageRange').textContent = `Soal ${sec.from}–${sec.to}`;
  $('#prevBtn').disabled = p === 1;
  const last = p === S.exam.sections.length;
  $('#nextBtn').hidden = last;
  $('#finishBtn').hidden = !last;
  S.rec.page = p;
  S.rec.visited = Array.from(new Set([...(S.rec.visited || []), p]));
  persist();
  updateCounts();
  $(`.stab[data-page="${p}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (scroll) window.scrollTo({ top: 0, behavior: 'smooth' });
}

function jumpTo(no) {
  const sec = sectionOf(no);
  if (sec.page !== S.page) goPage(sec.page, { scroll: false });
  const card = $(`#q-${no}`);
  // Bila soal punya tabel/bacaan di atasnya, gulir ke sana agar tabel ikut terlihat.
  const stim = card.previousElementSibling;
  (stim?.classList.contains('q-stimulus') ? stim : card).scrollIntoView({ behavior: 'smooth', block: 'start' });
  card.classList.remove('is-highlight');
  void card.offsetWidth;
  card.classList.add('is-highlight');
}

/* ------------------------------------------------------------------ */
/* Timer, pemantauan, sinkronisasi                                     */
/* ------------------------------------------------------------------ */

function startTimer() {
  const ring = $('#timerRing');
  S.timer = createTimer({
    startTime: S.rec.startTime,
    endTime: S.rec.endTime,
    now: serverNow,
    onTick: ({ text, level, progress }) => {
      $('#timerText').textContent = text;
      $('#timer').dataset.level = level;
      ring.style.strokeDashoffset = String(RING * (1 - progress));
      if (level !== S.lastLevel) {
        if (level === 'warn') toast('Sisa waktu 10 menit. Periksa kembali jawabanmu.', 'warn', 6000);
        if (level === 'danger') toast('Sisa waktu 5 menit!', 'warn', 6000);
        S.lastLevel = level;
      }
    },
    onExpire: () => doSubmit('TIMEOUT'),
  });
  S.timer.start();
}

function updateWarnUi() {
  const c = S.rec.violations || 0;
  $('#sideWarnCount').textContent = c;
  $('#sideWarn').dataset.level = c ? String(warningLevel(c, S.antiCheat.maxWarnings)) : '0';
}

function setupAntiCheat(reloaded) {
  const a = S.antiCheat;
  S.ac = createAntiCheat({
    detectTab: a.detectTab,
    detectFullscreen: a.detectFullscreen,
    sound: a.sound,
    maxWarnings: a.maxWarnings,
    policy: a.policy,
    initialCount: S.rec.violations || 0,
    onViolation: ({ count, type, at }) => {
      S.rec.violations = count;
      S.rec.lastViolationAt = at;
      S.rec.violationLog = [...(S.rec.violationLog || []), { type, at }].slice(-100);
      persist();
      updateWarnUi();
      scheduleSync();
    },
    onLimit: () => {
      if (a.policy === 'TANDAI_DAN_KUMPULKAN') setTimeout(() => doSubmit('LIMIT'), 3000);
    },
    ui: {
      overlay: $('#warnOverlay'), card: $('#warnCard'), count: $('#warnCount'), max: $('#warnMax'),
      text: $('#warnText'), note: $('#warnNote'), btnOk: $('#warnOk'), btnFs: $('#warnFs'),
      banner: $('#fsBanner'), bannerBtn: $('#fsBannerBtn'),
    },
  });
  S.ac.arm();
  const recent = S.rec.lastViolationAt && Date.now() - S.rec.lastViolationAt < 3000;
  if (reloaded && (a.detectTab || a.detectFullscreen) && !recent) S.ac.record('reload');
}

function updateNet() {
  const online = navigator.onLine !== false && !S.offline;
  const el = $('#netStatus');
  el.classList.toggle('is-offline', !online);
  el.innerHTML = `${iconSvg(online ? 'wifi' : 'wifi-off')}<span>${online ? 'Online' : 'Luring'}</span>`;
}

function startHeartbeat() {
  const beat = async () => {
    await sync();
    if (!S.submitting) S.heartbeat = setTimeout(beat, CONFIG.HEARTBEAT_MS + Math.random() * 20000);
  };
  S.heartbeat = setTimeout(beat, 15000 + Math.random() * 25000);
}

let syncing = false;
async function sync() {
  if (S.submitting || !S.rec || syncing) return;
  syncing = true;
  try {
    const d = await api('syncSession', {
      sessionId: S.rec.sessionId,
      deviceToken: S.rec.deviceToken,
      violations: S.rec.violations || 0,
      answered: answeredCount(),
    }, { retries: 1, timeoutMs: 20000 });
    S.offline = false;
    S.rec.clockOffset = clockOffset();
    if (d.endTime && d.endTime !== S.rec.endTime) {
      S.rec.endTime = d.endTime;
      S.timer?.setEndTime(d.endTime);
    }
    persist();
    if (d.status === 'SELESAI') doSubmit(S.rec.submitReason || 'MANUAL');
    else if (d.status === 'DIBATALKAN') {
      clearExamData(S.rec);
      block(TITLES.SESSION_CLOSED, 'Guru pengawas membatalkan sesi ujian ini. Silakan hubungi guru pengawas.');
    }
  } catch (e) {
    if (e.code === 'SESSION_TAKEN' || e.code === 'INVALID_SESSION') {
      clearExamData(S.rec);
      block(TITLES[e.code] || 'Sesi tidak valid', e.message);
    } else if (e.network || e.retryable) {
      S.offline = true;
    }
  } finally {
    syncing = false;
    updateNet();
  }
}
const scheduleSync = debounce(sync, 4000);

/* ------------------------------------------------------------------ */
/* Pengumpulan                                                         */
/* ------------------------------------------------------------------ */

function openSubmitDialog() {
  if (S.submitting) return;
  const answered = answeredCount();
  const empty = [];
  for (let n = 1; n <= TOTAL; n++) if (!S.rec.answers[n]) empty.push(n);
  const flagged = Object.keys(S.rec.flags).map(Number).sort((a, b) => a - b);
  const back = document.createElement('div');
  back.className = 'modal-backdrop';
  back.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="sumTitle">
      <div class="modal-title" id="sumTitle">${iconSvg('clipboard-check')}<span>Ringkasan sebelum mengumpulkan</span></div>
      <div class="modal-body">
        <div class="summary-grid">
          <div><b>${TOTAL}</b><span>Total soal</span></div>
          <div class="ok"><b>${answered}</b><span>Terjawab</span></div>
          <div class="no"><b>${empty.length}</b><span>Belum dijawab</span></div>
        </div>
        ${empty.length ? `<p><b>Soal yang belum dijawab</b> (klik untuk membuka):</p>
          <div class="chips">${empty.map((n) => `<button type="button" class="chip" data-no="${n}">${n}</button>`).join('')}</div>` : '<div class="alert alert-success">' + iconSvg('circle-check') + '<div>Semua soal sudah dijawab.</div></div>'}
        ${flagged.length ? `<p style="margin-top:14px"><b>Ditandai ragu-ragu:</b></p>
          <div class="chips">${flagged.map((n) => `<button type="button" class="chip flag" data-no="${n}">${n}</button>`).join('')}</div>` : ''}
        <div class="alert alert-warn" style="margin-top:16px">${iconSvg('triangle-alert')}
          <div>Setelah dikumpulkan, jawaban <b>tidak dapat diubah</b> dan ujian <b>tidak dapat diulang</b>.</div></div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-ghost" data-act="no">Periksa lagi</button>
        <button type="button" class="btn btn-success" data-act="yes">${iconSvg('send')} Ya, kumpulkan sekarang</button>
      </div>
    </div>`;
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  back.addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (chip) { close(); jumpTo(Number(chip.dataset.no)); return; }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'no' || e.target === back) close();
    if (act === 'yes') { close(); doSubmit('MANUAL'); }
  });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(back);
  back.querySelector('[data-act="no"]').focus();
}

function lockExam() {
  S.locked = true;
  $('#exam').classList.add('is-locked');
  $$('#questions input').forEach((i) => { i.disabled = true; });
  $$('.modal-backdrop').forEach((m) => m.remove());
}

async function doSubmit(reason) {
  if (S.submitting) return;
  S.submitting = true;
  S.ac?.disarm();
  S.timer?.stop();
  clearTimeout(S.heartbeat);
  if (!$('#exam').hidden) lockExam();
  S.rec.phase = 'submitting';
  S.rec.submitReason = S.rec.submitReason || reason;
  saveExam(S.rec);
  await submitLoop();
}

/** Dipanggil saat halaman dibuka dan masih ada jawaban yang belum terkirim. */
async function resumeSubmission() {
  S.submitting = true;
  S.rec.phase = 'submitting';
  saveExam(S.rec);
  show('loading');
  setLoading('Mengirim jawaban yang tertunda…', `${S.rec.student?.nama || ''}`);
  window.addEventListener('beforeunload', onBeforeUnload);
  window.addEventListener('online', () => S.retryNow?.());
  await submitLoop();
}

function setSubmitUi(state, info = {}) {
  const ov = $('#submitOverlay');
  ov.hidden = false;
  const sending = state === 'sending';
  $('#submitSpinner').hidden = !sending;
  $('#submitIcon').hidden = sending;
  $('#submitActions').hidden = state !== 'retry';
  if (state === 'sending') {
    $('#submitTitle').textContent = S.rec.submitReason === 'TIMEOUT' ? 'Waktu habis — mengirim jawaban…' : 'Mengirim jawaban…';
    $('#submitText').textContent = info.text || 'Jangan menutup halaman ini.';
  } else if (state === 'retry') {
    $('#submitTitle').textContent = 'Jawaban belum terkirim';
    $('#submitText').textContent = `${info.message} Mencoba lagi otomatis dalam ${Math.ceil(info.wait / 1000)} detik…`;
  } else {
    $('#submitTitle').textContent = 'Jawaban tidak dapat dikirim';
    $('#submitText').textContent = info.message;
    $('#submitActions').hidden = false;
    $('#submitRetry').outerHTML = '<a href="index.html" class="btn btn-primary" id="submitRetry">Kembali ke halaman awal</a>';
  }
}

async function submitLoop() {
  let attempt = 0;
  for (;;) {
    setSubmitUi('sending');
    try {
      const result = await api('submitExam', {
        sessionId: S.rec.sessionId,
        deviceToken: S.rec.deviceToken,
        answers: answersArray(S.rec, TOTAL),
        violations: S.rec.violations || 0,
        reason: S.rec.submitReason || 'MANUAL',
      }, {
        retries: 2,
        onRetry: ({ attempt: a, retries }) => setSubmitUi('sending', { text: `Server sibuk, mencoba lagi (${a}/${retries})…` }),
      });
      return finish(result);
    } catch (e) {
      if (e.network || e.retryable) {
        const wait = backoffDelay(Math.min(attempt++, 4));
        setSubmitUi('retry', { message: e.message, wait });
        await new Promise((resolve) => {
          const t = setTimeout(resolve, wait);
          S.retryNow = () => { clearTimeout(t); S.retryNow = null; resolve(); };
          $('#submitRetry').onclick = () => S.retryNow?.();
        });
        continue;
      }
      if (['SESSION_CLOSED', 'SESSION_TAKEN', 'INVALID_SESSION'].includes(e.code)) clearExamData(S.rec);
      setSubmitUi('error', { message: `${e.message}` });
      window.removeEventListener('beforeunload', onBeforeUnload);
      await exitFullscreen();
      return;
    }
  }
}

async function finish(result) {
  S.rec.phase = 'done';
  session.set(KEYS.result, { ...result, receivedAt: Date.now() });
  clearExamData(S.rec);
  stopEverything();
  await exitFullscreen();
  location.replace('result.html');
}

init();
