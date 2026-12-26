// Agent mode: steps, plan card, AI layer on the Fidxtrade chart and the Pine copy for TradingView. Needs the dev server (vite --port 5174).
const { chromium } = require('playwright'); const BASE = process.env.BASE || 'http://127.0.0.1:5174/'; const OUT = process.env.SHOTS || '/tmp'; let bad = 0; const ok = (n, c) => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}`); if (!c) bad++; };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, permissions: ['clipboard-read', 'clipboard-write'] }); const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); let sent = null;
  await p.route('**/api/alerts/status', (r) => r.fulfill({ json: { ai: true } }));
  await p.route('**/api/ai/agent', (r) => { sent = JSON.parse(r.request().postData() || '{}'); r.fulfill({ json: { answer: 'Buy the pullback to the floor. Risk: a news spike.', unverified: [], steps: ['Read the market', 'Drew 2 marks', 'Planned a buy'], credits: 6,
    drawings: [{ type: 'line', id: 'ai-l0', kind: 'support', timeframe: 'M15', price: 2396, from: 1, to: null, label: 'AI Floor' }, { type: 'zone', id: 'ai-z1', kind: 'orderBlock', side: 'bear', timeframe: 'M15', from: 1, to: null, high: 2412, low: 2409, label: 'AI Supply' }],
    plan: { direction: 'long', entry: 2400, stop: 2395, targets: [2410, 2416], reason: 'Floor holds', rr: 2, rr2: 3.2, risk: 5 } } }); });
  await p.goto(BASE); await p.getByRole('tab', { name: 'Ask AI' }).click();
  const ag = p.getByRole('button', { name: /Agent/ }); if ((await ag.getAttribute('aria-pressed')) !== 'true') await ag.click(); ok('agent mode (on by default) has its own suggestions', (await p.getByText('Plan a trade for me').count()) === 1);
  await p.getByText('Plan a trade for me').click(); await p.locator('.planmini').waitFor();
  ok('the question went to the agent endpoint', sent && sent.question === 'Plan a trade for me');
  ok('the steps and the plan card show in the chat', (await p.locator('.steps span').count()) === 3 && (await p.locator('.planmini').innerText()).includes('2,400.00'));
  ok('the AI layer chip appears on the chart', (await p.locator('.layerbar').count()) === 1);
  await p.waitForTimeout(600); await p.screenshot({ path: `${OUT}/agent-draw.png` });
  await p.locator('.layerbar button[aria-label="Clear AI layer"]').click(); ok('the layer can be cleared', (await p.locator('.layerbar').count()) === 0);
  await p.getByText('Plan a trade for me').count(); await p.getByLabel('Ask the AI analyst').fill('plan again'); await p.keyboard.press('Enter'); await p.locator('.layerbar').waitFor();
  await p.getByRole('button', { name: 'View', exact: true }).click(); await p.getByRole('button', { name: 'TradingView chart' }).click(); await p.waitForTimeout(500);
  ok('on TradingView it says so and offers Pine', (await p.locator('.layerbar').innerText()).includes('TradingView cannot show') && (await p.locator('.layerbar button', { hasText: 'Copy Pine' }).count()) === 1);
  await p.locator('.layerbar button', { hasText: 'Copy Pine' }).click(); await p.waitForTimeout(300); const pine = await p.evaluate(() => navigator.clipboard.readText());
  ok('the Pine script contains the AI position (entry 2400.00, stop 2395.00) and the AI level', pine.includes('2400.00') && pine.includes('2395.00') && pine.includes('AI Floor'));
  ok('no page errors', errs.length === 0); await b.close(); process.exit(bad ? 1 : 0);
})();
