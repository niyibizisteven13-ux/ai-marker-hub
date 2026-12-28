import { build } from 'esbuild';
import { rmSync } from 'node:fs';
rmSync(new URL('./dist', import.meta.url), { recursive: true, force: true });
await build({ entryPoints: ['src/btWorker.ts'], outfile: 'dist/btWorker.mjs', bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'info' });
await build({ entryPoints: ['src/ifaWorker.ts'], outfile: 'dist/ifaWorker.mjs', bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'info' });
await build({ entryPoints: ['src/evalcli.ts'], outfile: 'dist/eval.mjs', bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'info', external: ['web-push', 'nodemailer', '@resvg/resvg-js'], banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } });
await build({ entryPoints: ['src/mailtest.ts'], outfile: 'dist/mailtest.mjs', bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'info', external: ['web-push', 'nodemailer', '@resvg/resvg-js'], banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } });
await build({ entryPoints: ['src/index.ts'], outfile: 'dist/server.mjs', bundle: true, platform: 'node', format: 'esm', target: 'node20', minify: false, sourcemap: false, legalComments: 'none', logLevel: 'info', external: ['web-push', 'nodemailer', '@resvg/resvg-js'], banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } });
