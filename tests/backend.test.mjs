/**
 * Pengujian backend (Apps Script) memakai emulator lokal.
 * Jalankan: node --test tests/
 *
 * Kunci jawaban di sini adalah KUNCI UJI FIKTIF untuk menguji mesin penilaian,
 * bukan kunci jawaban soal yang sebenarnya.
 */
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGasEnv } from '../tools/gas-emulator.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TEST_KEY = Array.from({ length: 40 }, (_, i) => 'ABCD'[i % 4]);
const wrongOf = (c) => ({ A: 'B', B: 'C', C: 'D', D: 'A' })[c];
const HOUR = 3600 * 1000;
const devToken = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');

let env;
let admin;
const publicResponses = [];

function call(action, payload) {
  const res = env.call(action, payload);
  if (!action.startsWith('admin')) publicResponses.push(JSON.stringify(res));
  return res;
}
function ok(action, payload) {
  const res = call(action, payload);
  assert.equal(res.ok, true, `${action} gagal: ${res.code} ${res.message}`);
  return res.data;
}
function err(action, payload, code) {
  const res = call(action, payload);
  assert.equal(res.ok, false, `${action} seharusnya gagal dengan ${code}`);
  if (code) assert.equal(res.code, code, res.message);
  return res;
}
const adm = (action, payload = {}) => ok(action, { ...payload, token: admin });
const sheetRows = (name) => {
  const sh = env.ss.getSheetByName(name);
  const last = sh.getLastRow();
  return last < 2 ? [] : sh.getRange(2, 1, last - 1, sh.getLastColumn()).getValues();
};

function seedStudents() {
  const rows = [];
  for (let k = 1; k <= 11; k++) {
    for (let n = 1; n <= 35; n++) rows.push([`VIII${k}-${String(n).padStart(3, '0')}`, n, `VIII.${k}`, `SISWA ${k}-${n}`]);
  }
  // Nama sama di kelas yang sama & di kelas berbeda.
  rows.find((r) => r[0] === 'VIII1-010')[3] = 'PUTU AYU';
  rows.find((r) => r[0] === 'VIII1-011')[3] = 'PUTU AYU';
  rows.find((r) => r[0] === 'VIII2-005')[3] = 'PUTU AYU';
  const sh = env.ss.getSheetByName('DATA_SISWA');
  sh.maxRows = 1000;
  sh.getRange(2, 1, rows.length, 4).setValues(rows);
  env.run('clearAppCaches_()');
}

function setup({ key = true, open = ['VIII.1'] } = {}) {
  env = createGasEnv({ quiet: true });
  env.run('initializeSpreadsheet_()');
  seedStudents();
  env.run("setAdminPassword_('guru', 'RahasiaUji123')");
  admin = ok('adminLogin', { username: 'guru', password: 'RahasiaUji123' }).token;
  if (key) adm('adminSaveAnswerKey', { key: TEST_KEY });
  if (open.length) adm('adminSaveSchedule', { rows: open.map((kelas) => ({ kelas, status: 'BUKA' })) });
}

function startFor(studentId, token = devToken()) {
  const data = ok('startExam', { studentId, deviceToken: token });
  return { ...data, token };
}

function answersWithCorrect(nCorrect, nBlank = 0) {
  return TEST_KEY.map((k, i) => (i < nCorrect ? k : i < 40 - nBlank ? wrongOf(k) : ''));
}

/* ------------------------------------------------------------------ */

describe('Inisialisasi & identitas', () => {
  beforeEach(() => setup());

  test('ping melaporkan kode lengkap (tidak ada file .gs yang tertinggal)', () => {
    const ping = ok('ping', {});
    assert.deepEqual(ping.missingFiles, []);
    assert.equal(ping.status, 'online');
  });

  test('semua sheet dibuat dengan header sesuai spesifikasi', () => {
    const expect = {
      DATA_SISWA: 'ID_SISWA|NO_ABSEN|KELAS|NAMA',
      HASIL_UJIAN: 'TIMESTAMP|ID_SISWA|NAMA|KELAS|NO_ABSEN|JUMLAH_BENAR|JUMLAH_SALAH|TIDAK_DIJAWAB|NILAI|DURASI|STATUS|JUMLAH_PELANGGARAN|STATUS_PENGAWASAN|JENIS_UJIAN|ID_SESI',
    };
    for (const [name, header] of Object.entries(expect)) {
      const sh = env.ss.getSheetByName(name);
      assert.equal(sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].join('|'), header);
    }
    for (const forbidden of ['JAWABAN_SISWA', 'DETAIL_JAWABAN', 'RIWAYAT_JAWABAN']) {
      assert.equal(env.ss.getSheetByName(forbidden), null);
    }
    assert.equal(sheetRows('JADWAL').length, 11);
  });

  test('bootstrap memuat 11 kelas tanpa kunci jawaban', () => {
    const b = ok('bootstrap');
    assert.equal(b.classes.length, 11);
    assert.deepEqual(b.classes.map((c) => c.kelas), Array.from({ length: 11 }, (_, i) => `VIII.${i + 1}`));
    assert.equal(b.exam.totalQuestions, 40);
    assert.equal(b.exam.durationMinutes, 80);
    assert.equal(b.antiCheat.maxWarnings, 10);
    assert.equal(b.antiCheat.policy, 'TANDAI_PEMERIKSAAN');
    assert.ok(!JSON.stringify(b).includes('KUNCI_'));
  });

  test('daftar siswa per kelas urut nomor absen; nama sama tetap terbedakan', () => {
    for (let k = 1; k <= 11; k++) {
      const { students } = ok('students', { kelas: `VIII.${k}` });
      assert.equal(students.length, 35);
      assert.deepEqual(students.map((s) => s.noAbsen), Array.from({ length: 35 }, (_, i) => i + 1));
    }
    const s1 = ok('students', { kelas: 'VIII. 1' }).students;
    const twins = s1.filter((s) => s.nama === 'PUTU AYU');
    assert.equal(twins.length, 2);
    assert.notEqual(twins[0].id, twins[1].id);
    err('students', { kelas: 'VIII.99' }, 'CLASS_NOT_FOUND');
  });

  test('ID_SISWA tidak terdaftar ditolak', () => {
    err('checkAccess', { studentId: 'VIII1-999' }, 'STUDENT_NOT_FOUND');
    err('startExam', { studentId: 'NGAWUR', deviceToken: devToken() }, 'STUDENT_NOT_FOUND');
  });

  test('menu Buat ID_SISWA mengisi ID kosong & melaporkan absen ganda', () => {
    const sh = env.ss.getSheetByName('DATA_SISWA');
    const last = sh.getLastRow();
    sh.getRange(last + 1, 1, 2, 4).setValues([['', 36, 'VIII.3', 'SISWA BARU'], ['', 36, 'VIII.3', 'SISWA GANDA']]);
    const r = env.run('generateStudentIds_()');
    assert.equal(r.created, 1);
    assert.ok(r.problems.some((p) => p.includes('ganda')));
    env.run('clearAppCaches_()');
    assert.ok(ok('students', { kelas: 'VIII.3' }).students.some((s) => s.id === 'VIII3-036'));
  });
});

describe('Kesiapan & jadwal', () => {
  test('ujian tidak dapat dimulai bila kunci jawaban belum lengkap', () => {
    setup({ key: false });
    err('checkAccess', { studentId: 'VIII1-001' }, 'EXAM_NOT_READY');
    adm('adminSaveAnswerKey', { key: TEST_KEY.map((k, i) => (i < 39 ? k : '')) });
    err('checkAccess', { studentId: 'VIII1-001' }, 'EXAM_NOT_READY');
  });

  test('kelas di luar jadwal ditolak; jadwal dibuka admin → UTAMA', () => {
    setup();
    err('checkAccess', { studentId: 'VIII2-001' }, 'NOT_SCHEDULED');
    const a = ok('checkAccess', { studentId: 'VIII1-001' });
    assert.equal(a.jenis, 'UTAMA');
    assert.equal(a.durationMinutes, 80);
    adm('adminSaveSchedule', { rows: [{ kelas: 'VIII.1', status: 'TUTUP' }] });
    err('checkAccess', { studentId: 'VIII1-001' }, 'NOT_SCHEDULED');
  });

  test('status TERJADWAL hanya terbuka di dalam rentang tanggal & jam', () => {
    setup({ open: [] });
    const fmt = (ms) => env.run(`fmtDate_(new Date(${ms}), 'yyyy-MM-dd HH:mm')`);
    const now = Date.now();
    const [d1, t1] = fmt(now - HOUR).split(' ');
    const [, t2] = fmt(now + HOUR).split(' ');
    if (t2 <= t1) return; // melewati tengah malam — lewati
    adm('adminSaveSchedule', { rows: [{ kelas: 'VIII.4', status: 'TERJADWAL', tanggal: d1, jamMulai: t1, jamSelesai: t2 }] });
    assert.equal(ok('checkAccess', { studentId: 'VIII4-001' }).jenis, 'UTAMA');
    env.setClockOffset(3 * HOUR);
    err('checkAccess', { studentId: 'VIII4-001' }, 'NOT_SCHEDULED');
  });

  test('validasi jadwal: TERJADWAL wajib lengkap & jam selesai > jam mulai', () => {
    setup();
    const r1 = call('adminSaveSchedule', { token: admin, rows: [{ kelas: 'VIII.4', status: 'TERJADWAL' }] });
    assert.equal(r1.ok, false);
    const r2 = call('adminSaveSchedule', { token: admin, rows: [{ kelas: 'VIII.4', status: 'TERJADWAL', tanggal: '2026-11-16', jamMulai: '09:00', jamSelesai: '08:00' }] });
    assert.equal(r2.ok, false);
  });

  test('STATUS_UJIAN NONAKTIF menutup sesi baru tetapi sesi berjalan tetap dapat dilanjutkan', () => {
    setup();
    const s = startFor('VIII1-001');
    const settings = adm('adminGetSettings').settings;
    adm('adminSaveSettings', { settings: { ...settings, statusUjian: 'NONAKTIF' } });
    err('checkAccess', { studentId: 'VIII1-002' }, 'EXAM_CLOSED');
    const again = ok('startExam', { studentId: 'VIII1-001', deviceToken: s.token });
    assert.equal(again.resumed, true);
  });
});

describe('Sesi ujian', () => {
  beforeEach(() => setup());

  test('startExam mengirim 40 soal (4 bagian × 10) tanpa kunci', () => {
    const s = startFor('VIII1-001');
    assert.equal(s.exam.questions.length, 40);
    assert.equal(s.exam.sections.length, 4);
    assert.deepEqual(s.exam.sections.map((x) => [x.from, x.to]), [[1, 10], [11, 20], [21, 30], [31, 40]]);
    s.exam.questions.forEach((q, i) => {
      assert.equal(q.no, i + 1);
      assert.deepEqual(Object.keys(q.options), ['A', 'B', 'C', 'D']);
      assert.ok(!('key' in q) && !('kunci' in q) && !('answer' in q));
    });
    assert.ok(s.exam.questions[1].list && s.exam.questions[1].list.length === 4);
    // Tabel 4.1 ikut terkirim sekali, menempel di soal 13 (dipakai soal 13 & 14).
    assert.equal(s.exam.questions[12].stimulus.table.rows.length, 8);
    assert.ok(!s.exam.questions[13].stimulus);
    assert.equal(s.session.durationMinutes, 80);
    assert.ok(Math.abs(s.session.endTime - s.session.startTime - 80 * 60000) < 1000);
  });

  test('startExam ulang dari perangkat yang sama → sesi yang sama (idempotent), waktu tidak direset', () => {
    const s = startFor('VIII1-001');
    env.setClockOffset(10 * 60000);
    const again = ok('startExam', { studentId: 'VIII1-001', deviceToken: s.token });
    assert.equal(again.resumed, true);
    assert.equal(again.session.id, s.session.id);
    assert.equal(again.session.endTime, s.session.endTime);
    assert.equal(sheetRows('SESI_UJIAN').length, 1);
  });

  test('perangkat lain tidak dapat mengambil alih sesi aktif tanpa guru', () => {
    startFor('VIII1-001');
    err('checkAccess', { studentId: 'VIII1-001', deviceToken: devToken() }, 'SESSION_OTHER_DEVICE');
    err('startExam', { studentId: 'VIII1-001', deviceToken: devToken() }, 'SESSION_OTHER_DEVICE');
    assert.equal(sheetRows('SESI_UJIAN').length, 1);
  });

  test('guru membuka kunci perangkat → perangkat baru melanjutkan, perangkat lama ditolak', () => {
    const s = startFor('VIII1-001');
    adm('adminReleaseDevice', { sessionId: s.session.id });
    const t2 = devToken();
    const moved = ok('startExam', { studentId: 'VIII1-001', deviceToken: t2 });
    assert.equal(moved.session.id, s.session.id);
    err('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers: TEST_KEY }, 'SESSION_TAKEN');
    err('syncSession', { sessionId: s.session.id, deviceToken: s.token, violations: 1 }, 'SESSION_TAKEN');
    assert.equal(ok('submitExam', { sessionId: s.session.id, deviceToken: t2, answers: TEST_KEY }).score.nilai, 100);
  });

  test('saat lock dipegang proses lain → SERVER_BUSY yang dapat dicoba ulang', () => {
    const s = startFor('VIII1-002');
    env.run('LockService.getScriptLock().tryLock(1)');
    const res = env.ctx.doPost({ postData: { contents: JSON.stringify({ action: 'submitExam', payload: { sessionId: s.session.id, deviceToken: s.token, answers: TEST_KEY } }) } });
    const body = JSON.parse(res.getContent());
    assert.equal(body.code, 'SERVER_BUSY');
    assert.equal(body.retryable, true);
  });

  test('mulai ujian jadwal utama tidak ikut antre lock', () => {
    env.run('LockService.getScriptLock().tryLock(1)');
    const res = env.ctx.doPost({ postData: { contents: JSON.stringify({ action: 'startExam', payload: { studentId: 'VIII1-003', deviceToken: devToken() } }) } });
    const body = JSON.parse(res.getContent());
    assert.equal(body.ok, true, body.message);
    assert.equal(body.data.resumed, false);
  });

  // Meniru permintaan lain untuk siswa yang sama yang menulis sesi SESAAT sebelum permintaan ini.
  const injectRivalSession = (rivalToken) => env.run(`(function () {
    const sh = sheet_(SHEETS.SESI);
    const orig = sh.appendRow;
    sh.appendRow = function (r) {
      sh.appendRow = orig;
      orig.call(sh, ['SRIVAL', r[1], r[2], new Date(), new Date(Date.now() + 80 * 60000), 'AKTIF', 'UTAMA',
        0, 'NORMAL', r[9], r[10], '', deviceHash_('${rivalToken}'), '', '']);
      return orig.call(sh, r);
    };
  })()`);

  test('dua permintaan bersamaan dari perangkat berbeda → hanya satu sesi aktif', () => {
    injectRivalSession(devToken());
    err('startExam', { studentId: 'VIII1-004', deviceToken: devToken() }, 'SESSION_OTHER_DEVICE');
    const mine = sheetRows('SESI_UJIAN').filter((r) => r[1] === 'VIII1-004');
    assert.equal(mine.length, 2);
    assert.deepEqual(mine.map((r) => r[5]), ['AKTIF', 'DIBATALKAN']);
    assert.equal(mine[0][0], 'SRIVAL');
  });

  test('dua permintaan bersamaan dari perangkat yang sama → keduanya memakai sesi yang sama', () => {
    const t = devToken();
    injectRivalSession(t);
    const d = ok('startExam', { studentId: 'VIII1-005', deviceToken: t });
    assert.equal(d.resumed, true);
    assert.equal(d.session.id, 'SRIVAL');
    const active = sheetRows('SESI_UJIAN').filter((r) => r[1] === 'VIII1-005' && r[5] === 'AKTIF');
    assert.equal(active.length, 1);
    assert.equal(ok('submitExam', { sessionId: 'SRIVAL', deviceToken: t, answers: TEST_KEY }).score.nilai, 100);
  });

  test('sinkronisasi: jumlah pelanggaran tidak pernah berkurang & menandai pemeriksaan di batas', () => {
    const s = startFor('VIII1-001');
    ok('syncSession', { sessionId: s.session.id, deviceToken: s.token, violations: 4, answered: 12 });
    ok('syncSession', { sessionId: s.session.id, deviceToken: s.token, violations: 2, answered: 13 });
    let row = sheetRows('SESI_UJIAN')[0];
    assert.equal(row[7], 4);
    ok('syncSession', { sessionId: s.session.id, deviceToken: s.token, violations: 10, answered: 20 });
    row = sheetRows('SESI_UJIAN')[0];
    assert.equal(row[7], 10);
    assert.equal(row[8], 'PERLU_PEMERIKSAAN');
    const mon = adm('adminMonitor');
    assert.equal(mon.active.length, 1);
    assert.equal(mon.active[0].answered, 20);
  });
});

describe('Penilaian', () => {
  beforeEach(() => setup());

  const cases = [
    ['semua benar', answersWithCorrect(40), { benar: 40, salah: 0, kosong: 0, nilai: 100 }],
    ['semua salah', answersWithCorrect(0), { benar: 0, salah: 40, kosong: 0, nilai: 0 }],
    ['tidak menjawab', Array(40).fill(''), { benar: 0, salah: 0, kosong: 40, nilai: 0 }],
    ['sebagian benar (13 → 32,5 dibulatkan 33)', answersWithCorrect(13), { benar: 13, salah: 27, kosong: 0, nilai: 33 }],
    ['1 benar (2,5 → 3)', answersWithCorrect(1, 39), { benar: 1, salah: 0, kosong: 39, nilai: 3 }],
    ['27 benar (67,5 → 68), 5 kosong', answersWithCorrect(27, 5), { benar: 27, salah: 8, kosong: 5, nilai: 68 }],
    ['30 benar → 75', answersWithCorrect(30), { benar: 30, salah: 10, kosong: 0, nilai: 75 }],
  ];
  cases.forEach(([name, answers, expected], idx) => {
    test(name, () => {
      const s = startFor(`VIII1-${String(idx + 1).padStart(3, '0')}`);
      const r = ok('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers, reason: 'MANUAL' });
      assert.deepEqual(r.score, expected);
      assert.equal(r.status, 'SELESAI');
      const row = sheetRows('HASIL_UJIAN').at(-1);
      assert.deepEqual([row[5], row[6], row[7], row[8]], [expected.benar, expected.salah, expected.kosong, expected.nilai]);
    });
  });

  test('nilai yang dikirim browser diabaikan; server menghitung ulang', () => {
    const s = startFor('VIII1-020');
    const r = ok('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers: answersWithCorrect(0), nilai: 100, score: { nilai: 100 } });
    assert.equal(r.score.nilai, 0);
  });

  test('struktur jawaban tidak valid ditolak', () => {
    const s = startFor('VIII1-021');
    err('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers: TEST_KEY.slice(0, 39) }, 'INVALID_ANSWERS');
    err('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers: [...TEST_KEY.slice(0, 39), 'E'] }, 'INVALID_ANSWERS');
    err('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers: 'ABCD' }, 'INVALID_ANSWERS');
  });

  test('TAMPILKAN_NILAI = TIDAK menyembunyikan nilai dari siswa, tetap tersimpan', () => {
    const settings = adm('adminGetSettings').settings;
    adm('adminSaveSettings', { settings: { ...settings, tampilkanNilai: false } });
    const s = startFor('VIII1-022');
    const r = ok('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers: TEST_KEY });
    assert.equal(r.score, null);
    assert.equal(sheetRows('HASIL_UJIAN').at(-1)[8], 100);
  });
});

describe('Integritas hasil', () => {
  beforeEach(() => setup());

  test('pengiriman berulang tidak membuat hasil ganda', () => {
    const s = startFor('VIII1-001');
    const body = { sessionId: s.session.id, deviceToken: s.token, answers: answersWithCorrect(20) };
    const r1 = ok('submitExam', body);
    const r2 = ok('submitExam', { ...body, answers: answersWithCorrect(40) });
    assert.equal(r1.duplicate, false);
    assert.equal(r2.duplicate, true);
    assert.equal(r2.score.nilai, 50, 'hasil kedua harus mengembalikan hasil pertama');
    assert.equal(sheetRows('HASIL_UJIAN').length, 1);
  });

  test('dua pengiriman bersamaan (keduanya lolos cek awal) → tetap satu hasil', () => {
    const s = startFor('VIII1-001');
    const first = { sessionId: s.session.id, deviceToken: s.token, answers: answersWithCorrect(20) };
    const second = { ...first, answers: answersWithCorrect(40) };
    // Pengiriman kedua menyelinap tepat sebelum pengiriman pertama masuk lock.
    env.run(`(function () {
      const orig = withLock_;
      let once = true;
      withLock_ = function (fn) {
        if (once) { once = false; apiSubmitExam_(${JSON.stringify(first)}); }
        return orig(fn);
      };
    })()`);
    const r = ok('submitExam', second);
    assert.equal(r.duplicate, true, 'di dalam lock sesi harus dibaca ulang, bukan memakai data awal');
    assert.equal(r.score.nilai, 50);
    assert.equal(sheetRows('HASIL_UJIAN').length, 1);
  });

  test('baris sesi bergeser → sesi dicari ulang berdasarkan ID', () => {
    startFor('VIII1-001');
    const s2 = startFor('VIII1-002');
    const row = env.run(`reloadSession_({ id: ${JSON.stringify(s2.session.id)}, row: 2 }).row`);
    assert.equal(row, 3);
  });

  test('satu ID_SISWA satu hasil sah: tidak dapat mengulang tanpa izin', () => {
    const s = startFor('VIII1-001');
    ok('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers: TEST_KEY });
    err('checkAccess', { studentId: 'VIII1-001', deviceToken: s.token }, 'ALREADY_COMPLETED');
    err('startExam', { studentId: 'VIII1-001', deviceToken: devToken() }, 'ALREADY_COMPLETED');
    // izin SUSULAN tidak berlaku untuk siswa yang sudah selesai
    const g = adm('adminGrantPermits', { jenis: 'SUSULAN', studentIds: ['VIII1-001'], mulai: '2020-01-01T07:00', batas: '2099-01-01T07:00' });
    assert.equal(g.created, 0);
    assert.equal(g.skipped.length, 1);
    err('checkAccess', { studentId: 'VIII1-001' }, 'ALREADY_COMPLETED');
  });

  test('session ID / token tidak valid ditolak', () => {
    const s = startFor('VIII1-001');
    err('submitExam', { sessionId: 'S000-NGAWUR', deviceToken: s.token, answers: TEST_KEY }, 'INVALID_SESSION');
    err('submitExam', { sessionId: s.session.id, deviceToken: devToken(), answers: TEST_KEY }, 'SESSION_TAKEN');
    err('submitExam', { sessionId: s.session.id, deviceToken: 'bukan-token', answers: TEST_KEY }, 'INVALID_SESSION');
  });

  test('dalam masa tenggang setelah waktu habis → SELESAI_WAKTU_HABIS', () => {
    const s = startFor('VIII1-001');
    env.setClockOffset(81 * 60000);
    const r = ok('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers: TEST_KEY, reason: 'TIMEOUT' });
    assert.equal(r.status, 'SELESAI_WAKTU_HABIS');
    assert.equal(r.pengawasan, 'NORMAL');
    assert.equal(r.durasi, '80:00');
  });

  test('melewati masa tenggang → diterima tetapi TERLAMBAT & PERLU_PEMERIKSAAN', () => {
    const s = startFor('VIII1-001');
    env.setClockOffset(95 * 60000);
    const r = ok('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers: TEST_KEY });
    assert.equal(r.status, 'TERLAMBAT');
    assert.equal(r.pengawasan, 'PERLU_PEMERIKSAAN');
  });

  test('10 peringatan → tetap diterima dengan status PERLU_PEMERIKSAAN (tidak digagalkan)', () => {
    const s = startFor('VIII1-001');
    const r = ok('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers: TEST_KEY, violations: 12 });
    assert.equal(r.score.nilai, 100);
    assert.equal(r.violations, 12);
    assert.equal(r.pengawasan, 'PERLU_PEMERIKSAAN');
    assert.equal(r.status, 'SELESAI');
  });

  test('kunci dikosongkan saat ujian → pengiriman ditahan (retryable), tidak hilang', () => {
    const s = startFor('VIII1-001');
    adm('adminSaveAnswerKey', { key: TEST_KEY.map((k, i) => (i === 0 ? '' : k)), confirm: true });
    const r = err('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers: TEST_KEY }, 'KEY_INCOMPLETE');
    assert.equal(r.retryable, true);
    adm('adminSaveAnswerKey', { key: TEST_KEY, confirm: true });
    assert.equal(ok('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers: TEST_KEY }).score.nilai, 100);
  });

  test('jawaban individual tidak tersimpan di spreadsheet mana pun', () => {
    const s = startFor('VIII1-001');
    const answers = ['D', 'C', 'B', 'A', ...answersWithCorrect(36).slice(4)];
    ok('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers });
    const joined = answers.join('');
    for (const sh of env.ss.getSheets()) {
      const flat = JSON.stringify(sh.data);
      assert.ok(!flat.includes(joined), `jawaban ditemukan di ${sh.getName()}`);
      assert.ok(!flat.includes(JSON.stringify(answers)), `array jawaban ditemukan di ${sh.getName()}`);
    }
    assert.equal(sheetRows('HASIL_UJIAN')[0].length, 15);
  });

  test('kunci jawaban tidak pernah muncul di respons publik', () => {
    const keyStr = TEST_KEY.join('');
    publicResponses.forEach((r) => {
      assert.ok(!r.includes(keyStr), 'string kunci bocor');
      assert.ok(!r.includes(JSON.stringify(TEST_KEY)), 'array kunci bocor');
      assert.ok(!r.includes('KUNCI_0'), 'nama kunci konfigurasi bocor');
    });
    assert.ok(publicResponses.length > 50);
  });
});

describe('Ujian susulan & pengulangan', () => {
  beforeEach(() => setup());

  test('izin susulan per siswa: berlaku dalam rentang waktu, ditandai DIGUNAKAN', () => {
    err('checkAccess', { studentId: 'VIII3-005' }, 'NOT_SCHEDULED');
    adm('adminGrantPermits', { jenis: 'SUSULAN', studentIds: ['VIII3-005'], mulai: '2020-01-01T07:00', batas: '2099-01-01T07:00', durasiMenit: 60 });
    const a = ok('checkAccess', { studentId: 'VIII3-005' });
    assert.equal(a.jenis, 'SUSULAN');
    assert.equal(a.durationMinutes, 60);
    err('checkAccess', { studentId: 'VIII3-006' }, 'NOT_SCHEDULED');
    const s = startFor('VIII3-005');
    assert.equal(s.session.jenis, 'SUSULAN');
    const permit = adm('adminListPermits').permits[0];
    assert.equal(permit.state, 'DIGUNAKAN');
    assert.equal(permit.sessionId, s.session.id);
    const r = ok('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers: TEST_KEY });
    assert.equal(r.jenis, 'SUSULAN');
    assert.equal(sheetRows('HASIL_UJIAN')[0][13], 'SUSULAN');
  });

  test('izin belum dimulai / dicabut tidak memberi akses', () => {
    adm('adminGrantPermits', { jenis: 'SUSULAN', studentIds: ['VIII3-007'], mulai: '2098-01-01T07:00', batas: '2099-01-01T07:00' });
    err('checkAccess', { studentId: 'VIII3-007' }, 'NOT_SCHEDULED');
    adm('adminGrantPermits', { jenis: 'SUSULAN', studentIds: ['VIII3-008'], mulai: '2020-01-01T07:00', batas: '2099-01-01T07:00' });
    const id = adm('adminListPermits').permits.find((p) => p.studentId === 'VIII3-008').id;
    adm('adminRevokePermit', { permitId: id });
    err('checkAccess', { studentId: 'VIII3-008' }, 'NOT_SCHEDULED');
  });

  test('izin susulan satu kelas melewati siswa yang sudah selesai; izin ganda diperbarui, bukan diduplikasi', () => {
    const s = startFor('VIII1-001');
    ok('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers: TEST_KEY });
    const g = adm('adminGrantPermits', { jenis: 'SUSULAN', kelas: 'VIII.1', mulai: '2020-01-01T07:00', batas: '2099-01-01T07:00' });
    assert.equal(g.created, 34);
    assert.equal(g.skipped.length, 1);
    const g2 = adm('adminGrantPermits', { jenis: 'SUSULAN', studentIds: ['VIII1-002', 'VIII1-003'], mulai: '2020-01-01T07:00', batas: '2099-06-01T07:00' });
    assert.equal(g2.created, 0);
    assert.equal(g2.updated, 2);
    assert.equal(sheetRows('IZIN_SUSULAN').length, 34);
  });

  test('pengulangan: wajib alasan, hasil lama DIGANTIKAN, tercatat di log', () => {
    const s = startFor('VIII1-001');
    ok('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers: answersWithCorrect(10) });
    const bad = call('adminGrantPermits', { token: admin, jenis: 'PENGULANGAN', studentIds: ['VIII1-001'], mulai: '2020-01-01T07:00', batas: '2099-01-01T07:00' });
    assert.equal(bad.ok, false);
    adm('adminGrantPermits', { jenis: 'PENGULANGAN', studentIds: ['VIII1-001'], mulai: '2020-01-01T07:00', batas: '2099-01-01T07:00', alasan: 'Listrik padam saat ujian' });
    const s2 = startFor('VIII1-001');
    const r = ok('submitExam', { sessionId: s2.session.id, deviceToken: s2.token, answers: TEST_KEY });
    assert.equal(r.score.nilai, 100);
    const rows = sheetRows('HASIL_UJIAN');
    assert.equal(rows.length, 2);
    assert.equal(rows[0][10], 'DIGANTIKAN');
    assert.equal(rows[1][10], 'SELESAI');
    const dash = adm('adminDashboard');
    const mine = dash.rows.filter((x) => x.id === 'VIII1-001');
    assert.equal(mine.length, 1);
    assert.equal(mine[0].nilai, 100);
    const log = adm('adminAuditLog').rows;
    assert.ok(log.some((l) => l.aksi === 'BERI_IZIN_PENGULANGAN' && l.detail.includes('Listrik padam')));
    err('checkAccess', { studentId: 'VIII1-001' }, 'ALREADY_COMPLETED');
  });

  test('sesi habis tanpa pengumpulan: butuh izin baru; sesi lama dibatalkan', () => {
    const s = startFor('VIII1-001');
    env.setClockOffset(2 * HOUR);
    const e = err('checkAccess', { studentId: 'VIII1-001', deviceToken: s.token }, 'SESSION_EXPIRED');
    assert.equal(e.extra.sessionId, s.session.id);
    err('checkAccess', { studentId: 'VIII1-001', deviceToken: devToken() }, 'SESSION_EXPIRED');
    adm('adminGrantPermits', { jenis: 'SUSULAN', studentIds: ['VIII1-001'], mulai: '2020-01-01T07:00', batas: '2099-01-01T07:00' });
    const s2 = startFor('VIII1-001');
    assert.notEqual(s2.session.id, s.session.id);
    const sessions = sheetRows('SESI_UJIAN');
    assert.equal(sessions.find((r) => r[0] === s.session.id)[5], 'DIBATALKAN');
    // perangkat lama masih bisa mengirim jawaban sesi lama? Tidak — sesi sudah dibatalkan.
    err('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers: TEST_KEY }, 'SESSION_CLOSED');
  });

  test('guru membatalkan sesi (salah pilih nama) → siswa dapat memulai ulang', () => {
    const s = startFor('VIII1-005');
    const r = call('adminCancelSession', { token: admin, sessionId: s.session.id, alasan: '' });
    assert.equal(r.ok, false);
    adm('adminCancelSession', { sessionId: s.session.id, alasan: 'Siswa salah memilih nama' });
    err('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers: TEST_KEY }, 'SESSION_CLOSED');
    const s2 = startFor('VIII1-005', devToken());
    assert.notEqual(s2.session.id, s.session.id);
  });
});

describe('Admin & keamanan', () => {
  beforeEach(() => setup());

  test('endpoint admin menolak tanpa token / token palsu', () => {
    for (const a of ['adminDashboard', 'adminGetAnswerKey', 'adminSaveSettings', 'adminGrantPermits', 'adminMonitor', 'adminAuditLog']) {
      err(a, {}, 'AUTH_REQUIRED');
      err(a, { token: devToken() }, 'AUTH_EXPIRED');
    }
  });

  test('login salah dibatasi setelah 5 kali', () => {
    for (let i = 0; i < 5; i++) err('adminLogin', { username: 'guru', password: 'salah' + i }, 'LOGIN_FAILED');
    err('adminLogin', { username: 'guru', password: 'RahasiaUji123' }, 'LOGIN_LOCKED');
  });

  test('password admin tersimpan sebagai hash, bukan plaintext', () => {
    const raw = env.props.get('ADMIN_USERS');
    assert.ok(raw && !raw.includes('RahasiaUji123'));
    const rec = JSON.parse(raw).guru;
    assert.match(rec.hash, /^[a-f0-9]{64}$/);
    for (const sh of env.ss.getSheets()) assert.ok(!JSON.stringify(sh.data).includes('RahasiaUji123'));
  });

  test('logout membatalkan token', () => {
    adm('adminLogout');
    err('adminDashboard', { token: admin }, 'AUTH_EXPIRED');
  });

  test('ganti password', () => {
    err('adminChangePassword', { token: admin, oldPassword: 'x', newPassword: 'BaruSekali123' }, 'LOGIN_FAILED');
    adm('adminChangePassword', { oldPassword: 'RahasiaUji123', newPassword: 'BaruSekali123' });
    err('adminLogin', { username: 'guru', password: 'RahasiaUji123' }, 'LOGIN_FAILED');
    ok('adminLogin', { username: 'guru', password: 'BaruSekali123' });
  });

  test('mengubah kunci setelah ada hasil butuh konfirmasi', () => {
    const s = startFor('VIII1-001');
    ok('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers: TEST_KEY });
    const changed = TEST_KEY.map((k, i) => (i === 3 ? wrongOf(k) : k));
    const r = err('adminSaveAnswerKey', { token: admin, key: changed }, 'CONFIRM_REQUIRED');
    assert.deepEqual(r.extra.changed, [4]);
    adm('adminSaveAnswerKey', { key: changed, confirm: true });
    assert.equal(adm('adminGetAnswerKey').key[3], wrongOf(TEST_KEY[3]));
  });

  test('kunci jawaban tidak valid ditolak', () => {
    err('adminSaveAnswerKey', { token: admin, key: TEST_KEY.slice(0, 10) }, 'BAD_REQUEST');
    err('adminSaveAnswerKey', { token: admin, key: TEST_KEY.map((k, i) => (i ? k : 'E')) }, 'BAD_REQUEST');
  });

  test('statistik dashboard', () => {
    [[40, 'VIII1-001'], [20, 'VIII1-002'], [30, 'VIII1-003']].forEach(([n, id]) => {
      const s = startFor(id);
      ok('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers: answersWithCorrect(n), violations: id === 'VIII1-002' ? 10 : 0 });
    });
    startFor('VIII1-004');
    const d = adm('adminDashboard');
    assert.equal(d.stats.totalStudents, 385);
    assert.equal(d.stats.done, 3);
    assert.equal(d.stats.notDone, 382);
    assert.equal(d.stats.active, 1);
    assert.equal(d.stats.average, 75);
    assert.equal(d.stats.highest, 100);
    assert.equal(d.stats.lowest, 50);
    assert.equal(d.stats.flagged, 1);
    assert.equal(d.rows.length, 385);
    assert.equal(d.rows[0].kelas, 'VIII.1');
    assert.equal(d.rows.find((r) => r.id === 'VIII1-004').status, 'SEDANG_UJIAN');
  });

  test('input admin yang diawali "=" disimpan sebagai teks (anti formula injection)', () => {
    const s = startFor('VIII1-001');
    ok('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers: TEST_KEY });
    adm('adminGrantPermits', { jenis: 'PENGULANGAN', studentIds: ['VIII1-001'], mulai: '2020-01-01T07:00', batas: '2099-01-01T07:00', alasan: '=HYPERLINK("http://x")' });
    assert.ok(sheetRows('IZIN_SUSULAN')[0][9].startsWith("'="));
  });

  test('permintaan rusak ditangani dengan aman', () => {
    assert.equal(env.rawPost('bukan json').code, 'BAD_REQUEST');
    assert.equal(env.rawPost(JSON.stringify({ action: 'hapusSemua' })).code, 'UNKNOWN_ACTION');
    assert.equal(env.rawPost(JSON.stringify({ action: '__proto__' })).code, 'UNKNOWN_ACTION');
    assert.equal(env.rawPost('x'.repeat(200000)).code, 'PAYLOAD_TOO_LARGE');
  });

  test('menu data uji: 1 peserta untuk mencoba sendiri → dapat ujian sampai selesai, lalu terhapus bersih', () => {
    const alerts = [];
    const fakeUi = (answer) => ({
      ButtonSet: { OK_CANCEL: 'OK_CANCEL' },
      Button: { OK: 'OK', CANCEL: 'CANCEL' },
      prompt: () => ({ getSelectedButton: () => 'OK', getResponseText: () => answer }),
      alert: (msg) => { alerts.push(msg); },
    });
    env.ctx.__ui = fakeUi('abc');
    env.run('SpreadsheetApp.getUi = function () { return __ui; }; menuCreateLoadTestData()');
    assert.match(alerts.pop(), /harus angka/);
    env.ctx.__ui = fakeUi('1');
    env.run('menuCreateLoadTestData()');
    assert.match(alerts.pop(), /PESERTA UJI 01 \(UJI-001\)/);
    const uji = ok('students', { kelas: 'UJI' }).students;
    assert.deepEqual(uji.map((s) => s.id), ['UJI-001']);
    const s = startFor('UJI-001');
    assert.equal(s.session.jenis, 'UTAMA');
    ok('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers: TEST_KEY });
    env.run('deleteLoadTestData_()');
    assert.equal(sheetRows('HASIL_UJIAN').length, 0);
    assert.equal(sheetRows('DATA_SISWA').length, 385);
    assert.ok(!ok('bootstrap').classes.some((c) => c.kelas === 'UJI'));
  });

  test('data uji beban dapat dibuat lalu dihapus tanpa menyentuh data asli', () => {
    env.run('createLoadTestData_()');
    assert.equal(ok('students', { kelas: 'UJI' }).students.length, 38);
    const s = startFor('UJI-001');
    ok('submitExam', { sessionId: s.session.id, deviceToken: s.token, answers: TEST_KEY });
    env.run('deleteLoadTestData_()');
    env.run('clearAppCaches_()');
    assert.equal(ok('bootstrap').classes.length, 11);
    assert.equal(sheetRows('HASIL_UJIAN').length, 0);
    assert.equal(sheetRows('DATA_SISWA').length, 385);
  });
});

describe('Privasi', () => {
  test('tidak ada nomor induk nasional di kode, konfigurasi, atau dokumentasi', () => {
    // Dicocokkan sebagai kata utuh (kata seperti "jenisnya" tidak ikut terhitung).
    const banned = new RegExp('\\b' + ['N', 'I', 'S', 'N'].join('') + '\\b', 'i');
    const skip = new Set(['node_modules', '.git', '.dev-data']);
    const hits = [];
    const walk = (dir) => {
      for (const f of readdirSync(dir)) {
        if (skip.has(f)) continue;
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(gs|js|mjs|html|css|json|md|py|txt)$/.test(f) && banned.test(readFileSync(p, 'utf8'))) hits.push(p);
      }
    };
    walk(ROOT);
    assert.deepEqual(hits, []);
  });
});
