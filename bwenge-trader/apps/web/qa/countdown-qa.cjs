// The candle countdown under the last price: 05:00 down to 00:00 on 5 minutes. Needs the dev server (vite --port 5174).
const { chromium } = require('playwright'); const BASE = process.env.BASE || 'http://127.0.0.1:5174/'; const OUT = process.env.SHOTS || '/tmp'; let bad = 0; const ok = (n, c) => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}`); if (!c) bad = 1; };
const M = { M5: 300_000, M15: 900_000, H1: 3_600_000, H4: 14_400_000, D1: 86_400_000 };
const secs = (t) => { const p = t.trim().split(':').map(Number); return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]; };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1440, height: 860 } }); await ctx.addInitScript(() => { localStorage.setItem('bwenge.mode.v1', 'live'); }); const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.route('**/api/status', (r) => r.fulfill({ json: { live: true } })); await p.route('**/api/alerts/status', (r) => r.fulfill({ json: { ai: false } })); await p.route('**/api/live**', (r) => r.fulfill({ json: { candle: null } }));
  await p.route('**/api/history**', (r) => { const tf = new URL(r.request().url()).searchParams.get('tf'), now = Date.now(); const h = Array.from({ length: 300 }, (_, i) => { const t = Math.floor(now / M[tf]) * M[tf] - (299 - i) * M[tf], base = 2400 + Math.sin(i / 9) * 6; return { time: t, open: base, high: base + 1.2, low: base - 1.2, close: base + (i % 2 ? 0.6 : -0.6) }; }); r.fulfill({ json: { candles: h } }); });
  await p.goto(BASE); const cd = p.getByTestId('countdown'); await cd.waitFor({ state: 'visible', timeout: 15000 });
  const t1 = await cd.innerText(); ok(`it shows a countdown on the chart (${t1})`, /^\d{1,2}:\d{2}(:\d{2})?$/.test(t1.trim()));
  await p.getByRole('button', { name: 'M5', exact: true }).first().click(); await p.waitForTimeout(1200); const a = await cd.innerText(); ok(`on 5 minutes it never shows more than 05:00 (${a})`, secs(a) <= 300 && secs(a) >= 0);
  await p.waitForTimeout(2300); const b2 = await cd.innerText(); ok(`it counts down second by second (${a} -> ${b2})`, secs(a) - secs(b2) >= 1 && secs(a) - secs(b2) <= 4 || secs(b2) > secs(a) + 250);
  const box = await cd.boundingBox(), chart = await p.getByTestId('chart').boundingBox(); ok('it sits on the price scale at the right edge of the chart', box.x + box.width >= chart.x + chart.width - 3 && box.x > chart.x + chart.width * 0.8);
  await p.getByRole('button', { name: 'H1', exact: true }).first().click(); await p.waitForTimeout(1200); const h = await cd.innerText(); ok(`on an hour it never shows more than 59:59 (${h})`, secs(h) <= 3600);
  await p.getByRole('button', { name: 'M5', exact: true }).first().click(); await p.waitForTimeout(800); await p.screenshot({ path: `${OUT}/countdown.png` });
  ok('no page errors', errs.length === 0); if (errs.length) console.log(errs); await b.close(); process.exit(bad);
})();
