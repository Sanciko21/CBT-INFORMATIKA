/**
 * gas-emulator.mjs — Emulator minimal layanan Google Apps Script untuk pengujian lokal.
 *
 * Menjalankan file apps-script/*.gs yang SAMA PERSIS dengan yang di-deploy, di dalam
 * sandbox Node (node:vm), dengan tiruan SpreadsheetApp, CacheService, LockService,
 * PropertiesService, Utilities, ContentService, dan Session.
 *
 * Hanya untuk pengembangan & pengujian. Tidak dipakai di produksi.
 */
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import crypto from 'node:crypto';

const HERE = dirname(fileURLToPath(import.meta.url));
export const GAS_DIR = join(HERE, '..', 'apps-script');
const LOAD_FIRST = ['Config.gs', 'Utils.gs', 'Questions.gs'];

/* ------------------------------------------------------------------ */
/* Spreadsheet tiruan                                                  */
/* ------------------------------------------------------------------ */

const isDateLike = (v) => v && typeof v === 'object' && typeof v.getTime === 'function';

class FakeRange {
  constructor(sheet, row, col, nr = 1, nc = 1) {
    if (row < 1 || col < 1 || nr < 1 || nc < 1) throw new Error(`Range tidak valid (${row},${col},${nr},${nc})`);
    if (row + nr - 1 > sheet.maxRows) throw new Error('Those rows are out of bounds.');
    Object.assign(this, { sheet, row, col, nr, nc });
  }
  getRow() { return this.row; }
  getColumn() { return this.col; }
  getNumRows() { return this.nr; }
  getSheet() { return this.sheet; }
  getValues() {
    const out = [];
    for (let r = 0; r < this.nr; r++) {
      const line = [];
      for (let c = 0; c < this.nc; c++) line.push(this.sheet.cell(this.row + r, this.col + c));
      out.push(line);
    }
    return out;
  }
  getValue() { return this.sheet.cell(this.row, this.col); }
  setValues(values) {
    if (values.length !== this.nr || values.some((l) => l.length !== this.nc)) {
      throw new Error(`Dimensi data (${values.length}x${values[0] && values[0].length}) tidak cocok dengan range (${this.nr}x${this.nc})`);
    }
    values.forEach((line, r) => line.forEach((v, c) => this.sheet.setCell(this.row + r, this.col + c, v)));
    return this;
  }
  setValue(v) { this.sheet.setCell(this.row, this.col, v); return this; }
  clearContent() {
    for (let r = 0; r < this.nr; r++) for (let c = 0; c < this.nc; c++) this.sheet.setCell(this.row + r, this.col + c, '');
    return this;
  }
  setNumberFormat() { return this; }
  setFontWeight() { return this; }
  setBackground() { return this; }
  setFontColor() { return this; }
  createTextFinder(text) { return new FakeTextFinder(this, String(text)); }
}

class FakeTextFinder {
  constructor(range, text) { this.range = range; this.text = text; this.entire = false; this.caseSensitive = false; }
  matchEntireCell(b) { this.entire = !!b; return this; }
  matchCase(b) { this.caseSensitive = !!b; return this; }
  findAll() {
    const { sheet, row, col, nr, nc } = this.range;
    const needle = this.caseSensitive ? this.text : this.text.toLowerCase();
    const out = [];
    for (let r = 0; r < nr; r++) {
      for (let c = 0; c < nc; c++) {
        let v = sheet.cell(row + r, col + c);
        v = isDateLike(v) ? v.toISOString() : String(v);
        if (!this.caseSensitive) v = v.toLowerCase();
        if (this.entire ? v === needle : v.includes(needle)) out.push(new FakeRange(sheet, row + r, col + c));
      }
    }
    return out;
  }
}

class FakeSheet {
  constructor(ss, name, data = [], maxRows = 1000) {
    this.ss = ss;
    this.name = name;
    this.data = data;
    this.maxRows = Math.max(maxRows, data.length);
  }
  getName() { return this.name; }
  getMaxRows() { return this.maxRows; }
  getLastRow() {
    for (let r = this.data.length; r >= 1; r--) {
      const line = this.data[r - 1];
      if (line && line.some((v) => v !== '' && v !== null && v !== undefined)) return r;
    }
    return 0;
  }
  getLastColumn() {
    let max = 0;
    this.data.forEach((line) => {
      if (!line) return;
      for (let c = line.length; c >= 1; c--) {
        if (line[c - 1] !== '' && line[c - 1] !== undefined && line[c - 1] !== null) { max = Math.max(max, c); break; }
      }
    });
    return max;
  }
  cell(r, c) {
    const line = this.data[r - 1];
    const v = line ? line[c - 1] : undefined;
    return v === undefined || v === null ? '' : v;
  }
  setCell(r, c, v) {
    if (r > this.maxRows) throw new Error('Those rows are out of bounds.');
    while (this.data.length < r) this.data.push([]);
    const line = this.data[r - 1];
    while (line.length < c) line.push('');
    line[c - 1] = v === undefined || v === null ? '' : v;
    this.ss.dirty = true;
  }
  getRange(row, col, nr, nc) { return new FakeRange(this, row, col, nr, nc); }
  appendRow(values) {
    const r = this.getLastRow() + 1;
    if (r > this.maxRows) this.maxRows = r + 100;
    values.forEach((v, i) => this.setCell(r, i + 1, v));
    return this;
  }
  insertRowsAfter(_after, n) { this.maxRows += n; return this; }
  setFrozenRows() { return this; }
  autoResizeColumns() { return this; }
}

class FakeSpreadsheet {
  constructor(tz) { this.sheets = new Map(); this.tz = tz; this.dirty = false; }
  getSheetByName(name) { return this.sheets.get(name) || null; }
  insertSheet(name) {
    if (this.sheets.has(name)) throw new Error('Sheet sudah ada: ' + name);
    const sh = new FakeSheet(this, name);
    this.sheets.set(name, sh);
    return sh;
  }
  getSheets() { return [...this.sheets.values()]; }
  deleteSheet(sh) { this.sheets.delete(sh.name); }
  getSpreadsheetTimeZone() { return this.tz; }
  toast() {}
}

/* ------------------------------------------------------------------ */
/* Utilities tiruan                                                    */
/* ------------------------------------------------------------------ */

const toSigned = (buf) => Array.from(buf, (b) => (b > 127 ? b - 256 : b));
const toBuffer = (v) => (typeof v === 'string' ? Buffer.from(v, 'utf8') : Buffer.from(Array.from(v, (b) => b & 0xff)));

function tzParts(ms, tz) {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: +p.year, M: +p.month, d: +p.day, H: +p.hour, m: +p.minute, s: +p.second };
}

function formatDate(date, tz, pattern) {
  const p = tzParts(date.getTime(), tz);
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return pattern.replace(/yyyy|yy|MM|dd|HH|mm|ss|'T'/g, (t) => ({
    yyyy: pad(p.y, 4), yy: pad(p.y % 100), MM: pad(p.M), dd: pad(p.d), HH: pad(p.H), mm: pad(p.m), ss: pad(p.s), "'T'": 'T',
  })[t]);
}

function parseDate(str, tz, pattern, DateCtor) {
  if (pattern !== 'yyyy-MM-dd HH:mm') throw new Error('Pola parseDate belum didukung emulator: ' + pattern);
  const m = String(str).match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/);
  if (!m) throw new Error('Unparseable date: ' + str);
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  let ms = guess;
  for (let i = 0; i < 2; i++) {
    const p = tzParts(ms, tz);
    const asUtc = Date.UTC(p.y, p.M - 1, p.d, p.H, p.m, p.s);
    ms = guess - (asUtc - ms);
  }
  return new DateCtor(ms);
}

/* ------------------------------------------------------------------ */
/* Lingkungan                                                          */
/* ------------------------------------------------------------------ */

export function createGasEnv({ dataFile = null, timezone = 'Asia/Makassar', quiet = false } = {}) {
  const ss = new FakeSpreadsheet(timezone);
  const props = new Map();
  const cache = new Map();
  let clockOffset = 0;

  const cacheGet = (k) => {
    const e = cache.get(k);
    if (!e) return null;
    if (Date.now() + clockOffset > e.exp) { cache.delete(k); return null; }
    return e.v;
  };
  const CacheStore = {
    get: cacheGet,
    put: (k, v, ttl = 600) => {
      if (String(v).length > 100 * 1024) throw new Error('Argument too large: value');
      cache.set(k, { v: String(v), exp: Date.now() + clockOffset + Math.min(ttl, 21600) * 1000 });
    },
    remove: (k) => cache.delete(k),
    removeAll: (keys) => keys.forEach((k) => cache.delete(k)),
    getAll: (keys) => Object.fromEntries(keys.map((k) => [k, cacheGet(k)]).filter(([, v]) => v !== null)),
    putAll: (obj, ttl) => Object.entries(obj).forEach(([k, v]) => CacheStore.put(k, v, ttl)),
  };

  let lockHeld = false;
  const sandbox = {
    console: quiet ? { log() {}, info() {}, warn() {}, error() {} } : console,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ss,
      openById: () => ss,
      flush: () => {},
      getUi: () => { throw new Error('UI tidak tersedia di emulator'); },
    },
    CacheService: { getScriptCache: () => CacheStore },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => { if (lockHeld) return false; lockHeld = true; return true; },
        waitLock: () => { if (lockHeld) throw new Error('Lock timeout'); lockHeld = true; },
        releaseLock: () => { lockHeld = false; },
        hasLock: () => lockHeld,
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (props.has(k) ? props.get(k) : null),
        setProperty: (k, v) => { props.set(k, String(v)); ss.dirty = true; },
        deleteProperty: (k) => { props.delete(k); ss.dirty = true; },
        getProperties: () => Object.fromEntries(props),
      }),
    },
    Session: { getScriptTimeZone: () => timezone },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (s) => ({ content: s, setMimeType() { return this; }, getContent() { return this.content; } }),
    },
  };
  const ctx = vm.createContext(sandbox);

  // Jam yang dapat digeser untuk menguji tenggat waktu.
  vm.runInContext(`
    const __RealDate = Date;
    let __offset = 0;
    class ShiftedDate extends __RealDate {
      constructor(...a) { if (a.length === 0) super(__RealDate.now() + __offset); else super(...a); }
      static now() { return __RealDate.now() + __offset; }
    }
    globalThis.Date = ShiftedDate;
    globalThis.__setClockOffset = (ms) => { __offset = ms; };
  `, ctx);
  const CtxDate = vm.runInContext('Date', ctx);

  sandbox.Utilities = {
    DigestAlgorithm: { SHA_256: 'sha256' },
    Charset: { UTF_8: 'utf8' },
    computeDigest: (alg, value) => toSigned(crypto.createHash(alg).update(toBuffer(value)).digest()),
    computeHmacSha256Signature: (value, key) => toSigned(crypto.createHmac('sha256', toBuffer(key)).update(toBuffer(value)).digest()),
    newBlob: (s) => ({ getBytes: () => toSigned(Buffer.from(String(s), 'utf8')) }),
    getUuid: () => crypto.randomUUID(),
    formatDate: (d, tz, pattern) => formatDate(d, tz, pattern),
    parseDate: (s, tz, pattern) => parseDate(s, tz, pattern, CtxDate),
    sleep: () => {},
  };

  const files = readdirSync(GAS_DIR).filter((f) => f.endsWith('.gs'));
  const ordered = [...LOAD_FIRST.filter((f) => files.includes(f)), ...files.filter((f) => !LOAD_FIRST.includes(f)).sort()];
  const source = ordered.map((f) => `// ==== ${f} ====\n${readFileSync(join(GAS_DIR, f), 'utf8')}`).join('\n');
  vm.runInContext(source, ctx, { filename: 'apps-script.gs' });

  /* Persistensi (dev server) */
  const reviver = (_k, v) => (v && typeof v === 'object' && '$date' in v ? new CtxDate(v.$date) : v);
  if (dataFile && existsSync(dataFile)) {
    const saved = JSON.parse(readFileSync(dataFile, 'utf8'), reviver);
    Object.entries(saved.sheets || {}).forEach(([name, s]) => ss.sheets.set(name, new FakeSheet(ss, name, s.data, s.maxRows)));
    Object.entries(saved.props || {}).forEach(([k, v]) => props.set(k, v));
  }
  const save = () => {
    if (!dataFile || !ss.dirty) return;
    const sheets = {};
    ss.sheets.forEach((sh, name) => { sheets[name] = { maxRows: sh.maxRows, data: sh.data }; });
    const replacer = function (k, v) { const raw = this[k]; return isDateLike(raw) ? { $date: raw.getTime() } : v; };
    writeFileSync(dataFile, JSON.stringify({ sheets, props: Object.fromEntries(props) }, replacer));
    ss.dirty = false;
  };

  const call = (action, payload = {}) => {
    const out = ctx.doPost({ postData: { contents: JSON.stringify({ action, payload }), type: 'text/plain' } });
    lockHeld = false;
    return JSON.parse(out.getContent());
  };

  return {
    ctx, ss, props, cache, call, save, CtxDate,
    run: (code) => vm.runInContext(code, ctx),
    setClockOffset: (ms) => { clockOffset = ms; ctx.__setClockOffset(ms); },
    rawPost: (body) => JSON.parse(ctx.doPost({ postData: { contents: body } }).getContent()),
  };
}

/** Memuat CSV DATA_SISWA (ID_SISWA,NO_ABSEN,KELAS,NAMA) ke sheet DATA_SISWA. */
export function loadStudentsCsv(env, csvText) {
  const lines = csvText.replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  const header = lines.shift().split(',');
  if (header.join(',') !== 'ID_SISWA,NO_ABSEN,KELAS,NAMA') throw new Error('Header CSV tidak sesuai');
  const rows = lines.map((l) => {
    const [id, no, kelas, ...nama] = l.split(',');
    return [id, Number(no), kelas, nama.join(',')];
  });
  const sh = env.ss.getSheetByName('DATA_SISWA');
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 4).clearContent();
  if (rows.length + 1 > sh.maxRows) sh.maxRows = rows.length + 100;
  sh.getRange(2, 1, rows.length, 4).setValues(rows);
  env.run('clearAppCaches_()');
  return rows.length;
}
