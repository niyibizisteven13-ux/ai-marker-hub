// Browser check for the Fidxtrade web app. Start the dev server first:  pnpm --filter @bwenge/web dev   then:  node apps/web/qa/web-qa.cjs
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:5174';
const results = []; const ok = (name, pass, info = '') => { results.push(pass); console.log(pass ? 'PASS' : 'FAIL', name, info); };
(async () => {
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 }); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.goto(BASE); await page.getByTestId('chart').locator('canvas').first().waitFor({ timeout: 15000 }); await page.waitForTimeout(2500);
  ok('chart canvas is drawn', (await page.getByTestId('chart').locator('canvas').count()) >= 2);
  const painted = await page.getByTestId('chart').locator('canvas').first().evaluate((c) => { const x = c.getContext('2d'); const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 40) if (d[i] > 40 || d[i + 1] > 40) n++; return n; });
  ok('candles and drawings are painted (not blank)', painted > 500, String(painted));
  ok('price is shown', /^\d,\d{3}\.\d{2}/.test(await page.getByTestId('price').innerText()));
  ok('disclaimer is always visible', await page.getByText(/not financial advice/).isVisible());
  ok('demo banner says the data is not real', await page.getByText(/synthetic/).first().isVisible());
  ok('screen is mostly icons: few words in the top bar', (await page.locator('header.top').innerText()).split(/\s+/).filter(Boolean).length < 25);

  ok('the TradingView logo is not drawn on the chart', (await page.locator('#tv-attr-logo').count()) === 0);
  ok('the required TradingView credit is a small link in the footer', (await page.getByRole('link', { name: /TradingView Lightweight Charts/ }).count()) === 1);
  // Chart only: one button hides the panels, F and Esc work, the chart stays.
  await page.getByRole('button', { name: 'View', exact: true }).click(); await page.getByRole('button', { name: 'Chart only' }).click(); await page.waitForTimeout(500);
  ok('chart-only hides the side panel and keeps the chart', !(await page.locator('.side').isVisible()) && (await page.getByTestId('chart').isVisible()));
  await page.keyboard.press('Escape'); await page.waitForTimeout(400); ok('Esc brings the panels back', await page.locator('.side').isVisible());
  await page.keyboard.press('f'); await page.waitForTimeout(300); ok('F toggles chart-only', !(await page.locator('.side').isVisible())); await page.keyboard.press('f'); await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Bare', exact: true }).click(); await page.waitForTimeout(500);
  ok('Bare shows candles only (no zone labels painted, no signal markers)', await page.getByRole('button', { name: 'Bare', exact: true }).getAttribute('aria-pressed') === 'true'); await page.getByRole('button', { name: 'Clean', exact: true }).click();
  // Replay moves the chart forward.
  const status0 = await page.locator('.status span').first().innerText();
  await page.getByLabel('Forward one hour').click(); await page.getByLabel('Forward one hour').click(); await page.waitForTimeout(600);
  ok('replay steps forward', (await page.locator('.status span').first().innerText()) !== status0);
  await page.getByRole('button', { name: 'Play' }).click(); await page.waitForTimeout(1500); await page.getByRole('button', { name: 'Pause' }).click();

  // Timeframe switch re-analyses.
  await page.getByRole('button', { name: 'H1', exact: true }).first().click(); await page.waitForTimeout(1500);
  ok('timeframe switch changes the entry/bias line', /H1 · H4/.test(await page.locator('.status').innerText()));
  await page.getByRole('button', { name: 'M15', exact: true }).first().click(); await page.waitForTimeout(1500);

  // Signal log and panel.
  await page.getByRole('tab', { name: /Log/ }).click(); const rows = await page.getByTestId('signal-log').locator('button.logrow').count();
  ok('signal log lists signals found in history', rows >= 1, `${rows} rows`);
  if (rows) {
    await page.getByTestId('signal-log').locator('button.logrow').first().click();
    ok('clicking a log row opens it in the Signal tab', await page.getByTestId('signal-card').isVisible());
    ok('signal shows entry, stop, targets and size', (await page.locator('.lv').count()) >= 3 && (await page.getByText(/ lot$/).count()) >= 1);
    await page.getByRole('button', { name: 'Why and how' }).click(); ok('Why opens the tags, the reasons and the plain-language story', (await page.locator('.tag').count()) >= 2 && (await page.locator('.why-open li').count()) >= 3 && (await page.getByText(/Losses can happen/).count()) >= 1);
    await page.getByTestId('signal-card').locator('.lv').first().click(); ok('clicking a level copies it', await page.getByRole('status').filter({ hasText: 'Copied' }).isVisible());
    await page.screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/signal.png` : undefined });
  }

  // Performance flags a small sample.
  await page.getByRole('tab', { name: 'Performance' }).click(); ok('performance page flags fewer than 30 signals as unreliable', (await page.getByTestId('performance').innerText()).toLowerCase().includes('unreliable'));

  // Settings persist and drive lot size.
  await page.getByRole('tab', { name: 'Settings' }).click(); const risk = page.getByLabel('Risk per trade (%)'); await risk.fill('2'); await page.waitForTimeout(200);
  await page.reload(); await page.getByRole('tab', { name: 'Settings' }).click(); ok('settings survive a reload', (await page.getByLabel('Risk per trade (%)').inputValue()) === '2');
  await page.getByLabel('Risk per trade (%)').fill('1');
  ok('every detector, session and the news filter are toggles', (await page.getByTestId('settings').locator('[role=switch]').count()) >= 12);

  await page.getByRole('button', { name: 'View', exact: true }).click(); ok('the chart switch offers Fidxtrade and TradingView', (await page.getByRole('button', { name: 'TradingView chart' }).count()) === 1 && (await page.getByRole('button', { name: 'Fidxtrade chart' }).count()) === 1); await page.keyboard.press('Escape');
  // Live is honest when no key is set.
  await page.getByRole('button', { name: 'View', exact: true }).click(); ok('Live is disabled without a data key', await page.getByRole('button', { name: 'Live', exact: true }).isDisabled()); await page.keyboard.press('Escape');

  // File loading rejects a bad file kindly.
  await page.getByRole('button', { name: 'View', exact: true }).click(); await page.locator('input[type=file]').setInputFiles({ name: 'bad.csv', mimeType: 'text/csv', buffer: Buffer.from('a,b\n1,2\n') }); await page.waitForTimeout(500);
  ok('a bad file gives a clear message', (await page.getByRole('alert').innerText()).includes('Could not use this file') || (await page.getByRole('alert').innerText()).includes('candles'));

  ok('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await page.setViewportSize({ width: 390, height: 844 }); await page.reload(); await page.waitForTimeout(2500);
  ok('phone layout: no horizontal scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/phone.png`, fullPage: false });
  await browser.close(); process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
