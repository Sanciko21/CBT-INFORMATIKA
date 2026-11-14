/**
 * admin.js — Dashboard guru/admin.
 *
 * Halaman ini hanya antarmuka. SETIAP aksi diverifikasi ulang di server (requireAdmin_),
 * sehingga menyembunyikan/menampilkan menu di sini bukan mekanisme keamanan.
 * Token sesi admin disimpan di sessionStorage (hilang saat tab ditutup).
 */
import { CONFIG, isApiConfigured } from './config.js';
import { api } from './api.js';
import { session, KEYS } from './store.js';
import {
  $, $$, esc, renderIcons, iconSvg, toast, confirmDialog, setBusy, setTimezone,
  fmtDateTime, fmtTime, fmtIsoDate, debounce, pad2,
} from './ui.js';
import { buildXlsx, buildCsv, downloadBlob } from './xlsx.js';

const A = {
  token: null, user: null, exp: 0, view: 'dashboard',
  dash: null, settings: null, permits: null, keyData: null, keyDraft: null, keyDirty: false,
  charts: {}, table: { sort: 'idx', dir: 1, page: 1, size: 50 }, monitorTimer: null,
};

const VIEWS = {
  dashboard: ['Dashboard', 'Ringkasan pelaksanaan ujian'],
  hasil: ['Hasil Ujian', 'Rekap hasil akhir seluruh siswa (jawaban per nomor tidak disimpan)'],
  pantau: ['Pemantauan', 'Peserta yang sedang mengerjakan ujian'],
  jadwal: ['Jadwal Ujian', 'Tanggal, jam, dan status ujian utama per kelas'],
  susulan: ['Ujian Susulan', 'Izin susulan & pengulangan — semuanya tercatat'],
  kunci: ['Kunci Jawaban', 'Disimpan hanya di server, tidak pernah dikirim ke siswa'],
  pengaturan: ['Pengaturan', 'Durasi, pemantauan anti-cheat, dan akun'],
  log: ['Log Aktivitas', 'Jejak perubahan oleh admin'],
};

const STATUS_LABEL = {
  BELUM_UJIAN: ['badge-gray', 'Belum ujian'],
  SEDANG_UJIAN: ['', 'Sedang ujian'],
  TIDAK_MENGUMPULKAN: ['badge-red', 'Tidak mengumpulkan'],
  SELESAI: ['badge-green', 'Selesai'],
  SELESAI_WAKTU_HABIS: ['badge-green', 'Selesai (waktu habis)'],
  SELESAI_BATAS_PELANGGARAN: ['badge-amber', 'Selesai (batas peringatan)'],
  TERLAMBAT: ['badge-amber', 'Terlambat'],
};
const PERMIT_STATE = {
  AKTIF: ['badge-green', 'Aktif'],
  AKAN_DATANG: ['', 'Akan datang'],
  DIGUNAKAN: ['badge-violet', 'Digunakan'],
  KEDALUWARSA: ['badge-gray', 'Kedaluwarsa'],
  DICABUT: ['badge-red', 'Dicabut'],
};
const SCHED_STATE = {
  BUKA: ['badge-green', 'Dibuka'],
  BERLANGSUNG: ['badge-green', 'Berlangsung'],
  AKAN_DATANG: ['', 'Akan datang'],
  BERAKHIR: ['badge-gray', 'Berakhir'],
  TUTUP: ['badge-gray', 'Tutup'],
  BELUM_DIATUR: ['badge-gray', 'Belum diatur'],
};

const badge = (map, key) => {
  const [cls, label] = map[key] || ['badge-gray', key || '—'];
  return `<span class="badge state-badge ${cls}">${esc(label)}</span>`;
};

/* ------------------------------------------------------------------ */
/* API & sesi                                                          */
/* ------------------------------------------------------------------ */

async function call(action, payload = {}, opts = {}) {
  try {
    return await api(action, { ...payload, token: A.token }, { retries: 2, ...opts });
  } catch (e) {
    if (e.code === 'AUTH_REQUIRED' || e.code === 'AUTH_EXPIRED') logout(e.message);
    throw e;
  }
}

function showOnly(id) {
  ['bootView', 'loginView', 'appView'].forEach((v) => { $(`#${v}`).hidden = v !== id; });
}

function showLogin(message) {
  stopMonitor();
  showOnly('loginView');
  const err = $('#loginError');
  if (message) {
    err.innerHTML = `${iconSvg('circle-alert')}<div>${esc(message)}</div>`;
    err.hidden = false;
  } else err.hidden = true;
  $('#loginUser').focus();
}

function logout(message) {
  if (A.token) api('adminLogout', { token: A.token }, { retries: 0 }).catch(() => {});
  A.token = null;
  session.remove(KEYS.admin);
  Object.values(A.charts).forEach((c) => c.destroy());
  A.charts = {};
  showLogin(message);
}

/* Tombol mata: tampilkan / sembunyikan isi kolom password. */
function setPasswordVisible(btn, visible) {
  const input = document.getElementById(btn.getAttribute('aria-controls'));
  if (!input) return;
  input.type = visible ? 'text' : 'password';
  const label = visible ? 'Sembunyikan password' : 'Tampilkan password';
  btn.setAttribute('aria-pressed', String(visible));
  btn.setAttribute('aria-label', label);
  btn.title = label;
  btn.innerHTML = iconSvg(visible ? 'eye-off' : 'eye');
}

function hidePasswords(root = document) {
  $$('.pw-toggle', root).forEach((btn) => setPasswordVisible(btn, false));
}

document.addEventListener('click', (e) => {
  const btn = e.target.closest('.pw-toggle');
  if (!btn) return;
  const input = document.getElementById(btn.getAttribute('aria-controls'));
  if (!input) return;
  setPasswordVisible(btn, input.type === 'password');
  input.focus({ preventScroll: true });
});

async function boot() {
  renderIcons(document);
  if (CONFIG.API_URL.startsWith('/')) {
    // Server lokal (tools/dev-server.mjs) memakai database & akun sendiri, terpisah dari Google.
    $('#loginHint').innerHTML = '<b>Mode lokal (localhost).</b> Akun dari Google Spreadsheet tidak berlaku di sini. '
      + 'Gunakan pengguna <b>guru</b> dengan password yang tercetak di terminal saat server lokal dijalankan.';
  }
  if (!isApiConfigured()) {
    showLogin('URL server Google Apps Script belum diisi pada js/config.js.');
    $('#loginBtn').disabled = true;
    return;
  }
  const saved = session.get(KEYS.admin);
  if (saved && saved.token && saved.exp > Date.now()) {
    A.token = saved.token;
    A.user = saved.user;
    A.exp = saved.exp;
    try {
      await call('adminMe', {}, { retries: 1 });
      enterApp();
      return;
    } catch { /* tampilkan login */ }
  }
  showLogin();
}

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = $('#loginUser').value.trim();
  const password = $('#loginPass').value;
  const btn = $('#loginBtn');
  $('#loginError').hidden = true;
  if (!username || !password) return showLogin('Nama pengguna dan password wajib diisi.');
  setBusy(btn, true, 'Memeriksa…');
  try {
    const d = await api('adminLogin', { username, password }, { retries: 1 });
    A.token = d.token;
    A.user = d.username;
    A.exp = d.expiresAt;
    session.set(KEYS.admin, { token: d.token, user: d.username, exp: d.expiresAt });
    $('#loginPass').value = '';
    hidePasswords($('#loginForm'));
    enterApp();
  } catch (err) {
    showLogin(err.message);
  } finally {
    setBusy(btn, false);
  }
});

let appBound = false;
function enterApp() {
  showOnly('appView');
  $('#userName').textContent = A.user;
  $('#userInitials').textContent = (A.user || 'G')[0].toUpperCase();
  $('#userExp').textContent = `Sesi s.d. ${fmtTime(A.exp)}`;
  if (!appBound) bindApp();
  appBound = true;
  route();
}

function bindApp() {
  window.addEventListener('hashchange', route);
  $('#logoutBtn').addEventListener('click', () => logout());
  $('#refreshBtn').addEventListener('click', () => loadView(A.view, true));
  $('#menuBtn').addEventListener('click', () => toggleSidebar(true));
  $('#sideBackdrop').addEventListener('click', () => toggleSidebar(false));
  bindResults();
  bindSchedule();
  bindPermits();
  bindKey();
  bindSettings();
  $('#autoRefresh').addEventListener('change', () => (A.view === 'pantau' ? startMonitor() : null));
  window.addEventListener('beforeunload', (e) => {
    if (A.keyDirty) { e.preventDefault(); e.returnValue = ''; }
  });
}

function toggleSidebar(open) {
  $('#sidebar').classList.toggle('is-open', open);
  $('#sideBackdrop').classList.toggle('is-open', open);
}

function route() {
  const v = (location.hash || '#dashboard').slice(1);
  A.view = VIEWS[v] ? v : 'dashboard';
  $$('.view').forEach((s) => { s.hidden = s.dataset.view !== A.view; });
  $$('.side-nav a').forEach((a) => a.classList.toggle('is-active', a.dataset.view === A.view));
  $('#viewTitle').textContent = VIEWS[A.view][0];
  $('#viewSub').textContent = VIEWS[A.view][1];
  toggleSidebar(false);
  if (A.view === 'pantau') startMonitor(); else stopMonitor();
  loadView(A.view, false);
}

async function loadView(view, force) {
  const btn = $('#refreshBtn');
  btn.disabled = true;
  try {
    switch (view) {
      case 'dashboard': await ensureDash(force); renderDashboard(); break;
      case 'hasil': await ensureDash(force); renderResults(); break;
      case 'pantau': await loadMonitor(); break;
      case 'jadwal': await Promise.all([ensureSettings(force), ensureDash(force)]); renderSchedule(); break;
      case 'susulan': await Promise.all([ensureDash(force), loadPermits()]); renderPermitForm(); renderPermits(); break;
      case 'kunci': if (force || !A.keyData || !A.keyDirty) await loadKey(); renderKey(); break;
      case 'pengaturan': await ensureSettings(force); renderSettings(); break;
      case 'log': await loadLog(); break;
      default: break;
    }
    $('#updatedAt').textContent = `Diperbarui ${fmtTime(Date.now())}`;
  } catch (e) {
    if (A.token) toast(e.message, 'error', 7000);
  } finally {
    btn.disabled = false;
  }
}

async function ensureDash(force) {
  if (A.dash && !force) return A.dash;
  A.dash = await call('adminDashboard');
  setTimezone(CONFIG.SCHOOL_TIMEZONE);
  $('#navKey').hidden = A.dash.keyComplete;
  $('#navActive').hidden = !A.dash.stats.active;
  $('#navActive').textContent = A.dash.stats.active;
  return A.dash;
}

async function ensureSettings(force) {
  if (A.settings && !force) return A.settings;
  A.settings = await call('adminGetSettings');
  setTimezone(A.settings.timezone);
  return A.settings;
}

function promptDialog({ title, label, placeholder = '', minLength = 0, confirmText = 'Simpan', tone = 'primary', icon }) {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    back.innerHTML = `
      <form class="modal" role="dialog" aria-modal="true">
        <div class="modal-title">${icon ? iconSvg(icon) : ''}<span>${esc(title)}</span></div>
        <div class="modal-body field"><label for="pdIn">${esc(label)}</label>
          <textarea id="pdIn" class="textarea" placeholder="${esc(placeholder)}" maxlength="300"></textarea>
          <span class="hint" id="pdHint"></span></div>
        <div class="modal-actions">
          <button type="button" class="btn btn-ghost" data-act="no">Batal</button>
          <button type="submit" class="btn ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}">${esc(confirmText)}</button>
        </div>
      </form>`;
    const done = (v) => { back.remove(); resolve(v); };
    back.addEventListener('click', (e) => { if (e.target === back || e.target.closest('[data-act="no"]')) done(null); });
    back.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      const v = back.querySelector('#pdIn').value.trim();
      if (v.length < minLength) {
        back.querySelector('#pdHint').textContent = `Minimal ${minLength} karakter.`;
        return;
      }
      done(v);
    });
    document.body.appendChild(back);
    back.querySelector('#pdIn').focus();
  });
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                           */
/* ------------------------------------------------------------------ */

function kpi(icon, value, label, cls = '', extra = '') {
  return `<div class="kpi ${cls}"><div class="ico">${iconSvg(icon)}</div><b>${value}</b><span>${esc(label)}</span>${extra}</div>`;
}

function renderDashboard() {
  const d = A.dash;
  const s = d.stats;
  const pct = s.totalStudents ? Math.round((s.done / s.totalStudents) * 100) : 0;
  const fmtNum = (v) => (v === null || v === undefined ? '—' : String(v).replace('.', ','));
  $('#kpis').innerHTML = [
    kpi('users', s.totalStudents, 'Siswa terdaftar'),
    kpi('circle-check', s.done, 'Sudah ujian', 'green', `<div class="bar"><i style="width:${pct}%"></i></div><small>${pct}% dari seluruh siswa</small>`),
    kpi('clock', s.notDone, 'Belum ujian', '', s.notSubmitted ? `<small>${s.notSubmitted} waktu habis tanpa pengumpulan</small>` : ''),
    kpi('radar', s.active, 'Sedang ujian', 'violet'),
    kpi('chart-column', fmtNum(s.average), 'Rata-rata nilai'),
    kpi('trophy', fmtNum(s.highest), 'Nilai tertinggi', 'green'),
    kpi('trending-down', fmtNum(s.lowest), 'Nilai terendah', 'red'),
    kpi('shield-alert', s.flagged, 'Perlu pemeriksaan', 'amber'),
  ].join('');

  const alerts = [];
  if (!d.keyComplete) {
    alerts.push(`<div class="alert alert-warn">${iconSvg('key-round')}<div><strong>Kunci jawaban belum lengkap (${d.keyFilled}/40).</strong>Siswa belum dapat memulai ujian sampai seluruh kunci diisi. <a href="#kunci">Isi kunci jawaban →</a></div></div>`);
  }
  if (d.settings.statusUjian !== 'AKTIF') {
    alerts.push(`<div class="alert alert-warn">${iconSvg('lock')}<div><strong>Status ujian NONAKTIF.</strong>Semua akses siswa baru ditutup. <a href="#jadwal">Atur status →</a></div></div>`);
  }
  if (d.issues && d.issues.length) {
    alerts.push(`<div class="alert alert-error">${iconSvg('database')}<div><strong>Periksa DATA_SISWA</strong>${d.issues.slice(0, 8).map((i) => `• ${esc(i)}`).join('<br>')}</div></div>`);
  }
  $('#dashAlerts').innerHTML = alerts.join('');

  $('#classTable').innerHTML = `<thead><tr><th>Kelas</th><th class="num">Siswa</th><th class="num">Selesai</th><th class="num">Sedang</th><th class="num">Rata-rata</th><th class="num">Perlu periksa</th></tr></thead>
    <tbody>${s.perClass.map((c) => `<tr><td><b>${esc(c.kelas)}</b></td><td class="num">${c.total}</td><td class="num">${c.done}</td><td class="num">${c.active || ''}</td><td class="num">${c.average === null ? '<span class="muted">—</span>' : fmtNum(c.average)}</td><td class="num">${c.flagged || ''}</td></tr>`).join('')}</tbody>`;
  renderCharts(s);
}

function renderCharts(s) {
  if (!window.Chart) return;
  const Chart = window.Chart;
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  Chart.defaults.color = '#64708a';
  const labels = s.perClass.map((c) => c.kelas);
  const make = (id, config) => {
    A.charts[id]?.destroy();
    A.charts[id] = new Chart($(`#${id}`), config);
  };
  const grid = { color: 'rgba(100,112,138,.12)' };
  make('chartAvg', {
    type: 'bar',
    data: { labels, datasets: [{ label: 'Rata-rata', data: s.perClass.map((c) => c.average ?? 0), backgroundColor: '#2f6bff', borderRadius: 8, maxBarThickness: 36 }] },
    options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { min: 0, max: 100, grid }, x: { grid: { display: false } } } },
  });
  make('chartProgress', {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label: 'Selesai', data: s.perClass.map((c) => c.done), backgroundColor: '#16a34a', borderRadius: 6, maxBarThickness: 36 },
        { label: 'Sedang ujian', data: s.perClass.map((c) => c.active), backgroundColor: '#7c5cff', borderRadius: 6, maxBarThickness: 36 },
        { label: 'Belum', data: s.perClass.map((c) => c.total - c.done - c.active), backgroundColor: '#cfd7e6', borderRadius: 6, maxBarThickness: 36 },
      ],
    },
    options: { maintainAspectRatio: false, scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, grid, ticks: { precision: 0 } } }, plugins: { legend: { position: 'bottom' } } },
  });
  make('chartDist', {
    type: 'bar',
    data: {
      labels: ['0–9', '10–19', '20–29', '30–39', '40–49', '50–59', '60–69', '70–79', '80–89', '90–100'],
      datasets: [{ label: 'Jumlah siswa', data: s.distribution, backgroundColor: s.distribution.map((_, i) => (i < 6 ? '#f59e0b' : i < 8 ? '#2f6bff' : '#16a34a')), borderRadius: 8, maxBarThickness: 40 }],
    },
    options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { grid, ticks: { precision: 0 } }, x: { grid: { display: false } } } },
  });
}

/* ------------------------------------------------------------------ */
/* Hasil ujian                                                         */
/* ------------------------------------------------------------------ */

function bindResults() {
  const rerender = () => { A.table.page = 1; renderResults(); };
  $('#fKelas').addEventListener('change', rerender);
  $('#fStatus').addEventListener('change', rerender);
  $('#fSearch').addEventListener('input', debounce(rerender, 200));
  $('#pageSize').addEventListener('change', () => { A.table.size = Number($('#pageSize').value); rerender(); });
  $('#pgPrev').addEventListener('click', () => { A.table.page--; renderResults(); });
  $('#pgNext').addEventListener('click', () => { A.table.page++; renderResults(); });
  $$('#resultsTable th[data-sort]').forEach((th) => th.addEventListener('click', () => {
    const k = th.dataset.sort;
    A.table.dir = A.table.sort === k ? -A.table.dir : 1;
    A.table.sort = k;
    renderResults();
  }));
  $('#exportCsv').addEventListener('click', () => exportResults('csv'));
  $('#exportXlsx').addEventListener('click', () => exportResults('xlsx'));
}

function filteredRows() {
  const rows = A.dash.rows.map((r, i) => ({ ...r, idx: i + 1 }));
  const kelas = $('#fKelas').value;
  const status = $('#fStatus').value;
  const q = $('#fSearch').value.trim().toLowerCase();
  let out = rows.filter((r) => (!kelas || r.kelas === kelas) && (!q || r.nama.toLowerCase().includes(q)));
  if (status === 'SELESAI_ALL') out = out.filter((r) => r.nilai !== null);
  else if (status === 'PERLU_PEMERIKSAAN') out = out.filter((r) => r.pengawasan === 'PERLU_PEMERIKSAAN');
  else if (status === 'SUSULAN') out = out.filter((r) => r.jenis === 'SUSULAN');
  else if (status) out = out.filter((r) => r.status === status);
  const { sort, dir } = A.table;
  const val = (r) => (sort === 'durasi' ? (r.durasi ? Number(r.durasi.split(':')[0]) * 60 + Number(r.durasi.split(':')[1]) : null) : r[sort]);
  out.sort((a, b) => {
    const x = val(a);
    const y = val(b);
    if (x === null || x === undefined || x === '') return 1;
    if (y === null || y === undefined || y === '') return -1;
    if (sort === 'kelas') return dir * (a.idx - b.idx);
    return dir * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'id'));
  });
  return out;
}

function renderResults() {
  const kelasSel = $('#fKelas');
  if (!kelasSel.options.length) {
    const classes = [...new Set(A.dash.rows.map((r) => r.kelas))];
    kelasSel.innerHTML = '<option value="">Semua kelas</option>' + classes.map((k) => `<option>${esc(k)}</option>`).join('');
  }
  const rows = filteredRows();
  const { size } = A.table;
  const pages = Math.max(1, Math.ceil(rows.length / size));
  A.table.page = Math.min(Math.max(1, A.table.page), pages);
  const slice = rows.slice((A.table.page - 1) * size, A.table.page * size);
  $$('#resultsTable th[data-sort]').forEach((th) => {
    if (th.dataset.sort === A.table.sort) th.setAttribute('aria-sort', A.table.dir > 0 ? 'ascending' : 'descending');
    else th.removeAttribute('aria-sort');
  });
  const pill = (n) => (n === null ? '<span class="muted">—</span>' : `<span class="score-pill ${n < 60 ? 'lo' : n >= 85 ? 'hi' : ''}">${n}</span>`);
  const num = (n) => (n === null || n === undefined ? '<span class="muted">—</span>' : n);
  $('#resultsTable tbody').innerHTML = slice.length ? slice.map((r, i) => `
    <tr>
      <td class="muted">${(A.table.page - 1) * size + i + 1}</td>
      <td>${pad2(r.noAbsen)}</td>
      <td class="name">${esc(r.nama)}${r.orphan ? ' <span class="badge badge-red">tidak di DATA_SISWA</span>' : ''}</td>
      <td>${esc(r.kelas)}</td>
      <td>${badge(STATUS_LABEL, r.status)}</td>
      <td class="num">${pill(r.nilai)}</td>
      <td class="num">${num(r.benar)}</td>
      <td class="num">${num(r.salah)}</td>
      <td class="num">${num(r.kosong)}</td>
      <td>${r.durasi ? esc(r.durasi) : '<span class="muted">—</span>'}</td>
      <td class="num">${r.violations || (r.status === 'BELUM_UJIAN' ? '<span class="muted">—</span>' : 0)}</td>
      <td>${r.pengawasan === 'PERLU_PEMERIKSAAN' ? '<span class="badge badge-amber">Perlu pemeriksaan</span>' : r.pengawasan ? '<span class="badge badge-green">Normal</span>' : '<span class="muted">—</span>'}</td>
      <td>${r.jenis ? `<span class="badge ${r.jenis === 'SUSULAN' ? 'badge-violet' : ''}">${esc(r.jenis)}</span>` : '<span class="muted">—</span>'}</td>
    </tr>`).join('') : '<tr><td colspan="13" class="empty">Tidak ada data yang cocok.</td></tr>';
  $('#pagerInfo').textContent = `${rows.length} siswa ditampilkan dari ${A.dash.rows.length}`;
  $('#pgNum').textContent = `${A.table.page}/${pages}`;
  $('#pgPrev').disabled = A.table.page <= 1;
  $('#pgNext').disabled = A.table.page >= pages;
}

function exportResults(kind) {
  if (!A.dash) return;
  const rows = filteredRows();
  const header = ['No.', 'Nomor Absen', 'Nama', 'Kelas', 'Status Ujian', 'Nilai', 'Benar', 'Salah', 'Tidak Dijawab', 'Durasi', 'Jumlah Peringatan', 'Status Pengawasan', 'Jenis Ujian', 'Waktu Pengumpulan'];
  const data = rows.map((r, i) => [
    i + 1, r.noAbsen, r.nama, r.kelas, (STATUS_LABEL[r.status] || [0, r.status])[1],
    r.nilai, r.benar, r.salah, r.kosong, r.durasi || '', r.status === 'BELUM_UJIAN' ? '' : r.violations,
    r.pengawasan === 'PERLU_PEMERIKSAAN' ? 'Perlu pemeriksaan' : r.pengawasan ? 'Normal' : '',
    r.jenis || '', r.timestamp ? fmtDateTime(r.timestamp) : '',
  ]);
  const kelas = $('#fKelas').value || 'semua-kelas';
  const stamp = new Date().toISOString().slice(0, 10);
  const name = `hasil-ujian-informatika-bab4-${kelas.replace(/\./g, '')}-${stamp}`;
  if (kind === 'csv') downloadBlob(buildCsv([header, ...data]), `${name}.csv`);
  else downloadBlob(buildXlsx([header, ...data], { sheetName: 'Hasil Ujian', widths: [6, 8, 36, 9, 22, 7, 7, 7, 12, 9, 10, 18, 11, 20] }), `${name}.xlsx`);
  toast(`${data.length} baris diekspor.`, 'success');
}

/* ------------------------------------------------------------------ */
/* Pemantauan                                                          */
/* ------------------------------------------------------------------ */

function startMonitor() {
  stopMonitor();
  if ($('#autoRefresh').checked) A.monitorTimer = setInterval(() => { if (!document.hidden) loadMonitor().catch(() => {}); }, 30000);
}
function stopMonitor() {
  clearInterval(A.monitorTimer);
  A.monitorTimer = null;
}

async function loadMonitor() {
  const m = await call('adminMonitor', {}, { retries: 1 });
  const now = m.now;
  $('#activeCount').textContent = m.active.length;
  $('#navActive').hidden = !m.active.length;
  $('#navActive').textContent = m.active.length;
  const left = (s) => {
    const ms = s.end - now;
    if (ms <= 0) return '<span class="badge badge-red">Habis</span>';
    return `${Math.floor(ms / 60000)} mnt`;
  };
  const seen = (t) => {
    if (!t) return '<span class="muted">belum ada</span>';
    const mins = Math.round((now - t) / 60000);
    return mins <= 0 ? 'baru saja' : `${mins} mnt lalu`;
  };
  $('#activeTable').innerHTML = `<thead><tr><th>Nama</th><th>Kelas</th><th>Absen</th><th>Jenis</th><th>Mulai</th><th>Sisa</th><th class="num">Terjawab</th><th class="num">Peringatan</th><th>Aktif terakhir</th><th>Aksi</th></tr></thead>
    <tbody>${m.active.length ? m.active.map((s) => `<tr>
      <td class="name">${esc(s.nama)}</td><td>${esc(s.kelas)}</td><td>${pad2(s.noAbsen)}</td>
      <td><span class="badge ${s.jenis === 'SUSULAN' ? 'badge-violet' : ''}">${esc(s.jenis)}</span></td>
      <td>${fmtTime(s.start)}</td><td>${left(s)}</td>
      <td class="num">${s.answered === null ? '<span class="muted">—</span>' : `${s.answered}/40`}</td>
      <td class="num">${s.violations >= m.maxWarnings ? `<span class="badge badge-amber">${s.violations}</span>` : s.violations}</td>
      <td>${seen(s.lastSeen)}</td>
      <td><div class="row-actions">
        <button type="button" class="btn btn-sm" data-release="${esc(s.sessionId)}" data-name="${esc(s.nama)}" ${s.deviceLocked ? '' : 'disabled title="Kunci perangkat sudah dibuka"'}>${iconSvg('smartphone')} Buka kunci perangkat</button>
        <button type="button" class="btn btn-sm btn-ghost" data-cancel="${esc(s.sessionId)}" data-name="${esc(s.nama)}">${iconSvg('ban')} Batalkan</button>
      </div></td></tr>`).join('') : '<tr><td colspan="10" class="empty">Tidak ada peserta yang sedang mengerjakan.</td></tr>'}</tbody>`;
  $('#recentTable').innerHTML = `<thead><tr><th>Waktu</th><th>Nama</th><th>Kelas</th><th class="num">Nilai</th><th>Pengawasan</th></tr></thead>
    <tbody>${m.recent.length ? m.recent.map((r) => `<tr><td>${fmtTime(r.timestamp)}</td><td class="name">${esc(r.nama)}</td><td>${esc(r.kelas)}</td><td class="num">${r.nilai}</td><td>${r.pengawasan === 'PERLU_PEMERIKSAAN' ? `<span class="badge badge-amber">${r.violations} peringatan</span>` : '<span class="badge badge-green">Normal</span>'}</td></tr>`).join('') : '<tr><td colspan="5" class="empty">Belum ada.</td></tr>'}</tbody>`;
  $('#staleTable').innerHTML = `<thead><tr><th>Nama</th><th>Kelas</th><th>Berakhir</th><th>Aksi</th></tr></thead>
    <tbody>${m.stale.length ? m.stale.map((s) => `<tr><td class="name">${esc(s.nama)}</td><td>${esc(s.kelas)}</td><td>${fmtDateTime(s.end)}</td><td><a class="btn btn-sm" href="#susulan" data-prefill="${esc(s.studentId)}" data-kelas="${esc(s.kelas)}">${iconSvg('calendar-plus')} Beri susulan</a></td></tr>`).join('') : '<tr><td colspan="4" class="empty">Tidak ada.</td></tr>'}</tbody>`;
  $('#updatedAt').textContent = `Diperbarui ${fmtTime(Date.now())}`;
}

document.addEventListener('click', async (e) => {
  const rel = e.target.closest('[data-release]');
  const can = e.target.closest('[data-cancel]');
  const pre = e.target.closest('[data-prefill]');
  if (pre) {
    A.prefill = { studentId: pre.dataset.prefill, kelas: pre.dataset.kelas };
    return;
  }
  if (rel) {
    const ok = await confirmDialog({
      title: 'Buka kunci perangkat?',
      icon: 'smartphone',
      html: `Sesi <b>${esc(rel.dataset.name)}</b> dapat dilanjutkan di perangkat lain. Waktu ujian tetap berjalan. Jawaban yang tersimpan di perangkat lama <b>tidak</b> ikut berpindah.<br><br>Pastikan siswa ini benar-benar orang yang sama.`,
      confirmText: 'Buka kunci',
    });
    if (!ok) return;
    try {
      await call('adminReleaseDevice', { sessionId: rel.dataset.release });
      toast('Kunci perangkat dibuka. Minta siswa memilih namanya lagi di perangkat baru.', 'success', 6000);
      loadMonitor();
    } catch (err) { toast(err.message, 'error'); }
  }
  if (can) {
    const reason = await promptDialog({
      title: `Batalkan sesi ${can.dataset.name}?`,
      icon: 'ban',
      label: 'Alasan (wajib, tercatat di log)',
      placeholder: 'mis. Siswa salah memilih nama',
      minLength: 5,
      confirmText: 'Batalkan sesi',
      tone: 'danger',
    });
    if (!reason) return;
    try {
      await call('adminCancelSession', { sessionId: can.dataset.cancel, alasan: reason });
      toast('Sesi dibatalkan. Tidak ada nilai yang tersimpan untuk sesi ini.', 'success', 6000);
      A.dash = null;
      loadMonitor();
    } catch (err) { toast(err.message, 'error'); }
  }
});

/* ------------------------------------------------------------------ */
/* Jadwal                                                              */
/* ------------------------------------------------------------------ */

function bindSchedule() {
  $('#saveSchedule').addEventListener('click', () => saveSchedule());
  $('#scheduleTable').addEventListener('click', (e) => {
    const quick = e.target.closest('[data-quick]');
    if (!quick) return;
    const tr = quick.closest('tr');
    tr.querySelector('[data-f="status"]').value = quick.dataset.quick;
    saveSchedule([tr.dataset.kelas]);
  });
  $('#globalStatus').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-global]');
    if (!b) return;
    const target = b.dataset.global;
    const ok = await confirmDialog({
      title: target === 'NONAKTIF' ? 'Tutup seluruh akses ujian?' : 'Aktifkan ujian?',
      icon: target === 'NONAKTIF' ? 'lock' : 'lock-open',
      message: target === 'NONAKTIF'
        ? 'Siswa tidak dapat memulai sesi baru. Siswa yang sedang mengerjakan tetap dapat menyelesaikan dan mengumpulkan ujiannya.'
        : 'Siswa dapat masuk sesuai jadwal kelas dan izin susulan.',
      tone: target === 'NONAKTIF' ? 'danger' : 'primary',
      confirmText: target === 'NONAKTIF' ? 'Tutup akses' : 'Aktifkan',
    });
    if (!ok) return;
    try {
      const res = await call('adminSaveSettings', { settings: { ...A.settings.settings, statusUjian: target } });
      A.settings.settings = res.settings;
      A.dash = null;
      toast(`Status ujian: ${target}`, 'success');
      renderSchedule();
    } catch (err) { toast(err.message, 'error'); }
  });
}

function renderSchedule() {
  const st = A.settings.settings.statusUjian;
  const active = st === 'AKTIF';
  $('#globalStatus').innerHTML = `
    <div class="kpi ${active ? 'green' : 'red'}" style="padding:0;border:0;box-shadow:none"><div class="ico">${iconSvg(active ? 'lock-open' : 'lock')}</div></div>
    <div class="grow"><b>Status ujian: ${active ? 'AKTIF' : 'NONAKTIF'}</b><span class="hint">${active ? 'Siswa dapat masuk bila jadwal kelasnya dibuka atau memiliki izin susulan.' : 'Seluruh akses siswa baru ditutup.'} Kunci jawaban: ${A.dash.keyFilled}/40.</span></div>
    <button type="button" class="btn ${active ? 'btn-danger' : 'btn-success'}" data-global="${active ? 'NONAKTIF' : 'AKTIF'}">${iconSvg(active ? 'lock' : 'lock-open')} ${active ? 'Tutup semua akses' : 'Aktifkan ujian'}</button>`;
  const progress = Object.fromEntries(A.dash.stats.perClass.map((c) => [c.kelas, c]));
  $('#scheduleTable').innerHTML = `<thead><tr><th>Kelas &amp; hari</th><th>Tanggal</th><th>Jam mulai – batas mulai</th><th>Status</th><th>Keadaan &amp; progres</th><th>Aksi cepat</th></tr></thead>
    <tbody>${A.settings.schedule.map((e) => {
      const p = progress[e.kelas] || { done: 0, total: 0 };
      const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
      const k = esc(e.kelas);
      return `<tr data-kelas="${k}">
        <td><div class="cell-stack"><b>${k}</b><input class="input hari" data-f="hari" value="${esc(e.hari)}" aria-label="Hari ${k}"></div></td>
        <td><input class="input" type="date" data-f="tanggal" value="${esc(e.tanggal)}" aria-label="Tanggal ${k}"></td>
        <td><div class="time-pair">
          <input class="input" type="time" data-f="jamMulai" value="${esc(e.jamMulai)}" aria-label="Jam mulai ${k}"><span>–</span>
          <input class="input" type="time" data-f="jamSelesai" value="${esc(e.jamSelesai)}" aria-label="Batas mulai ${k}"></div></td>
        <td><select class="select" data-f="status" aria-label="Status ${k}">
          ${['TUTUP', 'TERJADWAL', 'BUKA'].map((v) => `<option ${v === e.status ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
        <td><div class="cell-stack">${badge(SCHED_STATE, e.state)}
          <div class="progress-mini"><div class="bar"><i style="width:${pct}%"></i></div><span class="hint">${p.done}/${p.total}</span></div></div></td>
        <td><div class="row-actions nowrap">
          <button type="button" class="btn btn-sm btn-success" data-quick="BUKA">${iconSvg('lock-open')} Buka</button>
          <button type="button" class="btn btn-sm" data-quick="TUTUP">${iconSvg('lock')} Tutup</button>
        </div></td></tr>`;
    }).join('')}</tbody>`;
}

async function saveSchedule(onlyKelas) {
  const rows = $$('#scheduleTable tbody tr')
    .filter((tr) => !onlyKelas || onlyKelas.includes(tr.dataset.kelas))
    .map((tr) => {
      const f = (k) => tr.querySelector(`[data-f="${k}"]`).value.trim();
      return { kelas: tr.dataset.kelas, hari: f('hari'), tanggal: f('tanggal'), jamMulai: f('jamMulai'), jamSelesai: f('jamSelesai'), status: f('status') };
    });
  const btn = $('#saveSchedule');
  setBusy(btn, true, 'Menyimpan…');
  try {
    await call('adminSaveSchedule', { rows });
    toast(onlyKelas ? `Jadwal ${onlyKelas.join(', ')} diperbarui.` : 'Jadwal disimpan.', 'success');
    A.settings = null;
    await ensureSettings(true);
    renderSchedule();
  } catch (e) {
    toast(e.message, 'error', 7000);
  } finally {
    setBusy(btn, false);
  }
}

/* ------------------------------------------------------------------ */
/* Ujian susulan                                                       */
/* ------------------------------------------------------------------ */

function toLocalInput(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

async function loadPermits() {
  A.permits = (await call('adminListPermits')).permits;
}

function bindPermits() {
  $('#permitForm').addEventListener('change', (e) => {
    if (e.target.matches('#pKelas, #pTarget, [name="pJenis"]')) renderPermitStudents();
    if (e.target.matches('#pickAll')) {
      $$('#pStudents input[data-id]:not(:disabled)').forEach((i) => { i.checked = e.target.checked; });
    }
    if (e.target.closest('#pStudents')) updatePicked();
  });
  $('#permitForm').addEventListener('submit', grantPermits);
  $('#permitFilter').addEventListener('change', renderPermits);
  $('#permitTable').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-revoke]');
    if (!b) return;
    const ok = await confirmDialog({ title: 'Cabut izin?', icon: 'circle-x', message: `Izin untuk ${b.dataset.name} akan dicabut dan tidak dapat digunakan.`, tone: 'danger', confirmText: 'Cabut izin' });
    if (!ok) return;
    try {
      await call('adminRevokePermit', { permitId: b.dataset.revoke });
      toast('Izin dicabut.', 'success');
      await loadPermits();
      renderPermits();
    } catch (err) { toast(err.message, 'error'); }
  });
}

function renderPermitForm() {
  const sel = $('#pKelas');
  if (!sel.options.length) {
    const classes = [...new Set(A.dash.rows.filter((r) => !r.orphan).map((r) => r.kelas))];
    sel.innerHTML = classes.map((k) => `<option>${esc(k)}</option>`).join('');
    const now = Date.now();
    $('#pMulai').value = toLocalInput(now);
    $('#pBatas').value = toLocalInput(now + 3 * 24 * 3600 * 1000);
  }
  if (A.prefill) {
    sel.value = A.prefill.kelas;
    $('#pTarget').value = 'students';
    $('input[name="pJenis"][value="SUSULAN"]').checked = true;
  }
  renderPermitStudents();
  if (A.prefill) {
    const box = $(`#pStudents input[data-id="${CSS.escape(A.prefill.studentId)}"]`);
    if (box && !box.disabled) box.checked = true;
    updatePicked();
    A.prefill = null;
  }
}

function renderPermitStudents() {
  const jenis = $('input[name="pJenis"]:checked').value;
  const kelas = $('#pKelas').value;
  const byClass = $('#pTarget').value === 'class';
  $('#pStudentsWrap').hidden = byClass;
  $('#pAlasanHint').textContent = jenis === 'PENGULANGAN' ? '(wajib, tercatat)' : '(opsional)';
  $('#pAlasan').required = jenis === 'PENGULANGAN';
  const list = A.dash.rows.filter((r) => r.kelas === kelas && !r.orphan);
  $('#pStudents').innerHTML = `<label class="pick pick-all"><input type="checkbox" id="pickAll"><span class="grow">Pilih semua yang memenuhi syarat</span></label>` +
    list.map((r) => {
      const done = r.nilai !== null;
      const eligible = jenis === 'SUSULAN' ? !done : done;
      const note = done ? `nilai ${r.nilai}` : (STATUS_LABEL[r.status] || [0, r.status])[1];
      return `<label class="pick ${eligible ? '' : 'is-disabled'}"><input type="checkbox" data-id="${esc(r.id)}" ${eligible ? '' : 'disabled'}>
        <span class="no">${pad2(r.noAbsen)}</span><span class="grow">${esc(r.nama)}</span><span class="hint">${esc(note)}</span></label>`;
    }).join('');
  updatePicked();
}

function updatePicked() {
  $('#pPicked').textContent = `(${$$('#pStudents input[data-id]:checked').length} dipilih)`;
}

async function grantPermits(e) {
  e.preventDefault();
  const jenis = $('input[name="pJenis"]:checked').value;
  const byClass = $('#pTarget').value === 'class';
  const ids = $$('#pStudents input[data-id]:checked').map((i) => i.dataset.id);
  const payload = {
    jenis,
    mulai: $('#pMulai').value,
    batas: $('#pBatas').value,
    durasiMenit: $('#pDurasi').value,
    alasan: $('#pAlasan').value.trim(),
  };
  if (byClass) payload.kelas = $('#pKelas').value;
  else payload.studentIds = ids;
  const msg = $('#permitMsg');
  msg.innerHTML = '';
  if (!byClass && !ids.length) {
    msg.innerHTML = `<div class="alert alert-error">${iconSvg('circle-alert')}<div>Pilih minimal satu siswa.</div></div>`;
    return;
  }
  if (jenis === 'PENGULANGAN' && payload.alasan.length < 5) {
    msg.innerHTML = `<div class="alert alert-error">${iconSvg('circle-alert')}<div>Alasan pengulangan wajib diisi (minimal 5 karakter).</div></div>`;
    return;
  }
  if (jenis === 'PENGULANGAN') {
    const ok = await confirmDialog({
      title: 'Beri izin pengulangan?', icon: 'rotate-ccw', tone: 'danger', confirmText: 'Ya, beri izin',
      html: 'Jika siswa mengerjakan ulang, <b>nilai sebelumnya ditandai DIGANTIKAN</b> dan nilai baru menjadi nilai sah. Izin ini tercatat di log beserta alasannya.',
    });
    if (!ok) return;
  }
  const btn = $('#permitBtn');
  setBusy(btn, true, 'Menyimpan izin…');
  try {
    const r = await call('adminGrantPermits', payload);
    msg.innerHTML = `<div class="alert alert-success">${iconSvg('circle-check')}<div><strong>${r.created} izin baru, ${r.updated} diperbarui.</strong>${r.skipped.length ? `${r.skipped.length} dilewati:<br>${r.skipped.slice(0, 10).map((s) => `• ${esc(s.nama)} — ${esc(s.alasan)}`).join('<br>')}` : ''}</div></div>`;
    await Promise.all([loadPermits(), ensureDash(true)]);
    renderPermitStudents();
    renderPermits();
  } catch (err) {
    msg.innerHTML = `<div class="alert alert-error">${iconSvg('circle-alert')}<div>${esc(err.message)}</div></div>`;
  } finally {
    setBusy(btn, false);
  }
}

function renderPermits() {
  const f = $('#permitFilter').value;
  const list = (A.permits || []).filter((p) => !f || p.state === f);
  $('#permitTable').innerHTML = `<thead><tr><th>Siswa</th><th>Jenis</th><th>Akses</th><th>Durasi</th><th>Status</th><th>Alasan</th><th>Dibuat</th><th></th></tr></thead>
    <tbody>${list.length ? list.map((p) => `<tr>
      <td class="name">${esc(p.nama)}<br><span class="hint">${esc(p.kelas)}</span></td>
      <td><span class="badge ${p.jenis === 'PENGULANGAN' ? 'badge-red' : 'badge-violet'}">${esc(p.jenis)}</span></td>
      <td>${fmtDateTime(p.mulai)}<br><span class="hint">s.d. ${fmtDateTime(p.batas)}</span></td>
      <td>${p.durasi ? `${p.durasi} mnt` : '<span class="muted">bawaan</span>'}</td>
      <td>${badge(PERMIT_STATE, p.state)}</td>
      <td>${p.alasan ? esc(p.alasan) : '<span class="muted">—</span>'}</td>
      <td><span class="hint">${esc(p.dibuatOleh)}<br>${fmtDateTime(p.dibuatPada)}</span></td>
      <td>${p.status === 'AKTIF' && p.state !== 'KEDALUWARSA' ? `<button type="button" class="btn btn-sm btn-ghost" data-revoke="${esc(p.id)}" data-name="${esc(p.nama)}">${iconSvg('x')} Cabut</button>` : ''}</td>
    </tr>`).join('') : '<tr><td colspan="8" class="empty">Belum ada izin.</td></tr>'}</tbody>`;
}

/* ------------------------------------------------------------------ */
/* Kunci jawaban                                                       */
/* ------------------------------------------------------------------ */

async function loadKey() {
  A.keyData = await call('adminGetAnswerKey');
  A.keyDraft = A.keyData.key.slice();
  A.keyDirty = false;
}

function bindKey() {
  $('#keyGrid').addEventListener('change', (e) => {
    const input = e.target.closest('input[type="radio"]');
    if (!input) return;
    A.keyDraft[Number(input.dataset.i)] = input.value;
    A.keyDirty = true;
    updateKeyMeta();
  });
  $('#saveKey').addEventListener('click', () => saveKey(false));
  $('#keyPasteBtn').addEventListener('click', async () => {
    const text = await promptDialog({
      title: 'Isi cepat kunci jawaban', icon: 'clipboard-paste',
      label: 'Tempel huruf kunci berurutan dari nomor 1 (mis. "ABCD…" atau "1A 2B 3C"). Hanya huruf A–D yang dibaca.',
      confirmText: 'Terapkan', minLength: 1,
    });
    if (!text) return;
    const letters = text.toUpperCase().replace(/\d+\s*[.)]?/g, ' ').match(/[ABCD]/g) || [];
    if (!letters.length) return toast('Tidak ada huruf A–D yang terbaca.', 'error');
    letters.slice(0, 40).forEach((c, i) => { A.keyDraft[i] = c; });
    A.keyDirty = true;
    renderKey();
    toast(`${Math.min(40, letters.length)} kunci diterapkan. Periksa lalu tekan Simpan.`, letters.length === 40 ? 'success' : 'warn', 6000);
  });
}

function updateKeyMeta() {
  const filled = A.keyDraft.filter(Boolean).length;
  $('#keyCount').textContent = `${filled}/40`;
  $('#keyCount').className = `badge ${filled === 40 ? 'badge-green' : 'badge-amber'}`;
  $$('.key-row').forEach((row) => row.classList.toggle('is-missing', !A.keyDraft[Number(row.dataset.i)]));
  const missing = A.keyDraft.map((k, i) => (k ? null : i + 1)).filter(Boolean);
  $('#keyAlert').innerHTML = [
    A.keyDirty ? `<div class="alert alert-info" style="margin:0 18px 8px">${iconSvg('info')}<div>Ada perubahan yang <b>belum disimpan</b>.</div></div>` : '',
    missing.length ? `<div class="alert alert-warn" style="margin:0 18px 8px">${iconSvg('triangle-alert')}<div><strong>${missing.length} nomor belum memiliki kunci:</strong>${missing.join(', ')}. Ujian tidak dapat dimulai sebelum kunci lengkap.</div></div>` : '',
  ].join('');
  $('#navKey').hidden = missing.length === 0;
}

function renderKey() {
  const d = A.keyData;
  $('#keyMeta').textContent = `Terakhir diperbarui: ${d.keyUpdatedAt || 'belum pernah'} · Hasil tersimpan: ${d.resultsCount}. Kunci hanya tersimpan di server dan tidak pernah dikirim ke perangkat siswa.`;
  const byNo = new Map(d.questions.map((q) => [q.no, q]));
  const plain = (s) => String(s || '').replace(/\*\*/g, '');
  $('#keyGrid').innerHTML = d.sections.map((sec) => {
    const rows = [];
    for (let n = sec.from; n <= sec.to; n++) {
      const q = byNo.get(n);
      const full = q ? `${plain(q.text)}${q.list ? ` ${q.list.map((x, i) => `${i + 1}. ${x}`).join(' ')}` : ''}${q.after ? ` ${plain(q.after)}` : ''}` : '';
      const tip = q ? `${full}\n\nA. ${q.options.A}\nB. ${q.options.B}\nC. ${q.options.C}\nD. ${q.options.D}` : '';
      rows.push(`<div class="key-row" data-i="${n - 1}">
        <span class="qn">${n}</span>
        <span class="qt" title="${esc(tip)}">${esc(full)}</span>
        <span class="key-opts" role="radiogroup" aria-label="Kunci soal ${n}">${['A', 'B', 'C', 'D'].map((c) => `<label><input type="radio" name="k${n}" value="${c}" data-i="${n - 1}" ${A.keyDraft[n - 1] === c ? 'checked' : ''}><span>${c}</span></label>`).join('')}</span>
      </div>`);
    }
    return `<div class="key-section">${esc(sec.code)}. ${esc(sec.title)} (soal ${sec.from}–${sec.to})</div>${rows.join('')}`;
  }).join('');
  updateKeyMeta();
}

async function saveKey(confirmed) {
  const btn = $('#saveKey');
  setBusy(btn, true, 'Menyimpan…');
  try {
    const r = await call('adminSaveAnswerKey', { key: A.keyDraft, confirm: confirmed });
    A.keyDirty = false;
    const changedText = r.changed.length > 8 ? `${r.changed.length} nomor diperbarui` : `nomor diubah: ${r.changed.join(', ')}`;
    toast(r.changed.length ? `Kunci disimpan (${r.keyFilled}/40) — ${changedText}.` : 'Tidak ada perubahan.', 'success', 6000);
    await loadKey();
    renderKey();
    A.dash = null;
  } catch (e) {
    if (e.code === 'CONFIRM_REQUIRED') {
      setBusy(btn, false);
      const ok = await confirmDialog({
        title: 'Ubah kunci setelah ada hasil?', icon: 'triangle-alert', tone: 'danger', confirmText: 'Tetap simpan',
        html: `${esc(e.message)}<br><br>Nomor yang berubah: <b>${esc((e.extra?.changed || []).join(', '))}</b>`,
      });
      if (ok) await saveKey(true);
      return;
    }
    toast(e.message, 'error', 7000);
  } finally {
    setBusy(btn, false);
  }
}

/* ------------------------------------------------------------------ */
/* Pengaturan                                                          */
/* ------------------------------------------------------------------ */

function bindSettings() {
  $('#sPolicy').addEventListener('change', () => { $('#policyWarn').hidden = $('#sPolicy').value !== 'TANDAI_DAN_KUMPULKAN'; });
  $('#settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const settings = {
      statusUjian: $('#sStatus').value,
      durasiMenit: Number($('#sDurasi').value),
      masaTenggangMenit: Number($('#sGrace').value),
      batasPeringatan: Number($('#sMax').value),
      deteksiTab: $('#sTab').checked,
      deteksiFullscreen: $('#sFs').checked,
      suaraPeringatan: $('#sSound').checked,
      tampilkanNilai: $('#sShow').checked,
      kebijakanBatas: $('#sPolicy').value,
    };
    const btn = $('#saveSettings');
    setBusy(btn, true, 'Menyimpan…');
    try {
      const r = await call('adminSaveSettings', { settings });
      A.settings.settings = r.settings;
      A.dash = null;
      renderSettings();
      $('#settingsMsg').innerHTML = `<div class="alert alert-success">${iconSvg('circle-check')}<div>Pengaturan disimpan. Berlaku untuk sesi ujian yang dimulai setelah ini.</div></div>`;
    } catch (err) {
      $('#settingsMsg').innerHTML = `<div class="alert alert-error">${iconSvg('circle-alert')}<div>${esc(err.message)}</div></div>`;
    } finally {
      setBusy(btn, false);
    }
  });
  $('#pwForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('#pwMsg');
    const oldPassword = $('#pwOld').value;
    const newPassword = $('#pwNew').value;
    if (newPassword !== $('#pwNew2').value) {
      msg.innerHTML = `<div class="alert alert-error">${iconSvg('circle-alert')}<div>Konfirmasi password baru tidak sama.</div></div>`;
      return;
    }
    const btn = $('#pwBtn');
    setBusy(btn, true, 'Menyimpan…');
    try {
      await call('adminChangePassword', { oldPassword, newPassword });
      $('#pwForm').reset();
      hidePasswords($('#pwForm'));
      msg.innerHTML = `<div class="alert alert-success">${iconSvg('circle-check')}<div>Password berhasil diganti.</div></div>`;
    } catch (err) {
      msg.innerHTML = `<div class="alert alert-error">${iconSvg('circle-alert')}<div>${esc(err.message)}</div></div>`;
    } finally {
      setBusy(btn, false);
    }
  });
  $('#clearCache').addEventListener('click', async () => {
    try {
      const r = await call('adminRefreshCache');
      A.dash = null;
      toast(`Cache dibersihkan. ${r.students} siswa terbaca dari DATA_SISWA.`, 'success');
    } catch (err) { toast(err.message, 'error'); }
  });
}

function renderSettings() {
  const s = A.settings.settings;
  $('#sStatus').value = s.statusUjian;
  $('#sDurasi').value = s.durasiMenit;
  $('#sGrace').value = s.masaTenggangMenit;
  $('#sMax').value = s.batasPeringatan;
  $('#sTab').checked = s.deteksiTab;
  $('#sFs').checked = s.deteksiFullscreen;
  $('#sSound').checked = s.suaraPeringatan;
  $('#sShow').checked = s.tampilkanNilai;
  $('#sPolicy').value = s.kebijakanBatas;
  $('#policyWarn').hidden = s.kebijakanBatas !== 'TANDAI_DAN_KUMPULKAN';
  const url = CONFIG.API_URL;
  const masked = url.length > 60 ? `${url.slice(0, 48)}…${url.slice(-12)}` : url;
  $('#sysInfo').innerHTML = [
    ['Versi aplikasi', CONFIG.APP_VERSION],
    ['Zona waktu server', A.settings.timezone],
    ['Tanggal server', fmtIsoDate(A.settings.today)],
    ['URL Web App', masked],
    ['Login sebagai', `${A.user} (s.d. ${fmtTime(A.exp)})`],
  ].map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
}

/* ------------------------------------------------------------------ */
/* Log                                                                 */
/* ------------------------------------------------------------------ */

async function loadLog() {
  const { rows } = await call('adminAuditLog', { limit: 300 });
  $('#logTable').innerHTML = `<thead><tr><th>Waktu</th><th>Pengguna</th><th>Aksi</th><th>Detail</th></tr></thead>
    <tbody>${rows.length ? rows.map((r) => `<tr><td style="white-space:nowrap">${fmtDateTime(r.waktu)}</td><td>${esc(r.pengguna)}</td><td><span class="badge">${esc(r.aksi)}</span></td><td>${esc(r.detail)}</td></tr>`).join('') : '<tr><td colspan="4" class="empty">Belum ada aktivitas.</td></tr>'}</tbody>`;
}

boot();
