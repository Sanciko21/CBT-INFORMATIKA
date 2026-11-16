/**
 * dev-server.mjs — Server pengembangan lokal (tanpa dependensi).
 *
 * Menyajikan frontend dan menjalankan kode apps-script/*.gs yang SAMA melalui emulator,
 * sehingga seluruh alur dapat dicoba di komputer sendiri sebelum deploy.
 * BUKAN untuk ujian sungguhan — data tersimpan di .dev-data/db.json.
 *
 *   node tools/dev-server.mjs [--port 5173] [--students ../DATA_SISWA_import.csv]
 *                             [--admin-password RahasiaLokal1] [--reset] [--latency 0]
 */
import http from 'node:http';
import { readFileSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { join, dirname, extname, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { createGasEnv, loadStudentsCsv } from './gas-emulator.mjs';

const ROOT = resolve(join(dirname(fileURLToPath(import.meta.url)), '..'));
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const PORT = Number(opt('port', process.env.PORT || 5173));
const LATENCY = Number(opt('latency', 0));
const DATA_DIR = join(ROOT, '.dev-data');
const DB = join(DATA_DIR, 'db.json');

if (args.includes('--reset') && existsSync(DB)) rmSync(DB);
mkdirSync(DATA_DIR, { recursive: true });
const fresh = !existsSync(DB);
const env = createGasEnv({ dataFile: DB, quiet: !args.includes('--verbose') });

if (fresh) {
  env.run('initializeSpreadsheet_()');
  const csvPath = resolve(opt('students', join(ROOT, '..', 'DATA_SISWA_import.csv')));
  if (existsSync(csvPath)) {
    const n = loadStudentsCsv(env, readFileSync(csvPath, 'utf8'));
    console.log(`DATA_SISWA dimuat dari ${csvPath} (${n} siswa).`);
  } else {
    const rows = [];
    for (let k = 1; k <= 11; k++) for (let n = 1; n <= 35; n++) rows.push(`VIII${k}-${String(n).padStart(3, '0')},${n},VIII.${k},SISWA CONTOH ${k}-${n}`);
    loadStudentsCsv(env, `ID_SISWA,NO_ABSEN,KELAS,NAMA\n${rows.join('\n')}`);
    console.log('File CSV siswa tidak ditemukan — memakai 385 siswa contoh.');
  }
  if (args.includes('--load-test-data')) {
    env.run('createLoadTestData_(LOAD_TEST_COUNT)');
    console.log('Data uji beban dibuat: kelas UJI (38 peserta, jadwal BUKA).');
  }
}

// Akun admin lokal (terpisah dari akun di Google Spreadsheet).
// --admin-password selalu diterapkan, juga pada database lama, sehingga password lokal
// yang terlupa dapat diganti tanpa menghapus data (--reset).
const pwArg = opt('admin-password', '');
if (fresh || pwArg) {
  const pw = pwArg || `Lokal${crypto.randomInt(100000, 999999)}`;
  env.run(`setAdminPassword_('guru', ${JSON.stringify(pw)})`);
  env.save();
  console.log(`Akun admin lokal → pengguna: guru · password: ${pw}`);
} else {
  console.log('Akun admin lokal → pengguna: guru · password: (seperti sebelumnya)');
  console.log('  Lupa? Jalankan ulang dengan: node tools/dev-server.mjs --admin-password PasswordBaru1');
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.md': 'text/markdown; charset=utf-8',
};
const BLOCKED = ['apps-script', 'tools', 'tests', '.dev-data', '.git', 'node_modules'];

// Header keamanan yang sama dengan vercel.json (connect-src ditambah 'self' untuk API lokal).
const vercel = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
const securityHeaders = Object.fromEntries((vercel.headers.find((h) => h.source === '/(.*)')?.headers || []).map((h) => [h.key, h.value]));

const readBody = (req) => new Promise((ok, fail) => {
  let s = '';
  req.on('data', (c) => { s += c; if (s.length > 2e6) req.destroy(); });
  req.on('end', () => ok(s));
  req.on('error', fail);
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  Object.entries(securityHeaders).forEach(([k, v]) => res.setHeader(k, v));
  try {
    if (url.pathname === '/__api') {
      if (LATENCY) await wait(LATENCY);
      const out = req.method === 'POST'
        ? env.ctx.doPost({ postData: { contents: await readBody(req), type: req.headers['content-type'] } })
        : env.ctx.doGet({});
      env.save();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(out.getContent());
      return;
    }
    if (url.pathname === '/__dev/clock' && req.method === 'POST') {
      const { offsetMs = 0 } = JSON.parse((await readBody(req)) || '{}');
      env.setClockOffset(Number(offsetMs) || 0);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, offsetMs }));
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = normalize(join(ROOT, rel));
    const top = rel.split('/').filter(Boolean)[0] || '';
    if (!file.startsWith(ROOT + sep) || BLOCKED.includes(top) || !existsSync(file) || statSync(file).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 — tidak ditemukan');
      return;
    }
    let body = readFileSync(file);
    if (rel === '/js/config.js') {
      body = Buffer.from(body.toString('utf8').replace(/API_URL:\s*'[^']*'/, "API_URL: '/__api'"));
    }
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(body);
  } catch (e) {
    console.error(e);
    res.writeHead(500);
    res.end('500');
  }
});

server.listen(PORT, () => {
  console.log(`\nCBT Informatika (lokal) → http://localhost:${PORT}`);
  console.log(`Dashboard guru          → http://localhost:${PORT}/admin.html`);
  console.log('Data lokal tersimpan di .dev-data/db.json (hapus dengan --reset).\n');
});
