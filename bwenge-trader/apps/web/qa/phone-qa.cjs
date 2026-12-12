// The phone layout in a real (emulated) phone browser. Needs the dev server (vite --port 5174).
const { chromium, devices } = require('playwright'); const BASE = process.env.BASE || 'http://127.0.0.1:5174/'; const OUT = process.env.SHOTS || '/tmp'; let bad = 0; const ok = (n, c, x = '') => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}${x ? ' ' + x : ''}`); if (!c) bad++; };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['iPhone 14'] }); const p = await ctx.newPage(); await p.addInitScript(() => localStorage.setItem('bwenge.skin', 'bwenge')); await p.addInitScript(() => localStorage.setItem('bwenge.agentmode', '0')); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.route('**/api/alerts/status', (r) => r.fulfill({ json: { ai: true } })); await p.route('**/api/me', (r) => r.fulfill({ json: { owner: false, email: 'a@b.co', credits: { plan: 'Pro', wallet: 0, dayUsed: 25, dayLimit: 475 } } }));
  await p.route('**/api/ai/chat', (r) => r.fulfill({ json: { answer: 'Gold is range-bound. **Wait** for a break of 2412.', unverified: [] } }));
  await p.goto(BASE); await p.waitForTimeout(1500); const vh = p.viewportSize().height;
  const chart = await p.locator('.chartwrap').boundingBox(); ok('the chart takes most of the screen', chart.height > vh * 0.5, `${Math.round(chart.height)} of ${vh}`);
  ok('no page scrolling and no sideways overflow', await p.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 2 && document.documentElement.scrollWidth <= window.innerWidth + 1));
  const side = await p.locator('.side').boundingBox(); ok('the panel sheet starts closed (off screen)', side.y >= vh - 70);
  await p.screenshot({ path: `${OUT}/phone-chart.png` });
  await p.getByRole('button', { name: 'Chat', exact: true }).click(); await p.waitForTimeout(500); await p.getByTestId('ask').waitFor();
  const open = await p.locator('.side').boundingBox(); ok('Chat opens a sheet over the chart', open.y < vh * 0.6 && open.y + open.height <= vh, `${Math.round(open.y)}..${Math.round(open.y + open.height)}`);
  await p.getByLabel('Ask the AI analyst').fill('range?'); await p.getByLabel('Send').click(); await p.locator('.msg.assistant').first().waitFor();
  const comp = await p.locator('.composer').boundingBox(); ok('the composer stays visible above the bar', comp.y + comp.height <= vh - 55);
  await p.screenshot({ path: `${OUT}/phone-chat.png` });
  await p.getByRole('button', { name: 'Chart', exact: true }).click(); await p.waitForTimeout(500); ok('Chart closes the sheet', (await p.locator('.side').boundingBox()).y >= vh - 70);
  await p.getByRole('button', { name: 'More', exact: true }).click(); await p.waitForTimeout(400); await p.getByRole('button', { name: /Backtest/ }).click(); await p.getByTestId('backtest').waitFor(); ok('More leads to Backtest', true);
  await p.screenshot({ path: `${OUT}/phone-more.png` });
  await p.getByRole('button', { name: 'Signal', exact: true }).click(); await p.waitForTimeout(400); ok('Signal shows the signal panel', (await p.locator('.panel').innerText()).length > 10);
  await p.screenshot({ path: `${OUT}/phone-signal.png` }); ok('no page errors', errs.length === 0, errs.join()); await b.close(); process.exit(bad ? 1 : 0);
})();
