// The MetaTrader-style phone layout, in an emulated phone. Needs the dev server (vite --port 5174).
const { chromium, devices } = require('playwright'); const BASE = process.env.BASE || 'http://127.0.0.1:5174/'; const OUT = process.env.SHOTS || '/tmp'; let bad = 0; const ok = (n, c, x = '') => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}${x ? ' ' + x : ''}`); if (!c) bad++; };
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ ...devices['iPhone 14'] })).newPage(); await p.addInitScript(() => localStorage.setItem('bwenge.agentmode', '0')); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.route('**/api/alerts/status', (r) => r.fulfill({ json: { ai: true } })); await p.route('**/api/me', (r) => r.fulfill({ json: { owner: false, email: 'steven@bwenge.space', credits: { plan: 'Pro', wallet: 0, dayUsed: 25, dayLimit: 475 } } }));
  await p.route('**/api/ai/chat', (r) => r.fulfill({ json: { answer: 'Gold is range-bound.', unverified: [] } }));
  await p.goto(BASE); await p.getByTestId('mt5').waitFor(); await p.waitForTimeout(1200);
  ok('opens on the chart with the five MetaTrader tabs', (await p.locator('.mt5-nav button').count()) === 5 && (await p.locator('.m5-sym b').innerText()).startsWith('XAUUSD, M15'));
  const vh = p.viewportSize().height, ch = await p.locator('.m5-chartbody').boundingBox(); ok('the chart takes most of the screen', ch.height > vh * 0.6, `${Math.round(ch.height)} of ${vh}`);
  ok('no page scrolling or sideways overflow', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await p.screenshot({ path: `${OUT}/mt5-chart.png` });
  await p.getByRole('button', { name: 'Timeframe' }).click(); await p.getByRole('menu').getByText('H1', { exact: true }).click(); await p.waitForTimeout(500); ok('the timeframe menu changes the chart', (await p.locator('.m5-sym b').innerText()).includes('H1'));
  await p.getByRole('button', { name: 'Quotes', exact: true }).click(); await p.locator('.m5-qrow').first().waitFor(); ok('Quotes shows XAUUSD with bid and ask', (await p.locator('.m5-qrow').first().innerText()).includes('XAUUSD') && /\d{4}\.\d\d/.test(await p.locator('.m5-bid').first().innerText()));
  await p.screenshot({ path: `${OUT}/mt5-quotes.png` });
  await p.getByRole('button', { name: 'Trade', exact: true }).click(); await p.locator('.m5-acct').waitFor(); ok('Trade shows the demo account lines', (await p.locator('.m5-acct').innerText()).includes('Balance') && (await p.locator('.m5-acct').innerText()).includes('10 000.00'));
  await p.screenshot({ path: `${OUT}/mt5-trade.png` });
  await p.getByRole('button', { name: 'History', exact: true }).click(); await p.locator('.m5-history').waitFor(); await p.screenshot({ path: `${OUT}/mt5-history.png` });
  await p.getByRole('button', { name: 'Settings', exact: true }).click(); await p.locator('.m5-settings').waitFor(); ok('Settings lists AI, brief, backtest', (await p.locator('.m5-settings').innerText()).includes('Bwenge AI') && (await p.locator('.m5-settings').innerText()).includes('Backtest'));
  await p.screenshot({ path: `${OUT}/mt5-settings.png` });
  await p.getByRole('button', { name: /Bwenge AI/ }).click(); await p.getByTestId('ask').waitFor(); await p.getByLabel('Ask the AI analyst').fill('range?'); await p.getByLabel('Send').click(); await p.locator('.msg.assistant').first().waitFor(); ok('the AI opens as a page with a back arrow and works', true);
  await p.screenshot({ path: `${OUT}/mt5-ai.png` }); await p.getByRole('button', { name: 'Back', exact: true }).click(); ok('back returns to Settings', await p.locator('.m5-settings').isVisible());
  await p.getByRole('button', { name: /Style: MetaTrader/ }).click(); await p.waitForTimeout(500); ok('the Bwenge style can be switched back on', (await p.locator('.mnav').count()) === 1 && (await p.locator('[data-testid=mt5]').count()) === 0);
  ok('no page errors', errs.length === 0, errs.join()); await b.close(); process.exit(bad ? 1 : 0);
})();
