
/**
 * load-test.mjs — STRESS TEST PRO
 * Simulasi 38 peserta (satu kelas penuh) menjalankan alur CBT secara bersamaan.
 *
 * Alur:
 * bootstrap
 * students
 * checkAccess
 * startExam
 * syncSession
 * submitExam
 * submitExam ulang (uji idempotensi)
 *
 * WAJIB menggunakan SALINAN spreadsheet pengujian.
 * Kelas yang diizinkan hanya UJI.
 *
 * Jalankan:
 * node tools/load-test.mjs --url "https://script.google.com/macros/s/XXX/exec"
 *
 * Opsi:
 * --users 38
 * --kelas UJI
 * --think 3000
 * --stagger 0
 * --timeout 45000
 * --retries 3
 */

import { randomBytes } from 'node:crypto';
import { performance } from 'node:perf_hooks';

const args = process.argv.slice(2);

const opt = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
};

const URL_ = opt('url', '');
const KELAS = opt('kelas', 'UJI');
const USERS = Number(opt('users', 38)); // 38 = jumlah siswa terbanyak dalam satu kelas
const THINK = Number(opt('think', 3000));
const STAGGER = Number(opt('stagger', 0));
const TIMEOUT = Number(opt('timeout', 45000));
const MAX_RETRIES = Number(opt('retries', 3));

const stats = Object.create(null);

const sleep = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

const token = () =>
  randomBytes(32).toString('hex');

const backoff = (attempt) => {
  const base = Math.min(10000, 1000 * 2 ** attempt);
  return Math.round(base * (0.5 + Math.random() * 0.5));
};

const percentile = (values, p) => {
  if (!values.length) return 0;

  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.max(
    0,
    Math.ceil((p / 100) * sorted.length) - 1
  );

  return sorted[index];
};

const getStats = (action) => {
  if (!stats[action]) {
    stats[action] = {
      operations: 0,
      ok: 0,
      fail: 0,
      retries: 0,
      attempts: 0,
      requestLatencies: [],
      totalLatencies: [],
      errors: Object.create(null),
      retryCauses: Object.create(null),
    };
  }

  return stats[action];
};

const recordAttempt = (action, latency) => {
  const s = getStats(action);

  s.attempts++;
  s.requestLatencies.push(latency);
};

const recordOperation = (
  action,
  totalLatency,
  success,
  retries,
  errorCode = null
) => {
  const s = getStats(action);

  s.operations++;
  s.totalLatencies.push(totalLatency);
  s.retries += retries;

  if (success) {
    s.ok++;
  } else {
    s.fail++;

    const code = errorCode || 'UNKNOWN';
    s.errors[code] = (s.errors[code] || 0) + 1;
  }
};

async function call(action, payload) {
  const operationStart = performance.now();

  let retries = 0;

  for (let attempt = 0; ; attempt++) {
    const requestStart = performance.now();

    let body = null;
    let retryable = false;
    let code = null;
    let errorMessage = '';

    try {
      const response = await fetch(URL_, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8',
        },
        body: JSON.stringify({
          action,
          payload,
        }),
        redirect: 'follow',
        signal: AbortSignal.timeout(TIMEOUT),
      });

      const requestLatency =
        performance.now() - requestStart;

      recordAttempt(action, requestLatency);

      if (!response.ok) {
        code = `HTTP_${response.status}`;

        retryable =
          response.status === 429 ||
          response.status >= 500;
      } else {
        try {
          body = await response.json();
        } catch {
          code = 'BAD_RESPONSE';
          retryable = true;
        }
      }
    } catch (error) {
      const requestLatency =
        performance.now() - requestStart;

      recordAttempt(action, requestLatency);

      code =
        error.name === 'TimeoutError'
          ? 'TIMEOUT'
          : 'NETWORK';

      errorMessage = error.message;
      retryable = true;
    }

    if (body?.ok === true) {
      recordOperation(
        action,
        performance.now() - operationStart,
        true,
        retries
      );

      return body.data;
    }

    if (body && body.ok === false) {
      code = body.code || 'APP_ERROR';
      errorMessage = body.message || '';
      retryable = body.retryable === true;
    }

    if (!retryable || attempt >= MAX_RETRIES) {
      recordOperation(
        action,
        performance.now() - operationStart,
        false,
        retries,
        code
      );

      throw new Error(
        `${action}: ${code}${errorMessage ? ` — ${errorMessage}` : ''}`
      );
    }

    retries++;

    const causes = getStats(action).retryCauses;
    causes[code || 'UNKNOWN'] = (causes[code || 'UNKNOWN'] || 0) + 1;

    await sleep(backoff(attempt));
  }
}

async function studentFlow(student, index) {
  if (STAGGER > 0) {
    await sleep(index * STAGGER);
  }

  const deviceToken = token();

  // 1. Periksa akses peserta
  await call('checkAccess', {
    studentId: student.id,
  });

  // 2. Mulai ujian
  const exam = await call('startExam', {
    studentId: student.id,
    deviceToken,
  });

  if (!exam?.exam?.questions) {
    throw new Error(
      `Data soal tidak ditemukan untuk peserta ${index + 1}`
    );
  }

  if (exam.exam.questions.length !== 40) {
    throw new Error(
      `Jumlah soal bukan 40 untuk peserta ${index + 1}`
    );
  }

  // 3. Simulasi siswa membaca dan mengerjakan soal
  await sleep(Math.random() * THINK);

  // 4. Sinkronisasi sesi
  await call('syncSession', {
    sessionId: exam.session.id,
    deviceToken,
    violations: Math.floor(Math.random() * 3),
    answered: 20,
  });

  // 5. Simulasi waktu mengerjakan
  await sleep(Math.random() * THINK);

  // 6. Membuat 40 jawaban simulasi
  const answers = Array.from(
    { length: 40 },
    () => 'ABCD'[Math.floor(Math.random() * 4)]
  );

  // 7. Submit pertama
  const result = await call('submitExam', {
    sessionId: exam.session.id,
    deviceToken,
    answers,
    violations: 1,
    reason: 'MANUAL',
  });

  // 8. Submit ulang untuk menguji idempotensi
  const duplicate = await call('submitExam', {
    sessionId: exam.session.id,
    deviceToken,
    answers,
    violations: 1,
    reason: 'MANUAL',
  });

  if (duplicate?.duplicate !== true) {
    throw new Error(
      `Idempotensi gagal pada peserta ${index + 1}: pengiriman ulang tidak terdeteksi sebagai duplikat`
    );
  }

  return result;
}

/** Milidetik → detik dengan 2 desimal (titik = desimal), mis. 25505 → "25.51". */
const format = (value) =>
  (value / 1000).toFixed(2);

const printStats = () => {
  console.log('\nHASIL PENGUKURAN PER AKSI\n');

  console.log(
    [
      'Aksi'.padEnd(15),
      'Operasi'.padStart(8),
      'OK'.padStart(5),
      'Gagal'.padStart(7),
      'Retry'.padStart(7),
      'Req p50'.padStart(10),
      'Req p95'.padStart(10),
      'Req max'.padStart(10),
      'Total p50'.padStart(11),
      'Total p95'.padStart(11),
      'Total max'.padStart(11),
    ].join(' ')
  );

  console.log('-'.repeat(115));

  for (const [action, s] of Object.entries(stats)) {
    console.log(
      [
        action.padEnd(15),
        String(s.operations).padStart(8),
        String(s.ok).padStart(5),
        String(s.fail).padStart(7),
        String(s.retries).padStart(7),
        format(percentile(s.requestLatencies, 50)).padStart(10),
        format(percentile(s.requestLatencies, 95)).padStart(10),
        format(Math.max(0, ...s.requestLatencies)).padStart(10),
        format(percentile(s.totalLatencies, 50)).padStart(11),
        format(percentile(s.totalLatencies, 95)).padStart(11),
        format(Math.max(0, ...s.totalLatencies)).padStart(11),
      ].join(' ')
    );
  }

  console.log('\nKETERANGAN:');
  console.log('Req    = Latency satu percobaan request.');
  console.log('Total  = Waktu keseluruhan operasi, termasuk retry dan backoff.');
  console.log('Retry  = Jumlah pengulangan request.');
  console.log('Semua latency dalam DETIK (mis. 2.73 = 2,73 detik).');

  console.log('\nPENYEBAB RETRY (berhasil setelah dicoba ulang):');

  let hasRetry = false;

  for (const [action, s] of Object.entries(stats)) {
    if (Object.keys(s.retryCauses).length) {
      hasRetry = true;
      console.log(`${action}: ${JSON.stringify(s.retryCauses)}`);
    }
  }

  if (!hasRetry) {
    console.log('Tidak ada retry.');
  }

  console.log('\nDETAIL ERROR:');

  let hasError = false;

  for (const [action, s] of Object.entries(stats)) {
    if (Object.keys(s.errors).length) {
      hasError = true;
      console.log(`${action}: ${JSON.stringify(s.errors)}`);
    }
  }

  if (!hasError) {
    console.log('Tidak ada request yang gagal.');
  }
};

async function main() {
  if (!URL_) {
    throw new Error(
      'URL wajib diisi menggunakan --url "URL_WEB_APP/exec"'
    );
  }

  let parsedURL;

  try {
    parsedURL = new URL(URL_);
  } catch {
    throw new Error('Format URL tidak valid.');
  }

  if (
    !['https:', 'http:'].includes(parsedURL.protocol) ||
    (parsedURL.protocol === 'http:' &&
      !['localhost', '127.0.0.1'].includes(parsedURL.hostname))
  ) {
    throw new Error(
      'Gunakan HTTPS untuk Web App atau localhost untuk pengujian lokal.'
    );
  }

  if (KELAS !== 'UJI') {
    throw new Error(
      'KEAMANAN: Load test hanya boleh menggunakan kelas UJI.'
    );
  }

  if (!Number.isInteger(USERS) || USERS < 1 || USERS > 500) {
    throw new Error(
      'Jumlah peserta harus berupa bilangan bulat antara 1 sampai 500.'
    );
  }

  if (
    !Number.isFinite(THINK) ||
    THINK < 0 ||
    !Number.isFinite(STAGGER) ||
    STAGGER < 0 ||
    !Number.isFinite(TIMEOUT) ||
    TIMEOUT < 1000 ||
    !Number.isInteger(MAX_RETRIES) ||
    MAX_RETRIES < 0 ||
    MAX_RETRIES > 10
  ) {
    throw new Error('Konfigurasi pengujian tidak valid.');
  }

  console.log('\n==========================================');
  console.log('       DIGITAL ASSESSMENT CBT');
  console.log('           STRESS TEST PRO');
  console.log('==========================================');

  console.log(`Target URL : ${URL_}`);
  console.log(`Kelas      : ${KELAS}`);
  console.log(`Peserta    : ${USERS}`);
  console.log(`Think time : ${THINK} ms`);
  console.log(`Stagger    : ${STAGGER} ms`);
  console.log(`Timeout    : ${TIMEOUT} ms`);
  console.log(`Max retry  : ${MAX_RETRIES}`);
  console.log('Mode       : Concurrent stress test');

  const testStart = performance.now();

  console.log('\n[1/3] Memeriksa konfigurasi ujian...');

  const ping = await call('ping', {});

  console.log(`Build server: ${ping?.build || '?'}`);

  if (Array.isArray(ping?.missingFiles) && ping.missingFiles.length) {
    throw new Error(
      'Kode Apps Script belum lengkap. Salin ulang file berikut ke editor Apps Script, ' +
      'lalu buat versi deployment baru: ' + ping.missingFiles.join(', ')
    );
  }

  const boot = await call('bootstrap', {});

  if (
    boot?.exam?.status !== 'AKTIF' ||
    !boot.exam.ready
  ) {
    throw new Error(
      'Ujian belum AKTIF atau kunci belum lengkap pada spreadsheet uji.'
    );
  }

  console.log('[OK] Konfigurasi ujian tersedia.');

  console.log('\n[2/3] Mengambil peserta kelas UJI...');

  const response = await call('students', {
    kelas: KELAS,
  });

  const students = response?.students;

  if (!Array.isArray(students)) {
    throw new Error('Data peserta tidak valid.');
  }

  if (students.length < USERS) {
    throw new Error(
      `Peserta uji tidak mencukupi. Tersedia ${students.length}, dibutuhkan ${USERS}.`
    );
  }

  const picked = students.slice(0, USERS);

  console.log(
    `[OK] ${picked.length} peserta siap mengikuti pengujian.`
  );

  console.log('\n[3/3] Menjalankan stress test...');
  console.log(
    STAGGER > 0
      ? `Peserta mulai bergiliran tiap ${STAGGER} ms (seluruhnya dalam ±${((USERS - 1) * STAGGER / 1000).toFixed(0)} detik).\n`
      : 'Seluruh peserta akan mulai hampir bersamaan (kondisi terburuk).\n'
  );

  const outcomes = await Promise.allSettled(
    picked.map((student, index) =>
      studentFlow(student, index)
    )
  );

  const totalTime =
    (performance.now() - testStart) / 1000;

  const failed = outcomes.filter(
    (outcome) => outcome.status === 'rejected'
  );

  printStats();

  console.log('\n==========================================');
  console.log('              RINGKASAN');
  console.log('==========================================');

  console.log(`Target peserta : ${USERS}`);
  console.log(`Selesai        : ${USERS - failed.length}`);
  console.log(`Gagal          : ${failed.length}`);
  console.log(`Durasi total   : ${totalTime.toFixed(2)} detik`);

  if (failed.length) {
    console.log('\nPESERTA YANG GAGAL:');

    failed.slice(0, 20).forEach((failure, index) => {
      console.log(
        `${index + 1}. ${failure.reason?.message || 'Unknown error'}`
      );
    });
  }

  console.log('\n==========================================');
  console.log('PENTING SETELAH PENGUJIAN');
  console.log('==========================================');

  console.log('1. Periksa sheet HASIL_UJIAN.');
  console.log(`2. Pastikan tepat ${USERS} hasil peserta uji.`);
  console.log('3. Pastikan tidak ada hasil ganda.');
  console.log('4. Periksa keberhasilan idempotensi submit.');
  console.log('5. Hapus data uji melalui menu CBT Informatika.');
  console.log('   > Uji Beban > Hapus data uji.');

  console.log('\nPengujian selesai.\n');

  process.exitCode = failed.length ? 1 : 0;
}

main().catch((error) => {
  console.error('\n[LOAD TEST ERROR]');
  console.error(error.message);
  process.exitCode = 1;
});
