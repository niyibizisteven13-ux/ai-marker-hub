// What the AI drew stays on the chart after a reload, per market, until cleared. Mocked API. Needs the dev server (vite --port 5174).
const { chromium } = require('playwright'); const BASE = process.env.BASE || 'http://127.0.0.1:5174/'; let bad = 0; const ok = (n, c) => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}`); if (!c) bad = 1; };
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1440, height: 860 } })).newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.route('**/api/alerts/status', (r) => r.fulfill({ json: { ai: true } })); await p.route('**/api/agent/runs*', (r) => r.fulfill({ json: { runs: [] } }));
  await p.route('**/api/ai/agent', (r) => r.fulfill({ json: { answer: 'Drew the zone to wait for.', unverified: [], steps: ['Read the market', 'Drew 1 mark'], drawings: [{ type: 'zone', id: 'ai-z1', kind: 'demand', side: 'bull', timeframe: 'M15', from: 1, to: null, high: 2398, low: 2395, label: 'Wait for entry' }] } }));
  await p.goto(BASE); await p.getByRole('tab', { name: 'Ask AI' }).click(); await p.getByLabel('Ask the AI analyst').fill('draw zones'); await p.keyboard.press('Enter'); await p.locator('.layerbar').waitFor();
  ok('the AI layer appears after it draws', true);
  await p.reload(); await p.locator('.layerbar').waitFor({ timeout: 8000 }).then(() => ok('the drawings are still there after a reload', true), () => ok('the drawings are still there after a reload', false));
  await p.getByRole('button', { name: 'Bitcoin' }).click(); await p.waitForTimeout(800); ok('another market does not show them', (await p.locator('.layerbar').count()) === 0);
  await p.getByRole('button', { name: 'Gold' }).first().click().catch(async () => { await p.getByRole('button', { name: /XAU/ }).first().click(); }); await p.waitForTimeout(800); ok('switching back shows them again', (await p.locator('.layerbar').count()) === 1);
  await p.getByRole('button', { name: 'Clear AI layer' }).click(); await p.reload(); await p.waitForTimeout(1500); ok('clearing removes them for good', (await p.locator('.layerbar').count()) === 0);
  ok('no page errors', errs.length === 0); if (errs.length) console.log(errs); await b.close(); process.exit(bad);
})();
