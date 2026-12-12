// The AI agent card on the chart, with a mocked API. Needs the dev server (vite --port 5174).
const { chromium } = require('playwright'); const BASE = process.env.BASE || 'http://127.0.0.1:5174/'; const OUT = process.env.SHOTS || '/tmp'; let bad = 0; const ok = (n, c) => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}`); if (!c) bad++; };
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1440, height: 860 } })).newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); let n = 0;
  await p.route('**/api/alerts/status', (r) => r.fulfill({ json: { ai: true } }));
  await p.route('**/api/me', (r) => r.fulfill({ json: { owner: false, email: 'a@b.co', credits: { plan: 'Pro', wallet: 0, dayUsed: 10, dayLimit: 400 } } }));
  await p.route('**/api/ai/analyse', (r) => { n++; r.fulfill({ json: n === 1 ? { verdict: 'wait', marketClosed: true, headline: 'Market closed', answer: 'Gold is closed. It reopens in 9h 40m.' } : { verdict: 'sell', headline: 'Rejection at supply', answer: 'Trend and zone agree.', signalId: 'nope', credits: 3 } }); });
  await p.goto(BASE); await p.getByRole('button', { name: /Analyse/ }).waitFor();
  const box = await p.locator('.agent').boundingBox(), chart = await p.locator('.chartwrap').boundingBox(); ok('the button sits inside the chart area', box.x >= chart.x && box.y >= chart.y && box.y < chart.y + 60);
  await p.getByRole('button', { name: /Analyse/ }).click(); await p.locator('.agent.card.closed').waitFor();
  ok('a closed market is shown as CLOSED, with the reopening time', (await p.locator('.agent').innerText()).includes('CLOSED') && (await p.locator('.agent').innerText()).includes('reopens in'));
  await p.screenshot({ path: `${OUT}/agent-closed.png` }); await p.getByRole('button', { name: /Again/ }).click(); await p.locator('.agent.card.sell').waitFor();
  ok('a sell call shows SELL and what it cost', (await p.locator('.agent').innerText()).includes('SELL') && (await p.locator('.agent .spent').innerText()).includes('3'));
  ok('the levels are never taken from the AI: no level row for a signal the chart does not have', (await p.locator('.agentlv').count()) === 0);
  await p.getByRole('button', { name: /Auto/ }).click(); ok('auto is remembered', (await p.evaluate(() => localStorage.getItem('bwenge.agent.auto'))) === '1');
  await p.screenshot({ path: `${OUT}/agent-sell.png` }); await p.getByLabel('Close').first().click(); ok('it can be dismissed', (await p.locator('.agent.card').count()) === 0);
  ok('no page errors', errs.length === 0, errs.join()); await b.close(); process.exit(bad ? 1 : 0);
})();
