import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const root = 'dist/web';
const manifest = JSON.parse(fs.readFileSync(path.join(root, '.vite/manifest.json'), 'utf8'));
const entry = Object.keys(manifest).find(key => manifest[key].isEntry && key === 'index.html');
if (!entry) throw new Error('Missing main HTML entry in Vite manifest');
const visited = new Set();
const js = new Set();
const css = new Set();
function visit(key) {
  if (visited.has(key)) return;
  visited.add(key);
  const chunk = manifest[key];
  if (!chunk) throw new Error('Missing manifest chunk: ' + key);
  if (/\.m?js$/.test(chunk.file)) js.add(chunk.file);
  if (/\.css$/.test(chunk.file)) css.add(chunk.file);
  for (const file of chunk.css ?? []) css.add(file);
  for (const dep of chunk.imports ?? []) visit(dep);
}
visit(entry);
function bytes(files) {
  return [...files].reduce((total, file) => total + gzipSync(fs.readFileSync(path.join(root, file))).length, 0);
}
const actual = { js: bytes(js), css: bytes(css) };
const budgets = { js: Number(process.env.BWENGE_JS_BUDGET_KIB ?? 300) * 1024, css: Number(process.env.BWENGE_CSS_BUDGET_KIB ?? 65) * 1024 };
for (const key of ['js', 'css']) {
  console.log(key.toUpperCase() + ': ' + (actual[key] / 1024).toFixed(1) + ' KiB gzip; budget ' + budgets[key] / 1024 + ' KiB');
  if (!Number.isFinite(budgets[key]) || budgets[key] <= 0 || actual[key] > budgets[key]) process.exitCode = 1;
}
console.log('Static initial JS:', [...js].join(', '));
console.log('Static initial CSS:', [...css].join(', '));
