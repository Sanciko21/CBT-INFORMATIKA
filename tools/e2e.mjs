/**
 * e2e.mjs — Uji ujung-ke-ujung di browser sungguhan (Chrome/Edge) terhadap dev-server lokal.
 *
 *   node tools/dev-server.mjs --reset --admin-password GuruLokal123      (terminal 1)
 *   cd tools && npm install && node e2e.mjs                               (terminal 2)
 *
 * Variabel: BASE_URL (bawaan http://localhost:5173), ADMIN_PASSWORD, CHROME_PATH, SHOTS_DIR, HEADFUL=1.
 * Kunci jawaban yang diisi di sini adalah KUNCI UJI FIKTIF, hanya untuk data lokal.
 */
import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const BASE = process.env.BASE_URL || 'http://localhost:5173';
const PW = process.env.ADMIN_PASSWORD || 'GuruLokal123';
const SHOTS = process.env.SHOTS_DIR || join(process.cwd(), 'e2e-shots');
const CHROME = process.env.CHROME_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(existsSync);
const TEST_KEY = 'ABCD'.repeat(10);
mkdirSync(SHOTS, { recursive: true });

const results = [];
const step = async (name, fn) => {
  const t = Date.now();
  try {
    await fn();
    results.push(['✔', name, Date.now() - t]);
    console.log(`✔ ${name}`);
  } catch (e) {
    results.push(['✖', name, Date.now() - t]);
    console.log(`✖ ${name}\n   ${e.stack || e}`);
    throw e;
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: !process.env.HEADFUL,
  args: ['--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required'],
  defaultViewport: { width: 1366, height: 768 },
});
const problems = [];
function watch(page, label) {
  page.on('pageerror', (e) => problems.push(`[${label}] pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|Failed to load resource.*fonts/i.test(m.text())) problems.push(`[${label}] console: ${m.text()}`);
  });
  return page;
}
const shot = (page, name) => page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: false });
const text = (page, sel) => page.$eval(sel, (e) => e.textContent.trim());
// offsetParent selalu null untuk elemen position:fixed, jadi pakai getClientRects.
const visible = (page, sel) => page.$eval(sel, (e) => !e.hidden && e.getClientRects().length > 0
  && getComputedStyle(e).visibility !== 'hidden').catch(() => false);
const waitVisible = (page, sel, timeout = 15000) => page.waitForFunction((s) => {
  const e = document.querySelector(s);
  return !!e && !e.hidden && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
}, { timeout }, sel);

try {
  /* ---------------- ADMIN ---------------- */
  const adminCtx = await browser.createBrowserContext();
  const admin = watch(await adminCtx.newPage(), 'admin');

  await step('Admin: login dengan password salah ditolak', async () => {
    await admin.goto(`${BASE}/admin.html`, { waitUntil: 'networkidle0' });
    await waitVisible(admin, '#loginView');
    await admin.type('#loginUser', 'guru');
    await admin.type('#loginPass', 'salah123');
    await admin.click('#loginBtn');
    await waitVisible(admin, '#loginError');
    assert.match(await text(admin, '#loginError'), /salah/i);
  });

  await step('Admin: login berhasil & dashboard tampil', async () => {
    await admin.$eval('#loginPass', (e) => { e.value = ''; });
    await admin.type('#loginPass', PW);
    await admin.click('#loginBtn');
    await waitVisible(admin, '#appView');
    await admin.waitForFunction(() => document.querySelectorAll('#kpis .kpi').length === 8);
    const kpi = await text(admin, '#kpis .kpi b');
    assert.equal(kpi, '383');
    await sleep(600);
    await shot(admin, '01-admin-dashboard');
  });

  await step('Admin: isi kunci jawaban (uji) & simpan', async () => {
    await admin.goto(`${BASE}/admin.html#kunci`);
    await admin.waitForFunction(() => document.querySelectorAll('.key-row').length === 40);
    await admin.click('#keyPasteBtn');
    await admin.waitForSelector('#pdIn');
    await admin.type('#pdIn', TEST_KEY);
    await admin.click('.modal button[type="submit"]');
    await admin.waitForFunction(() => document.querySelector('#keyCount').textContent === '40/40');
    await admin.click('#saveKey');
    await admin.waitForFunction(() => /Kunci disimpan/.test(document.querySelector('.toast-stack')?.textContent || ''), { timeout: 10000 });
    await shot(admin, '02-admin-kunci');
  });

  await step('Admin: buka jadwal VIII.11 sekarang', async () => {
    await admin.goto(`${BASE}/admin.html#jadwal`);
    await admin.waitForSelector('#scheduleTable tr[data-kelas="VIII.11"]');
    await admin.click('#scheduleTable tr[data-kelas="VIII.11"] [data-quick="BUKA"]');
    await admin.waitForFunction(() => document.querySelector('#scheduleTable tr[data-kelas="VIII.11"] .state-badge')?.textContent.includes('Dibuka'), { timeout: 10000 });
    await shot(admin, '03-admin-jadwal');
  });

  /* ---------------- SISWA ---------------- */
  const s1Ctx = await browser.createBrowserContext();
  const s1 = watch(await s1Ctx.newPage(), 'siswa1');

  await step('Siswa: kelas tertutup menolak akses (VIII.1)', async () => {
    await s1.goto(`${BASE}/`, { waitUntil: 'networkidle0' });
    await s1.waitForFunction(() => document.querySelectorAll('#kelas option').length === 12);
    await s1.select('#kelas', 'VIII.1');
    await s1.waitForFunction(() => document.querySelectorAll('#siswa option').length > 1);
    await s1.select('#siswa', 'VIII1-001');
    await s1.click('#agree');
    await s1.click('#startBtn');
    await waitVisible(s1, '#formError');
    assert.match(await text(s1, '#formError'), /belum dapat diakses|belum dibuka/i);
    assert.equal(await s1.evaluate(() => !!document.fullscreenElement), false, 'halaman identitas tidak boleh fullscreen');
  });

  await step('Siswa: pilih VIII.11 → konfirmasi identitas', async () => {
    await s1.select('#kelas', 'VIII.11');
    await s1.waitForFunction(() => document.querySelectorAll('#siswa option').length === 35);
    const names = await s1.$$eval('#siswa option', (o) => o.slice(1, 4).map((x) => x.textContent));
    assert.deepEqual(names.map((n) => n.slice(0, 2)), ['01', '02', '03']);
    await s1.select('#siswa', 'VIII11-001');
    await waitVisible(s1, '#confirmCard');
    assert.equal(await text(s1, '#cNama'), 'AHMAD KHAIRIL FATHIN');
    assert.equal(await text(s1, '#cAbsen'), '1');
    await shot(s1, '04-siswa-landing');
    await s1.click('#agree');
    await s1.click('#startBtn');
    await s1.waitForNavigation({ waitUntil: 'networkidle0' });
    await waitVisible(s1, '#gate');
    assert.equal(await text(s1, '#gateName'), 'AHMAD KHAIRIL FATHIN');
    await shot(s1, '05-siswa-gate');
  });

  let timerBefore;
  await step('Siswa: MULAI SEKARANG → fullscreen → sesi dibuat → 10 soal per halaman', async () => {
    await s1.click('#gateAgree');
    await s1.click('#gateStart');
    await waitVisible(s1, '#exam', 20000);
    assert.equal(await s1.evaluate(() => !!document.fullscreenElement), true, 'harus fullscreen');
    const visibleCards = await s1.$$eval('.qpage:not([hidden]) .q-card', (c) => c.map((x) => Number(x.dataset.no)));
    assert.deepEqual(visibleCards, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.equal(await s1.$$eval('.q-card', (c) => c.length), 40);
    assert.match(await text(s1, '#timerText'), /^(80:00|79:5\d)$/);
    const html = await s1.content();
    assert.ok(!html.includes(TEST_KEY), 'kunci tidak boleh ada di halaman siswa');
    timerBefore = await text(s1, '#timerText');
    await shot(s1, '06-siswa-ujian');
  });

  await step('Siswa: menjawab, ragu-ragu, navigasi subbab', async () => {
    for (let n = 1; n <= 10; n++) await s1.click(`#q-${n} .opt[data-key="${TEST_KEY[n - 1]}"]`);
    await s1.click('#q-3 .opt[data-key="D"]'); // ubah jawaban
    await s1.click('#q-5 [data-act="flag"]');
    assert.equal(await text(s1, '#cntAnswered'), '10');
    assert.equal(await text(s1, '#cntFlag'), '1');
    assert.equal(await s1.$eval('.stab[data-page="1"]', (e) => e.getAttribute('aria-current')), 'page');
    await s1.click('#nextBtn');
    await sleep(300);
    assert.deepEqual(await s1.$$eval('.qpage:not([hidden]) .q-card', (c) => [Number(c[0].dataset.no), c.length]), [11, 10]);
    assert.equal(await s1.$eval('.stab[data-page="1"]', (e) => e.dataset.state), 'done');
    for (let n = 11; n <= 15; n++) await s1.click(`#q-${n} .opt[data-key="${TEST_KEY[n - 1]}"]`);
    await s1.click('.stab[data-page="3"]');
    await sleep(200);
    assert.equal(await s1.$eval('.stab[data-page="2"]', (e) => e.dataset.state), 'partial');
    await s1.click('.stab[data-page="1"]');
    await sleep(200);
    assert.equal(await s1.$eval('#q-3 input[value="D"]', (e) => e.checked), true, 'jawaban yang diubah tetap tersimpan');
    const stored = await s1.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('cbt:exam:')).length);
    assert.equal(stored, 1);
    await shot(s1, '07-siswa-navigasi');
  });

  await step('Anti-cheat: keluar fullscreen = 1 peringatan, overlay tampil', async () => {
    await s1.evaluate(() => document.exitFullscreen());
    await waitVisible(s1, '#warnOverlay');
    assert.equal(await text(s1, '#warnCount'), '1');
    assert.equal(await s1.$eval('#warnCard', (e) => e.dataset.level), '1');
    assert.equal(await visible(s1, '#warnFs'), true);
    await shot(s1, '08-peringatan');
    await s1.click('#warnFs');
    await s1.waitForFunction(() => !!document.fullscreenElement);
    assert.equal(await visible(s1, '#warnOverlay'), false);
  });

  await step('Anti-cheat: keluar fullscreen + pindah tab bersamaan dihitung SATU', async () => {
    await sleep(1700);
    await s1.evaluate(async () => {
      await document.exitFullscreen();
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((r) => setTimeout(r, 50));
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitVisible(s1, '#warnOverlay');
    assert.equal(await text(s1, '#warnCount'), '2');
    await s1.click('#warnFs');
    await s1.waitForFunction(() => !!document.fullscreenElement);
  });

  await step('Anti-cheat: peringatan ke-10 menandai pemeriksaan TANPA auto-submit; insiden berikutnya tetap tercatat', async () => {
    for (let i = 3; i <= 10; i++) {
      await sleep(1700);
      await s1.evaluate(() => document.exitFullscreen());
      await waitVisible(s1, '#warnOverlay');
      assert.equal(await text(s1, '#warnCount'), String(i));
      if (i === 5) assert.equal(await s1.$eval('#warnCard', (e) => e.dataset.level), '2');
      if (i === 8) assert.equal(await s1.$eval('#warnCard', (e) => e.dataset.level), '3');
      if (i < 10) {
        await s1.click('#warnFs');
        await s1.waitForFunction(() => !!document.fullscreenElement);
      }
    }
    assert.equal(await s1.$eval('#warnCard', (e) => e.dataset.level), '4');
    assert.match(await text(s1, '#warnNote'), /ditandai untuk diperiksa guru/);
    await shot(s1, '09-peringatan-10');
    await s1.click('#warnFs');
    await s1.waitForFunction(() => !!document.fullscreenElement);
    await sleep(1700);
    await s1.evaluate(() => document.exitFullscreen());
    await sleep(700);
    assert.equal(await visible(s1, '#warnOverlay'), false, 'overlay tidak muncul lagi setelah batas');
    assert.equal(await visible(s1, '#fsBanner'), true, 'banner kembali-fullscreen tampil');
    assert.equal(await text(s1, '#sideWarnCount'), '11');
    assert.equal(await visible(s1, '#exam'), true, 'ujian tetap berjalan');
    assert.equal(await visible(s1, '#submitOverlay'), false);
    await s1.click('#fsBannerBtn');
    await s1.waitForFunction(() => !!document.fullscreenElement);
  });

  await step('Muat ulang halaman: jawaban & waktu dipulihkan, tidak direset', async () => {
    await sleep(2500);
    s1.on('dialog', (d) => d.accept());
    await s1.reload({ waitUntil: 'networkidle0' });
    await waitVisible(s1, '#gate');
    assert.equal(await text(s1, '#gateStartLabel'), 'LANJUTKAN UJIAN');
    await s1.click('#gateAgree');
    await s1.click('#gateStart');
    await waitVisible(s1, '#exam', 20000);
    assert.equal(await text(s1, '#cntAnswered'), '15');
    assert.equal(await s1.$eval('#q-3 input[value="D"]', (e) => e.checked), true);
    const after = await text(s1, '#timerText');
    const toSec = (t) => Number(t.split(':')[0]) * 60 + Number(t.split(':')[1]);
    assert.ok(toSec(after) < toSec(timerBefore), `timer tidak boleh direset (${timerBefore} → ${after})`);
    // Muat ulang dicatat sebagai 1 kejadian; setelah batas, dicatat tanpa overlay.
    assert.equal(await text(s1, '#sideWarnCount'), '12');
    assert.equal(await visible(s1, '#warnOverlay'), false);
  });

  const s2Ctx = await browser.createBrowserContext();
  const s2 = watch(await s2Ctx.newPage(), 'siswa2');
  await step('Perangkat lain dengan nama yang sama ditolak', async () => {
    await s2.goto(`${BASE}/`, { waitUntil: 'networkidle0' });
    await s2.waitForFunction(() => document.querySelectorAll('#kelas option').length === 12);
    await s2.select('#kelas', 'VIII.11');
    await s2.waitForFunction(() => document.querySelectorAll('#siswa option').length === 35);
    await s2.select('#siswa', 'VIII11-001');
    await s2.click('#agree');
    await s2.click('#startBtn');
    await waitVisible(s2, '#formError');
    assert.match(await text(s2, '#formError'), /perangkat lain/i);
  });

  await step('Admin: pemantauan menampilkan peserta aktif', async () => {
    await admin.goto(`${BASE}/admin.html#pantau`);
    await admin.waitForFunction(() => document.querySelectorAll('#activeTable tbody tr').length >= 1 && document.querySelector('#activeTable').textContent.includes('AHMAD'));
    await shot(admin, '10-admin-pantau');
  });

  await step('Siswa: ringkasan → kumpulkan → halaman hasil (fullscreen dilepas)', async () => {
    await s1.waitForFunction(() => !!document.fullscreenElement || true);
    await s1.click('#submitBtn');
    await s1.waitForSelector('.modal .summary-grid');
    const sum = await s1.$$eval('.modal .summary-grid b', (b) => b.map((x) => x.textContent));
    assert.deepEqual(sum, ['40', '15', '25']);
    await shot(s1, '11-ringkasan');
    await Promise.all([s1.waitForNavigation({ waitUntil: 'networkidle0' }), s1.click('.modal [data-act="yes"]')]);
    assert.ok(s1.url().endsWith('/result.html'));
    await waitVisible(s1, '#resultCard');
    await sleep(1600);
    // 14 benar dari 15 terjawab (soal 3 diubah ke D, kunci C) → round(14/40*100) = 35
    assert.equal(await text(s1, '#scoreValue'), '35');
    assert.equal(await text(s1, '#sBenar'), '14');
    assert.equal(await text(s1, '#sSalah'), '1');
    assert.equal(await text(s1, '#sKosong'), '25');
    assert.match(await text(s1, '#rStatus'), /PERLU PEMERIKSAAN/);
    assert.equal(await s1.evaluate(() => !!document.fullscreenElement), false);
    const left = await s1.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('cbt:exam:') || k.startsWith('cbt:dev:')));
    assert.deepEqual(left, [], 'jawaban sementara harus dihapus setelah tersimpan');
    assert.equal(await s1.$('.result-card a[href*="exam"]'), null, 'tidak ada tombol ulang');
    await shot(s1, '12-hasil');
  });

  await step('Siswa yang sudah selesai tidak dapat mengulang', async () => {
    await s1.goto(`${BASE}/`, { waitUntil: 'networkidle0' });
    await s1.waitForFunction(() => document.querySelectorAll('#kelas option').length === 12);
    await s1.select('#kelas', 'VIII.11');
    await s1.waitForFunction(() => document.querySelectorAll('#siswa option').length === 35);
    await s1.select('#siswa', 'VIII11-001');
    await s1.click('#agree');
    await s1.click('#startBtn');
    await waitVisible(s1, '#formError');
    assert.match(await text(s1, '#formError'), /sudah menyelesaikan/i);
  });

  await step('Waktu habis → jawaban dikumpulkan otomatis', async () => {
    await s2.select('#siswa', 'VIII11-002');
    await s2.click('#agree');
    await Promise.all([s2.waitForNavigation({ waitUntil: 'networkidle0' }), s2.click('#startBtn')]);
    await s2.click('#gateAgree');
    await s2.click('#gateStart');
    await waitVisible(s2, '#exam', 20000);
    await s2.click('#q-1 .opt[data-key="A"]');
    await s2.click('#q-2 .opt[data-key="B"]');
    await s2.evaluate((base) => fetch(`${base}/__dev/clock`, { method: 'POST', body: JSON.stringify({ offsetMs: 81 * 60000 }) }), BASE);
    await s2.evaluate(() => window.dispatchEvent(new Event('online')));
    await s2.waitForNavigation({ waitUntil: 'networkidle0', timeout: 20000 });
    assert.ok(s2.url().endsWith('/result.html'));
    await sleep(1600);
    assert.equal(await text(s2, '#scoreValue'), '5');
    assert.match(await text(s2, '#rStatus'), /WAKTU HABIS/);
    await s2.evaluate((base) => fetch(`${base}/__dev/clock`, { method: 'POST', body: JSON.stringify({ offsetMs: 0 }) }), BASE);
  });

  await step('Admin: hasil tercatat, filter & ekspor Excel', async () => {
    await admin.goto(`${BASE}/admin.html#hasil`);
    // Tangkap blob unduhan di halaman untuk diperiksa isinya.
    await admin.evaluate(() => {
      const orig = URL.createObjectURL.bind(URL);
      window.__downloads = [];
      URL.createObjectURL = (blob) => { window.__downloads.push(blob); return orig(blob); };
      HTMLAnchorElement.prototype.click = function () { window.__lastName = this.download; };
    });
    await admin.click('#refreshBtn');
    await admin.waitForFunction(() => document.querySelectorAll('#resultsTable tbody tr').length > 10);
    await admin.select('#fKelas', 'VIII.11');
    await admin.select('#fStatus', 'SELESAI_ALL');
    await admin.waitForFunction(() => document.querySelectorAll('#resultsTable tbody tr').length === 2);
    const rows = await admin.$$eval('#resultsTable tbody tr', (r) => r.map((x) => x.textContent));
    assert.ok(rows[0].includes('AHMAD KHAIRIL FATHIN') && rows[0].includes('35'));
    assert.ok(rows[0].includes('Perlu pemeriksaan'));
    await shot(admin, '13-admin-hasil');
    await admin.click('#exportXlsx');
    await admin.waitForFunction(() => window.__downloads.length === 1);
    const xlsx = await admin.evaluate(async () => {
      const b = window.__downloads[0];
      const bytes = new Uint8Array(await b.arrayBuffer());
      return { name: window.__lastName, type: b.type, head: String.fromCharCode(bytes[0], bytes[1]), text: new TextDecoder().decode(bytes) };
    });
    assert.match(xlsx.name, /^hasil-ujian-informatika-bab4-VIII11-.*\.xlsx$/);
    assert.equal(xlsx.head, 'PK');
    assert.ok(xlsx.text.includes('xl/worksheets/sheet1.xml') && xlsx.text.includes('AHMAD KHAIRIL FATHIN'));
    await admin.click('#exportCsv');
    await admin.waitForFunction(() => window.__downloads.length === 2);
    const csv = await admin.evaluate(async () => {
      const bytes = new Uint8Array(await window.__downloads[1].arrayBuffer());
      return { bom: [bytes[0], bytes[1], bytes[2]], text: new TextDecoder().decode(bytes) };
    });
    assert.deepEqual(csv.bom, [0xef, 0xbb, 0xbf], 'CSV diawali BOM UTF-8 agar Excel membaca huruf dengan benar');
    assert.ok(csv.text.startsWith('No.,Nomor Absen,Nama,Kelas'));
    assert.equal(csv.text.trim().split('\r\n').length, 3);
  });

  await step('Admin: izin susulan untuk siswa kelas tertutup → siswa dapat masuk sebagai SUSULAN', async () => {
    await admin.goto(`${BASE}/admin.html#susulan`);
    await admin.waitForSelector('#pKelas option');
    await admin.select('#pKelas', 'VIII.1');
    await admin.waitForSelector('#pStudents input[data-id="VIII1-001"]');
    await admin.click('#pStudents input[data-id="VIII1-001"]');
    await admin.click('#permitBtn');
    await admin.waitForFunction(() => /1 izin baru/.test(document.querySelector('#permitMsg').textContent), { timeout: 10000 });
    await shot(admin, '14-admin-susulan');
    await s2.goto(`${BASE}/`, { waitUntil: 'networkidle0' });
    await s2.waitForFunction(() => document.querySelectorAll('#kelas option').length === 12);
    await s2.select('#kelas', 'VIII.1');
    await s2.waitForFunction(() => document.querySelectorAll('#siswa option').length > 1);
    await s2.select('#siswa', 'VIII1-001');
    await s2.click('#agree');
    await Promise.all([s2.waitForNavigation({ waitUntil: 'networkidle0' }), s2.click('#startBtn')]);
    assert.equal(await text(s2, '#gateJenis'), 'UJIAN SUSULAN');
  });

  await step('Tampilan ponsel (390×844) tidak terpotong', async () => {
    const m = watch(await s2Ctx.newPage(), 'mobile');
    await m.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await m.goto(`${BASE}/`, { waitUntil: 'networkidle0' });
    const overflow = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 1, `scroll horizontal ${overflow}px`);
    await shot(m, '15-mobile-landing');
    await m.goto(`${BASE}/result.html`, { waitUntil: 'networkidle0' });
    await shot(m, '16-mobile-hasil');
  });

  await step('Tidak ada galat JavaScript / CSP di konsol', async () => {
    assert.deepEqual(problems, []);
  });
} catch {
  process.exitCode = 1;
} finally {
  await browser.close();
  const pass = results.filter((r) => r[0] === '✔').length;
  console.log(`\n${pass}/${results.length} langkah lulus. Tangkapan layar: ${SHOTS}`);
  if (problems.length) console.log('Catatan konsol:\n' + problems.join('\n'));
}
