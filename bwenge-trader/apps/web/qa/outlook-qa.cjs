// The Outlook card on the Signal tab, with a mocked API. Needs the dev server (vite --port 5174).
const { chromium } = require('playwright'); const BASE = process.env.BASE || 'http://127.0.0.1:5174/'; let bad = 0; const ok = (n, c) => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}`); if (!c) bad = 1; };
const q = (v) => ({ verdict: v, auc: 0.52, testSize: 800, text: 'x' });
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1440, height: 860 } })).newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.route('**/api/alerts/status', (r) => r.fulfill({ json: { ai: true } }));
  await p.route('**/api/outlook', (r) => r.fulfill({ json: { outlook: { buy: { chance: 0.47, expectedR: 0.1, base: 0.41 }, sell: { chance: 0.36, expectedR: -0.2, base: 0.41 }, lean: 'buy', quality: { buy: q('useful'), sell: q('weak') }, asOf: Date.now(), moves: 9000 } } }));
  await p.goto(BASE); await p.getByTestId('outlook').waitFor(); const t = await p.getByTestId('outlook').innerText();
  ok('shows both chances and the lean', t.includes('47%') && t.includes('36%') && /leans buy/i.test(t));
  ok('says the model beat guessing when it did', /beat guessing/i.test(t));
  await p.unroute('**/api/outlook'); await p.route('**/api/outlook', (r) => r.fulfill({ json: { outlook: { buy: { chance: 0.42, expectedR: 0, base: 0.41 }, sell: { chance: 0.4, expectedR: 0, base: 0.41 }, lean: 'none', quality: { buy: q('weak'), sell: q('weak') }, asOf: Date.now(), moves: 9000 } } }));
  await p.reload(); await p.getByTestId('outlook').waitFor(); const w = await p.getByTestId('outlook').innerText(); ok('says no edge and warns when the model is weak', /no edge/i.test(w) && /do not lean on it/i.test(w));
  // Bitcoin gets its own outlook (the card asks for it by market).
  const asked = []; await p.unroute('**/api/outlook'); await p.route('**/api/outlook**', (r) => { asked.push(new URL(r.request().url()).searchParams.get('symbol')); r.fulfill({ json: { outlook: { buy: { chance: 0.44, expectedR: 0, base: 0.41 }, sell: { chance: 0.43, expectedR: 0, base: 0.41 }, lean: 'none', quality: { buy: q('weak'), sell: q('weak') }, asOf: Date.now(), moves: 9000 } } }); });
  await p.locator('.symbtn').click(); await p.getByRole('option', { name: 'Bitcoin' }).click(); await p.waitForTimeout(1500); ok('switching to Bitcoin asks for the Bitcoin outlook', asked.includes('BTCUSD') && (await p.getByTestId('outlook').count()) === 1);
  ok('no page errors', errs.length === 0); await b.close(); process.exit(bad);
})();
