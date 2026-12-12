// Backtest tab and the new composer in a real browser, with a saved report from the real backtest code. Needs the dev server (vite --port 5174).
const { chromium } = require('playwright'); const fs = require('node:fs'); const BASE = process.env.BASE || 'http://127.0.0.1:5174/'; const OUT = process.env.SHOTS || '/tmp'; const REPORT = process.env.REPORT; let bad = 0; const ok = (n, c) => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}`); if (!c) bad++; };
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); let body = null;
  await p.route('**/api/alerts/status', (r) => r.fulfill({ json: { ai: true } }));
  await p.route('**/api/backtest/status', (r) => r.fulfill({ json: { state: 'ready', candles: 24980, days: 365 } }));
  await p.route('**/api/backtest', (r) => { body = JSON.parse(r.request().postData() || '{}'); r.fulfill({ body: fs.readFileSync(REPORT, 'utf8'), contentType: 'application/json' }); });
  await p.route('**/api/ai/chat', (r) => r.fulfill({ json: { answer: 'Short answer.', unverified: [] } }));
  await p.goto(BASE); await p.getByRole('tab', { name: 'Backtest' }).click(); await p.getByTestId('backtest').waitFor();
  await p.locator('.btdata.ready').waitFor(); ok('shows the real data status', (await p.locator('.btdata').innerText()).includes('24,980'));
  await p.getByRole('group', { name: 'Period' }).getByText('6M').click(); await p.getByRole('group', { name: 'Strategy' }).getByText('Swift').click(); await p.getByRole('group', { name: 'Exit' }).getByText('TP2').click();
  await p.screenshot({ path: `${OUT}/bt-controls.png` });
  await p.getByText('Run backtest').click(); await p.getByTestId('bt-result').waitFor();
  ok('sends exactly the chosen settings', body && body.days === 180 && body.strategies === 'swift' && body.exit === 'tp2');
  ok('shows a verdict, tiles, equity curve and strategies', (await p.locator('.verdict').count()) === 1 && (await p.locator('.btile').count()) === 6 && (await p.locator('svg.equity').count()) === 1 && (await p.locator('.strow').count()) === 4);
  await p.locator('.panel').evaluate((e) => (e.scrollTop = 0)); await p.screenshot({ path: `${OUT}/bt-result.png` });
  await p.locator('.panel').evaluate((e) => (e.scrollTop = 99999)); await p.screenshot({ path: `${OUT}/bt-result2.png` });
  await p.getByText('Ask Bwenge AI to explain this').click(); await p.getByTestId('ask').waitFor();
  ok('Ask AI opens with the backtest summary as the question, once', (await p.locator('.msg.user').first().innerText()).includes('Explain this backtest') && (await p.locator('.msg.user').count()) === 1);
  await p.getByLabel('Ask the AI analyst').fill('line one'); await p.keyboard.press('Shift+Enter'); await p.keyboard.type('line two'); ok('Shift+Enter makes a new line, not a send', (await p.getByLabel('Ask the AI analyst').inputValue()).includes('\n'));
  await p.screenshot({ path: `${OUT}/composer.png` }); ok('no page errors', errs.length === 0); await b.close(); process.exit(bad ? 1 : 0);
})();
