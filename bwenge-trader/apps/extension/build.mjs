// Bundles the extension into dist/: load that folder in chrome://extensions (Developer mode, Load unpacked).
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(fileURLToPath(import.meta.url)), dist = join(root, 'dist');
rmSync(dist, { recursive: true, force: true }); mkdirSync(dist, { recursive: true });
const common = { bundle: true, minify: true, define: { 'process.env.NODE_ENV': '"production"' }, sourcemap: false, target: 'chrome116', jsx: 'automatic', loader: { '.css': 'text' }, logLevel: 'info', legalComments: 'none' };
await build({ ...common, entryPoints: { background: 'src/background.ts' }, outdir: dist, format: 'esm' });
await build({ ...common, entryPoints: { content: 'src/content.tsx' }, outdir: dist, format: 'iife' });
await build({ ...common, entryPoints: { sidepanel: 'src/sidepanel.tsx', options: 'src/options.tsx' }, outdir: dist, format: 'esm', loader: { '.css': 'css' } });
cpSync(join(root, 'public'), dist, { recursive: true });
const m = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8')); writeFileSync(join(dist, 'manifest.json'), JSON.stringify(m, null, 2));
console.log('Built', dist);
