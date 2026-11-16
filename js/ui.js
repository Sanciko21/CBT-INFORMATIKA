/**
 * ui.js — Utilitas antarmuka bersama: seleksi DOM, escape HTML, toast, dialog, format waktu.
 */
import { renderIcons, iconSvg } from './icons.js';
import { CONFIG } from './config.js';

export { renderIcons, iconSvg };

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
}

/** Teks soal: escape HTML lalu ubah **tebal** menjadi <strong> dan *miring* menjadi <em>. */
export function richText(value) {
  return esc(value)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>');
}

/* ------------------------------------------------------------------ */
/* Toast                                                               */
/* ------------------------------------------------------------------ */

let stack;
export function toast(message, type = 'info', ms = 4500) {
  if (!stack) {
    stack = document.createElement('div');
    stack.className = 'toast-stack';
    stack.setAttribute('role', 'status');
    stack.setAttribute('aria-live', 'polite');
    document.body.appendChild(stack);
  }
  const icons = { info: 'info', success: 'circle-check', error: 'circle-alert', warn: 'triangle-alert' };
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.innerHTML = `${iconSvg(icons[type] || 'info')}<div>${esc(message)}</div>`;
  stack.appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity .3s, transform .3s';
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    setTimeout(() => el.remove(), 320);
  }, ms);
}

/* ------------------------------------------------------------------ */
/* Dialog                                                              */
/* ------------------------------------------------------------------ */

/**
 * Dialog konfirmasi. Mengembalikan Promise<boolean>.
 * @param {{title:string, html?:string, message?:string, confirmText?:string, cancelText?:string, tone?:'primary'|'danger', icon?:string}} o
 */
export function confirmDialog(o) {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    const tone = o.tone === 'danger' ? 'btn-danger' : 'btn-primary';
    back.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="dlgTitle">
        <div class="modal-title" id="dlgTitle">${o.icon ? iconSvg(o.icon) : ''}<span>${esc(o.title)}</span></div>
        <div class="modal-body">${o.html ?? esc(o.message ?? '')}</div>
        <div class="modal-actions">
          ${o.cancelText === null ? '' : `<button type="button" class="btn btn-ghost" data-act="no">${esc(o.cancelText || 'Batal')}</button>`}
          <button type="button" class="btn ${tone}" data-act="yes">${esc(o.confirmText || 'Ya, lanjutkan')}</button>
        </div>
      </div>`;
    const done = (v) => {
      back.remove();
      document.removeEventListener('keydown', onKey);
      resolve(v);
    };
    const onKey = (e) => { if (e.key === 'Escape' && o.cancelText !== null) done(false); };
    back.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act) done(act === 'yes');
      else if (e.target === back && o.cancelText !== null) done(false);
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(back);
    back.querySelector('[data-act="yes"]').focus();
  });
}

/* ------------------------------------------------------------------ */
/* Tombol sibuk                                                        */
/* ------------------------------------------------------------------ */

export function setBusy(btn, busy, label) {
  if (!btn) return;
  if (busy) {
    if (!btn.dataset.label) btn.dataset.label = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner"></span><span>${esc(label || 'Memproses…')}</span>`;
  } else {
    btn.disabled = false;
    if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
    delete btn.dataset.label;
  }
}

/* ------------------------------------------------------------------ */
/* Format waktu (zona waktu sekolah)                                   */
/* ------------------------------------------------------------------ */

let tz = CONFIG.SCHOOL_TIMEZONE;
export function setTimezone(value) { if (value) tz = value; }

function fmt(ms, options) {
  if (!ms) return '—';
  try {
    return new Intl.DateTimeFormat('id-ID', { timeZone: tz, ...options }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString('id-ID');
  }
}

export const fmtDateLong = (ms) => fmt(ms, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const fmtDate = (ms) => fmt(ms, { day: '2-digit', month: 'short', year: 'numeric' });
export const fmtTime = (ms) => fmt(ms, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).replace('.', ':');
export const fmtTimeSec = (ms) => fmt(ms, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).replace(/\./g, ':');
export const fmtDateTime = (ms) => (ms ? `${fmtDate(ms)} ${fmtTime(ms)}` : '—');

/** 'yyyy-MM-dd' → 'Senin, 16 Nov 2026' tanpa pergeseran zona waktu. */
export function fmtIsoDate(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12));
  return new Intl.DateTimeFormat('id-ID', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' }).format(d);
}

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}
