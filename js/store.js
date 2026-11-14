/**
 * store.js — Penyimpanan sementara di browser.
 *
 * Jawaban siswa hanya disimpan di perangkat (localStorage) agar bertahan saat halaman
 * dimuat ulang / tab tertutup, lalu DIHAPUS setelah server mengonfirmasi penyimpanan hasil.
 * Semua akses dibungkus try/catch; bila storage diblokir, data disimpan di memori.
 */

function probe(kind) {
  try {
    const s = window[kind];
    const k = '__cbt_probe__';
    s.setItem(k, '1');
    s.removeItem(k);
    return s;
  } catch {
    return null;
  }
}

function makeStore(kind) {
  const backend = probe(kind);
  const memory = new Map();
  return {
    persistent: !!backend,
    get(key) {
      try {
        const raw = backend ? backend.getItem(key) : memory.get(key);
        return raw == null ? null : JSON.parse(raw);
      } catch {
        return null;
      }
    },
    set(key, value) {
      const raw = JSON.stringify(value);
      memory.set(key, raw);
      try {
        backend?.setItem(key, raw);
        return true;
      } catch {
        return false;
      }
    },
    remove(key) {
      memory.delete(key);
      try { backend?.removeItem(key); } catch { /* abaikan */ }
    },
    keys(prefix = '') {
      const out = new Set([...memory.keys()].filter((k) => k.startsWith(prefix)));
      try {
        if (backend) {
          for (let i = 0; i < backend.length; i++) {
            const k = backend.key(i);
            if (k && k.startsWith(prefix)) out.add(k);
          }
        }
      } catch { /* abaikan */ }
      return [...out];
    },
  };
}

export const local = makeStore('localStorage');
export const session = makeStore('sessionStorage');

export const KEYS = {
  pending: 'cbt:pending',
  current: 'cbt:current',
  result: 'cbt:result',
  admin: 'cbt:admin',
  device: (studentId) => `cbt:dev:${studentId}`,
  exam: (sessionId) => `cbt:exam:${sessionId}`,
  questions: (sessionId) => `cbt:q:${sessionId}`,
};

export function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Token perangkat per siswa — mengikat sesi ujian ke perangkat ini. */
export function deviceTokenFor(studentId, create = true) {
  const key = KEYS.device(studentId);
  let token = local.get(key);
  if (!token && create) {
    token = randomToken();
    local.set(key, token);
  }
  return token;
}

export function loadExam(sessionId) {
  return sessionId ? local.get(KEYS.exam(sessionId)) : null;
}

export function saveExam(rec) {
  rec.updatedAt = Date.now();
  return local.set(KEYS.exam(rec.sessionId), rec);
}

/** Semua catatan ujian di perangkat ini yang belum terkonfirmasi tersimpan di server. */
export function listExams() {
  return local.keys('cbt:exam:').map((k) => local.get(k)).filter((r) => r && r.sessionId);
}

/** Dipanggil SETELAH server mengonfirmasi hasil tersimpan. */
export function clearExamData(rec) {
  if (!rec) return;
  local.remove(KEYS.exam(rec.sessionId));
  session.remove(KEYS.questions(rec.sessionId));
  local.remove(KEYS.device(rec.studentId));
  if (local.get(KEYS.current) === rec.sessionId) local.remove(KEYS.current);
}

export function answersArray(rec, total = 40) {
  return Array.from({ length: total }, (_, i) => (rec.answers && rec.answers[i + 1]) || '');
}
