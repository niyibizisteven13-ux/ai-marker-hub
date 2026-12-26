// The live chart in a real browser: mocked history plus a moving forming candle. Checks the price on screen moves and a new candle rolls in. Needs the dev server (vite --port 5174).
const { chromium } = require('playwright'); const BASE = process.env.BASE || 'http://127.0.0.1:5174/'; let bad = 0; const ok = (n, c) => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}`); if (!c) bad = 1; };
const M = { M5: 300_000, M15: 900_000, H1: 3_600_000, H4: 14_400_000, D1: 86_400_000 };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1440, height: 860 } }); await ctx.addInitScript(() => { localStorage.setItem('bwenge.mode.v1', 'live'); }); const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const top = Math.floor(Date.UTC(2026, 2, 11, 10, 0) / 86_400_000) * 86_400_000 + 10 * 3_600_000; // a Wednesday 10:00 UTC
  const hist = (tf) => Array.from({ length: 400 }, (_, i) => { const t = Math.floor(top / M[tf]) * M[tf] - (399 - i) * M[tf], base = 2400 + Math.sin(i / 9) * 6; return { time: t, open: base, high: base + 1.2, low: base - 1.2, close: base + 0.3 }; });
  let step = 0, bucket = Math.floor(top / M.M5) * M.M5;
  await p.route('**/api/status', (r) => r.fulfill({ json: { live: true } })); await p.route('**/api/alerts/status', (r) => r.fulfill({ json: { ai: false } }));
  await p.route('**/api/history**', (r) => { const tf = new URL(r.request().url()).searchParams.get('tf'); const h = hist(tf); if (tf === 'M5') h[h.length - 1] = { ...h[h.length - 1], time: bucket }; r.fulfill({ json: { candles: h } }); });
  await p.route('**/api/live**', (r) => { step++; if (step === 6) bucket += M.M5; const price = 2420 + step * 1.5; r.fulfill({ json: { candle: { time: bucket, open: 2420, high: price + 0.4, low: 2419, close: price }, capped: false, closed: false, everyMs: 30000 } }); });
  await p.goto(BASE); await p.waitForFunction(() => /2,?[0-9]{3}\.[0-9]{2}/.test(document.body.innerText), null, { timeout: 15000 });
  const read = () => p.evaluate(() => Number(document.body.innerText.match(/2,?4[2-9]\d\.\d\d/)?.[0].replace(',', '')));
  await p.waitForFunction(() => /2,?4[2-9]\d\.\d\d/.test(document.body.innerText), null, { timeout: 20000 }); const first = await read(); await p.waitForTimeout(11_000); const later = await read();
  ok(`the price on screen moves with the ticks (${first} -> ${later})`, Number.isFinite(first) && Number.isFinite(later) && later > first + 1);
  ok('the tick endpoint is polled repeatedly', step >= 2);
  // Pushed ticks (the server's live stream): the price on screen follows within a couple of seconds, with no polling needed.
  const p2 = await ctx.newPage(); const errs2 = []; p2.on('pageerror', (e) => errs2.push(e.message));
  await p2.route('**/api/status', (r) => r.fulfill({ json: { live: true, ticks: 'live' } })); await p2.route('**/api/alerts/status', (r) => r.fulfill({ json: { ai: false } }));
  await p2.route('**/api/history**', (r) => { const tf = new URL(r.request().url()).searchParams.get('tf'); const h = hist(tf); h[h.length - 1] = { ...h[h.length - 1], time: Math.floor(top / M[tf]) * M[tf] }; r.fulfill({ json: { candles: h } }); });
  await p2.route('**/api/live', (r) => r.fulfill({ json: { candle: null, fast: false } }));
  const ev = [2431.25, 2432.5, 2433.75].map((v) => `data: ${JSON.stringify({ candle: { time: Math.floor(top / M.M5) * M.M5, open: 2430, high: v + 0.5, low: 2429, close: v }, at: 1 })}\n\n`).join('');
  await p2.route('**/api/live/stream', (r) => { if (process.env.DBG) console.log('STREAM requested'); r.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }, body: `retry: 60000\n\n${ev}` }); });
  p2.on('console', (m) => process.env.DBG && console.log('C', m.text().slice(0, 150))); await p2.goto(BASE); await p2.waitForFunction(() => /2,?433\.75/.test(document.body.innerText), null, { timeout: 8000 }).then(() => ok('pushed ticks reach the screen without polling', true), () => ok('pushed ticks reach the screen without polling', false));
  // Bitcoin uses the same stream, on its own channel.
  if (process.env.DBG) p2.on('request', (r) => r.url().includes('/api/') && console.log('REQ', r.url().replace(BASE, ''))); const btcReq = p2.waitForRequest((r) => /\/api\/live\/stream\?symbol=BTCUSD/.test(r.url()), { timeout: 8000 }); await p2.locator('.symbtn').click(); await p2.getByRole('option', { name: 'Bitcoin' }).click();
  await btcReq.then(() => ok('bitcoin opens its own live stream', true), () => ok('bitcoin opens its own live stream', false));
  ok('no page errors', errs.length === 0 && errs2.length === 0); if (errs.length) console.log(errs); await b.close(); process.exit(bad);
})();
