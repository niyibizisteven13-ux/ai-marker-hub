// The 1-minute timeframe: offered on live data, loads its own candles, counts down from 01:00, and is not offered on demo data. Mocked API. Needs the dev server (vite --port 5174).
const { chromium } = require('playwright'); const BASE = process.env.BASE || 'http://127.0.0.1:5174/'; let bad = 0; const ok = (n, c) => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}`); if (!c) bad = 1; };
const M = { M1: 60_000, M5: 300_000, M15: 900_000, H1: 3_600_000, H4: 14_400_000, D1: 86_400_000 };
const secs = (t) => { const p = t.trim().split(':').map(Number); return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]; };
(async () => {
  const b = await chromium.launch(); const errs = [];
  const live = await (await b.newContext({ viewport: { width: 1440, height: 860 } })); await live.addInitScript(() => { localStorage.setItem('bwenge.mode.v1', 'live'); }); const p = await live.newPage(); p.on('pageerror', (e) => errs.push(e.message)); const asked = [];
  await p.route('**/api/status', (r) => r.fulfill({ json: { live: true } })); await p.route('**/api/alerts/status', (r) => r.fulfill({ json: { ai: false } })); await p.route('**/api/live**', (r) => r.fulfill({ json: { candle: null } }));
  await p.route('**/api/history**', (r) => { const tf = new URL(r.request().url()).searchParams.get('tf'); asked.push(tf); const now = Date.now(); r.fulfill({ json: { candles: Array.from({ length: 300 }, (_, i) => { const t = Math.floor(now / M[tf]) * M[tf] - (299 - i) * M[tf], base = 2400 + Math.sin(i / 9) * 4; return { time: t, open: base, high: base + 0.8, low: base - 0.8, close: base + (i % 2 ? 0.4 : -0.4) }; }) } }); });
  await p.goto(BASE); await p.getByTestId('countdown').waitFor({ timeout: 15000 }); const m1 = p.getByRole('button', { name: 'M1', exact: true }).first();
  ok('M1 is offered next to the other timeframes on live data', (await m1.count()) === 1); ok('it is not fetched until chosen', !asked.includes('M1'));
  await m1.click(); await p.waitForTimeout(1500); ok('choosing it loads 1-minute candles', asked.includes('M1')); const t = await p.getByTestId('countdown').innerText(); ok(`its countdown runs inside one minute (${t})`, secs(t) >= 0 && secs(t) <= 60);
  await p.waitForTimeout(2300); const t2 = await p.getByTestId('countdown').innerText(); ok(`and counts down (${t} -> ${t2})`, secs(t) - secs(t2) >= 1 || secs(t2) > secs(t) + 50);
  ok('the chart has candles', (await p.getByTestId('chart').boundingBox()).height > 200);
  const demo = await (await b.newContext({ viewport: { width: 1440, height: 860 } })).newPage(); demo.on('pageerror', (e) => errs.push(e.message)); await demo.route('**/api/alerts/status', (r) => r.fulfill({ json: { ai: false } })); await demo.goto(BASE); await demo.waitForTimeout(1500);
  ok('demo data does not offer M1 (it is built from 5-minute candles)', (await demo.getByRole('button', { name: 'M1', exact: true }).count()) === 0);
  ok('no page errors', errs.length === 0); if (errs.length) console.log(errs); await b.close(); process.exit(bad);
})();
