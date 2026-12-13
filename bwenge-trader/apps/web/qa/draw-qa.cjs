// Typed drawing commands appear at once (no model, no credits); the agent's new shapes and view changes work. Mocked API. Needs the dev server (vite --port 5174).
const { chromium } = require('playwright'); const BASE = process.env.BASE || 'http://127.0.0.1:5174/'; const OUT = process.env.SHOTS || '/tmp'; let bad = 0; const ok = (n, c) => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}`); if (!c) bad = 1; };
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1440, height: 860 } })).newPage(); const errs = []; let agentCalls = 0; p.on('pageerror', (e) => errs.push(e.message));
  await p.route('**/api/alerts/status', (r) => r.fulfill({ json: { ai: true } })); await p.route('**/api/agent/runs*', (r) => r.fulfill({ json: { runs: [] } }));
  await p.route('**/api/ai/agent', (r) => { agentCalls++; const now = Date.now(); r.fulfill({ json: { answer: 'Drew a rising floor, a Fibonacci and switched to the hourly chart.', unverified: [], steps: ['Read the market', 'Drew 4 marks', 'Changed the view'], ui: { timeframe: 'H1', chartMode: 'full' }, drawings: [
    { type: 'trend', id: 'ai-x-t0', timeframe: 'M15', t1: now - 40 * 900000, p1: 2395, t2: now - 3 * 900000, p2: 2400, extend: true, label: 'Floor' }, { type: 'fib', id: 'ai-x-f1', timeframe: 'M15', t1: now - 60 * 900000, p1: 2390, t2: now - 5 * 900000, p2: 2410, label: '' },
    { type: 'vline', id: 'ai-x-v2', timeframe: 'M15', time: now - 12 * 900000, label: 'Open' }, { type: 'note', id: 'ai-x-n3', timeframe: 'M15', time: now - 2 * 900000, price: 2405, text: 'Wait for a close above' }] } }); });
  await p.goto(BASE); await p.getByRole('tab', { name: 'Ask AI' }).click(); await p.getByTestId('ask').waitFor(); await p.waitForTimeout(800);
  const send = async (t) => { await p.getByLabel('Ask the AI analyst').fill(t); await p.keyboard.press('Enter'); };
  await send('draw a line at 2,401'); await p.locator('.layerbar').waitFor({ timeout: 3000 }); ok('a typed line command draws at once', true); await p.waitForFunction(() => /Drew a line at 2,401\.00/.test(document.body.innerText), null, { timeout: 3000 }).then(() => ok('and says what it drew', true), () => ok('and says what it drew', false));
  ok('with no call to the model', agentCalls === 0);
  await send('draw a zone from 2395 to 2398'); await send('draw a trend line from 2390 to 2400 over 30 bars'); await send('draw fibonacci from 2385 to 2410'); await p.waitForTimeout(1200); ok('zones, trend lines and Fibonacci also draw with no model call', agentCalls === 0 && (await p.locator('.msg.assistant').count()) >= 4);
  await send('draw a line at 9,000'); await p.waitForFunction(() => /far from the current price/.test(document.body.innerText), null, { timeout: 3000 }).then(() => ok('a price far from the market is refused, not drawn', true), () => ok('a price far from the market is refused, not drawn', false));
  await p.screenshot({ path: `${OUT}/draw-instant.png` });
  await send('clear all drawings'); await p.waitForTimeout(600); ok('clearing is instant too', (await p.locator('.layerbar').count()) === 0 && agentCalls === 0);
  await send('draw the key shapes and switch to the hourly chart'); await p.waitForFunction(() => document.body.innerText.includes('switched to the hourly chart'), null, { timeout: 5000 }); await p.waitForTimeout(800);
  ok('a real question still goes to the agent', agentCalls === 1); ok('its trend line, Fibonacci, marker and note are kept on the chart', (await p.locator('.layerbar').count()) === 1);
  ok('and it switched the chart to the hourly timeframe on request', (await p.locator('.tfs button.on, [aria-pressed="true"]', { hasText: 'H1' }).count()) >= 1 || (await p.getByRole('button', { name: 'H1', exact: true }).first().getAttribute('class') ?? '').includes('on'));
  await p.screenshot({ path: `${OUT}/draw-agent.png` });
  ok('no page errors', errs.length === 0); if (errs.length) console.log(errs); await b.close(); process.exit(bad);
})();
