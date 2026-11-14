/**
 * load-test.mjs — Simulasi beban: N peserta menjalankan alur lengkap secara bersamaan
 * (checkAccess → startExam → syncSession → submitExam) terhadap Web App.
 *
 * WAJIB dijalankan pada SALINAN spreadsheet uji yang sudah berisi data uji kelas "UJI"
 * (menu: CBT Informatika › Uji Beban › Buat data uji). Skrip menolak kelas lain.
 *
 *   node tools/load-test.mjs --url "https://script.google.com/macros/s/XXX/exec" --users 50
 *   node tools/load-test.mjs --url http://localhost:5173/__api --users 35 --think 2000
 *
 * Opsi: --kelas UJI  --users 50  --think 3000 (jeda acak maks. antaraksi, ms)  --stagger 0
 */
const args = process.argv.slice(2);
const opt = (n, d) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : d;
};
const URL_ = opt('url');
const KELAS = opt('kelas', 'UJI');
const USERS = Number(opt('users', 50));
const THINK = Number(opt('think', 3000));
const STAGGER = Number(opt('stagger', 0));
const TIMEOUT = 60000;
const MAX_RETRIES = 6;

if (!URL_) {
  console.error('Gunakan: node tools/load-test.mjs --url <URL Web App /exec> [--users 50]');
  process.exit(1);
}
if (KELAS !== 'UJI') {
  console.error('Demi keamanan data, uji beban hanya boleh memakai kelas "UJI" pada salinan spreadsheet uji.');
  process.exit(1);
}

const stats = {};
const record = (action, ms, ok, code, retries) => {
  const s = stats[action] || (stats[action] = { lat: [], ok: 0, fail: 0, codes: {}, retries: 0 });
  s.lat.push(ms);
  if (ok) s.ok++; else s.fail++;
  if (code) s.codes[code] = (s.codes[code] || 0) + 1;
  s.retries += retries;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const backoff = (a) => Math.round(Math.min(15000, 900 * 2 ** a) * (0.7 + Math.random() * 0.6));
const token = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');

async function call(action, payload) {
  const t0 = performance.now();
  let retries = 0;
  for (let attempt = 0; ; attempt++) {
    let body = null;
    let retryable = false;
    let code = null;
    try {
      const res = await fetch(URL_, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, payload }),
        redirect: 'follow',
        signal: AbortSignal.timeout(TIMEOUT),
      });
      if (!res.ok) { retryable = res.status >= 500 || res.status === 429; code = `HTTP_${res.status}`; }
      else {
        try { body = await res.json(); } catch { retryable = true; code = 'BAD_RESPONSE'; }
      }
    } catch (e) {
      retryable = true;
      code = e.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK';
    }
    if (body && body.ok) {
      record(action, performance.now() - t0, true, null, retries);
      return body.data;
    }
    if (body && !body.ok) { retryable = !!body.retryable; code = body.code; }
    if (!retryable || attempt >= MAX_RETRIES) {
      record(action, performance.now() - t0, false, code, retries);
      throw new Error(`${action}: ${code}${body?.message ? ` — ${body.message}` : ''}`);
    }
    retries++;
    await sleep(backoff(attempt));
  }
}

const pct = (arr, p) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};

async function student(s, i) {
  if (STAGGER) await sleep(i * STAGGER);
  const dev = token();
  await call('checkAccess', { studentId: s.id });
  const ex = await call('startExam', { studentId: s.id, deviceToken: dev });
  if (ex.exam.questions.length !== 40) throw new Error('jumlah soal bukan 40');
  await sleep(Math.random() * THINK);
  await call('syncSession', { sessionId: ex.session.id, deviceToken: dev, violations: Math.floor(Math.random() * 3), answered: 20 });
  await sleep(Math.random() * THINK);
  const answers = Array.from({ length: 40 }, () => 'ABCD'[Math.floor(Math.random() * 4)]);
  const r = await call('submitExam', { sessionId: ex.session.id, deviceToken: dev, answers, violations: 1, reason: 'MANUAL' });
  // Kirim ulang sekali untuk memastikan idempotent.
  const again = await call('submitExam', { sessionId: ex.session.id, deviceToken: dev, answers, violations: 1, reason: 'MANUAL' });
  if (!again.duplicate) throw new Error('pengiriman ulang tidak terdeteksi sebagai duplikat');
  return r;
}

console.log(`Uji beban → ${URL_}\nKelas ${KELAS}, ${USERS} peserta bersamaan, jeda acak ≤ ${THINK} ms\n`);
const t0 = performance.now();
const boot = await call('bootstrap', {});
if (boot.exam.status !== 'AKTIF' || !boot.exam.ready) {
  console.error('Ujian belum AKTIF atau kunci belum lengkap pada spreadsheet uji.');
  process.exit(1);
}
const { students } = await call('students', { kelas: KELAS });
if (students.length < USERS) console.warn(`Peringatan: hanya ${students.length} peserta uji tersedia.`);
const picked = students.slice(0, USERS);
const outcomes = await Promise.allSettled(picked.map(student));
const total = (performance.now() - t0) / 1000;

const failed = outcomes.filter((o) => o.status === 'rejected');
console.log('Aksi            ok   gagal  ulang  p50(ms)  p95(ms)  maks(ms)  kode galat');
for (const [a, s] of Object.entries(stats)) {
  console.log(`${a.padEnd(14)} ${String(s.ok).padStart(4)} ${String(s.fail).padStart(6)} ${String(s.retries).padStart(6)} ${String(Math.round(pct(s.lat, 50))).padStart(8)} ${String(Math.round(pct(s.lat, 95))).padStart(8)} ${String(Math.round(Math.max(...s.lat))).padStart(9)}  ${JSON.stringify(s.codes)}`);
}
console.log(`\nPeserta selesai: ${picked.length - failed.length}/${picked.length} dalam ${total.toFixed(1)} detik.`);
failed.slice(0, 10).forEach((f) => console.log(`  ✖ ${f.reason.message}`));
console.log('\nSetelah selesai: periksa HASIL_UJIAN (harus ada tepat satu baris per peserta uji),');
console.log('lalu hapus data uji melalui menu CBT Informatika › Uji Beban › Hapus data uji.');
process.exitCode = failed.length ? 1 : 0;
