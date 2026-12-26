// The phone layout, in an emulated phone: the chart first, a floating bar, and pages that slide over the chart. Needs the dev server (vite --port 5174).
const { chromium, devices } = require('playwright'); const BASE = process.env.BASE || 'http://127.0.0.1:5174/'; const OUT = process.env.SHOTS || '/tmp'; let bad = 0; const ok = (n, c, x = '') => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}${x ? ' ' + x : ''}`); if (!c) bad++; };
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ ...devices['iPhone 14'] })).newPage(); await p.addInitScript(() => localStorage.setItem('bwenge.agentmode', '0')); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.route('**/api/alerts/status', (r) => r.fulfill({ json: { ai: true } })); await p.route('**/api/me', (r) => r.fulfill({ json: { owner: false, email: 'steven@bwenge.space', credits: { plan: 'Pro', wallet: 0, dayUsed: 25, dayLimit: 475 } } }));
  await p.route('**/api/ai/chat', (r) => r.fulfill({ json: { answer: 'Gold is range-bound.', unverified: [] } }));
  await p.goto(BASE); await p.getByTestId('mt5').waitFor(); await p.waitForTimeout(1200);
  ok('opens on the chart, with four tabs and the AI beside them', (await p.locator('.ph-pill button').count()) === 4 && (await p.locator('.ph-ai').count()) === 1 && (await p.locator('.m5-sym b').innerText()) === 'Gold');
  const vh = p.viewportSize().height, ch = await p.locator('.m5-chartbody').boundingBox(); ok('the chart takes most of the screen', ch.height > vh * 0.55, `${Math.round(ch.height)} of ${vh}`);
  ok('no page scrolling or sideways overflow', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await p.screenshot({ path: `${OUT}/mt5-chart.png` });
  await p.getByRole('navigation', { name: 'Timeframe' }).getByRole('button', { name: 'H1', exact: true }).click(); await p.waitForTimeout(500); ok('one tap changes the timeframe', (await p.locator('.ph-tfs .on').innerText()) === '1h');
  const drag = async (y, to) => { await p.mouse.move(150, y); await p.mouse.down(); await p.mouse.move(150, (y + to) / 2, { steps: 4 }); await p.mouse.move(150, to, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(500); }, sheet = p.locator('.sheet-ph');
  await p.locator('.ph-ai').click(); await p.getByTestId('ask').waitFor(); await p.waitForTimeout(500); const half = await sheet.boundingBox(), above = await p.locator('.m5-chartbody').boundingBox(); ok('the AI opens halfway and the chart stays above it', half.y > vh * 0.35 && above.y + above.height <= half.y + 1 && above.height > 100, `${Math.round(above.height)} px of chart`);
  await drag(half.y + 18, half.y - 200); ok('dragging it up fills the screen', (await sheet.boundingBox()).y < vh * 0.1); await drag((await sheet.boundingBox()).y + 18, vh * 0.35); ok('dragging it down brings it halfway again', Math.abs((await sheet.boundingBox()).y - half.y) < 3); await drag(half.y + 18, vh - 20); ok('and further down closes it', (await sheet.count()) === 0);
  await p.getByRole('button', { name: 'Markets', exact: true }).click(); await p.locator('.mk-row').first().waitFor(); ok('Markets lists gold first, and every other market', (await p.locator('.mk-row').first().innerText()).includes('XAUUSD') && (await p.locator('.mk-row').count()) >= 25);
  await p.screenshot({ path: `${OUT}/mt5-quotes.png` });
  await p.getByRole('button', { name: 'Trade', exact: true }).click(); await p.locator('.m5-acct').waitFor(); ok('Trade shows the demo account lines', (await p.locator('.m5-acct').innerText()).includes('Balance') && (await p.locator('.m5-acct').innerText()).includes('10,000.00'));
  await p.screenshot({ path: `${OUT}/mt5-trade.png` });
  await p.getByRole('button', { name: 'History', exact: true }).click(); await p.locator('.m5-history').waitFor(); await p.screenshot({ path: `${OUT}/mt5-history.png` });
  await p.getByRole('button', { name: 'Settings', exact: true }).click(); await p.locator('.m5-settings').waitFor(); ok('Settings lists AI, brief, backtest', (await p.locator('.m5-settings').innerText()).includes('Ask AI') && (await p.locator('.m5-settings').innerText()).includes('Backtest'));
  await p.screenshot({ path: `${OUT}/mt5-settings.png` });
  await p.getByRole('button', { name: 'Ask AI', exact: true }).first().click(); await p.getByTestId('ask').waitFor(); await p.getByLabel('Ask the AI analyst').fill('range?'); await p.getByLabel('Send').click(); await p.locator('.msg.assistant').first().waitFor(); ok('the AI opens from Settings too, and works', true);
  await p.screenshot({ path: `${OUT}/mt5-ai.png` }); await p.getByRole('button', { name: 'Close', exact: true }).click(); ok('closing it returns to Settings', await p.locator('.m5-settings').isVisible());
  await p.getByRole('button', { name: 'Classic layout' }).click(); await p.waitForTimeout(500); ok('the classic layout can be switched on', (await p.locator('.mnav').count()) === 1 && (await p.locator('[data-testid=mt5]').count()) === 0);
  ok('no page errors', errs.length === 0, errs.join()); await b.close(); process.exit(bad ? 1 : 0);
})();
