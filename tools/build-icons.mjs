/**
 * build-icons.mjs — Membuat js/icons.js berisi HANYA ikon Lucide yang dipakai aplikasi.
 *
 * Pemakaian (sekali, bila menambah ikon baru):
 *   npm pack lucide@1.61.0 && tar -xzf lucide-1.61.0.tgz
 *   node tools/build-icons.mjs ./package
 *
 * Skrip memindai semua .html/.js untuk atribut data-lucide="nama" dan string 'nama-ikon',
 * lalu mencocokkannya dengan daftar ikon Lucide.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = resolve(process.argv[2] || '');
const iconsDir = join(pkg, 'dist', 'esm', 'icons');
const version = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')).version;
const available = new Set(readdirSync(iconsDir).filter((f) => f.endsWith('.mjs')).map((f) => f.replace(/\.mjs$/, '')));

const sources = [];
const walk = (dir) => {
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'tools', 'tests', 'apps-script', '.git', 'assets'].includes(f.name)) continue;
    const p = join(dir, f.name);
    if (f.isDirectory()) walk(p);
    else if (/\.(html|js)$/.test(f.name) && f.name !== 'icons.js') sources.push(readFileSync(p, 'utf8'));
  }
};
walk(ROOT);

const wanted = new Set();
const text = sources.join('\n');
for (const m of text.matchAll(/data-lucide="([a-z0-9-]+)"/g)) wanted.add(m[1]);
for (const m of text.matchAll(/['"]([a-z][a-z0-9]*(?:-[a-z0-9]+)*)['"]/g)) if (available.has(m[1])) wanted.add(m[1]);

const missing = [...text.matchAll(/data-lucide="([a-z0-9-]+)"/g)].map((m) => m[1]).filter((n) => !available.has(n));
if (missing.length) {
  console.error('Ikon tidak ditemukan di Lucide:', [...new Set(missing)].join(', '));
  process.exit(1);
}

const icons = {};
for (const name of [...wanted].filter((n) => available.has(n)).sort()) {
  const mod = await import(pathToFileURL(join(iconsDir, `${name}.mjs`)).href);
  icons[name] = mod.default;
}

const out = `/**
 * icons.js — Subset ikon Lucide v${version} (ISC License, https://lucide.dev).
 * DIBUAT OTOMATIS oleh tools/build-icons.mjs — jangan diedit manual.
 * Pemakaian: <i data-lucide="nama-ikon"></i> lalu renderIcons(root), atau iconSvg('nama-ikon').
 */
const ICONS = ${JSON.stringify(icons)};

const ATTRS = 'xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
const attr = (o) => Object.entries(o).map(([k, v]) => \`\${k}="\${String(v).replace(/"/g, '&quot;')}"\`).join(' ');

export function iconSvg(name, cls = '') {
  const nodes = ICONS[name];
  if (!nodes) return '';
  const inner = nodes.map(([tag, a]) => \`<\${tag} \${attr(a)}/>\`).join('');
  return \`<svg \${ATTRS} class="lucide lucide-\${name}\${cls ? \` \${cls}\` : ''}">\${inner}</svg>\`;
}

export function renderIcons(root = document) {
  root.querySelectorAll('i[data-lucide]').forEach((el) => {
    const svg = iconSvg(el.getAttribute('data-lucide'), el.className);
    if (svg) el.outerHTML = svg;
  });
}
`;
writeFileSync(join(ROOT, 'js', 'icons.js'), out);
console.log(`js/icons.js dibuat: ${Object.keys(icons).length} ikon (Lucide v${version}).`);
