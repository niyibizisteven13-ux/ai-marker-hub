// A fired alert shows as a banner on the page (so you are told even when email is not set up). Mocked API. Needs the dev server (vite --port 5174).
const { chromium } = require('playwright'); const BASE = process.env.BASE || 'http://127.0.0.1:5174/'; let bad = 0; const ok = (n, c) => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}`); if (!c) bad = 1; };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1440, height: 860 } }); await ctx.addInitScript(() => { if (localStorage.getItem('bwenge.alerts.seen') === null) localStorage.setItem('bwenge.alerts.seen', String(Date.now() - 60_000)); }); const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.route('**/api/alerts/status', (r) => r.fulfill({ json: { ai: true } }));
  const FIRED = Date.now() - 5000;
  await p.route('**/api/watches', (r) => r.fulfill({ json: { active: [], recent: [{ id: 'w1', symbol: 'BTCUSD', text: 'BTCUSD trades above 47896.77', status: 'fired', firedAt: FIRED, firedPrice: 47901.2 }, { id: 'w0', symbol: 'XAUUSD', text: 'old one', status: 'fired', firedAt: Date.now() - 3_600_000, firedPrice: 2400 }, { id: 'w2', symbol: 'BTCUSD', text: 'gone', status: 'expired' }] } }));
  await p.goto(BASE); const t = p.getByTestId('alert-toasts'); await t.waitFor({ timeout: 8000 }); const txt = await t.innerText();
  ok('a fired alert shows on the page with its level and the price', txt.includes('BTCUSD trades above 47896.77') && txt.includes('47901.2')); ok('older and expired alerts do not', !txt.includes('old one') && !txt.includes('gone'));
  await p.getByRole('button', { name: 'Dismiss alert' }).click(); await p.waitForTimeout(300); ok('it can be dismissed', (await p.getByTestId('alert-toasts').count()) === 0);
  await p.reload(); await p.waitForTimeout(2500); ok('and does not come back after a reload', (await p.getByTestId('alert-toasts').count()) === 0);
  ok('no page errors', errs.length === 0); await b.close(); process.exit(bad);
})();
