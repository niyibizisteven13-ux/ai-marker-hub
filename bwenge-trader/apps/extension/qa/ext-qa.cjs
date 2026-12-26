// Loads the built extension in Chromium and checks it end to end. Build first:  pnpm --filter @bwenge/extension build   then:  node apps/extension/qa/ext-qa.cjs
const { chromium } = require('playwright'); const path = require('node:path'); const os = require('node:os'); const fs = require('node:fs');
const dist = path.resolve(__dirname, '../dist'); const results = []; const ok = (n, p, i = '') => { results.push(p); console.log(p ? 'PASS' : 'FAIL', n, i); };
const MOCK = (title, interval) => `<!doctype html><html><head><title>${title}</title></head><body style="background:#131722;height:100vh;margin:0"><div id="header-toolbar-intervals"><button aria-checked="false" data-value="5">5</button><button aria-checked="true" data-value="${interval}">${interval}</button></div><h1 style="color:#999">mock chart</h1></body></html>`;
(async () => {
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bwenge-ext-'));
  const ctx = await chromium.launchPersistentContext(userDir, { headless: false, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--headless=new', '--no-sandbox'], viewport: { width: 1280, height: 800 } });
  const errors = []; ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(String(e))));
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 }); const id = sw.url().split('/')[2];
  ok('extension loads and its background worker runs', !!id, id);
  ok('live needs no key: the first run asks the public feed, never the demo', await sw.evaluate(async () => { for (let i = 0; i < 60; i++) { const s = (await chrome.storage.local.get('status')).status; if (s) return s.mode === 'live'; await new Promise((r) => setTimeout(r, 250)); } return false; }));
  await sw.evaluate(() => chrome.storage.local.set({ demo: true })); await new Promise((r) => setTimeout(r, 2500));
  const stored = await sw.evaluate(() => chrome.storage.local.get(['run', 'status']));
  ok('background analysed candles and stored a result (demo data)', !!stored.run && stored.run.price > 1000 && stored.status.mode === 'demo', JSON.stringify({ price: stored.run?.price, log: stored.run?.log.length }));
  ok('history was scanned into a signal log', (stored.run?.log.length ?? 0) >= 1);

  // Side panel page.
  const panel = await ctx.newPage(); await panel.goto(`chrome-extension://${id}/sidepanel.html`); await panel.waitForTimeout(1200);
  ok('side panel shows a price', /\d{4}\.\d{2}/.test(await panel.locator('.px b').innerText()));
  ok('side panel has trend chips', (await panel.locator('.chip.trend').count()) >= 3);
  const hasCard = await panel.getByTestId('signal-card').count(); const hasNone = await panel.getByTestId('no-setup').count(); ok('side panel shows a signal or why there is none', hasCard + hasNone === 1);
  ok('side panel lists recent signals', (await panel.locator('.rrow').count()) >= 1);
  await panel.getByRole('button', { name: 'Copy Pine script' }).click().catch(() => {}); await panel.waitForTimeout(300);
  ok('Pine copy button gives feedback', (await panel.getByRole('status').count()) === 1);
  ok('disclaimer visible', await panel.getByText(/not financial advice/).isVisible());
  await panel.screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/ext-panel.png` : undefined });

  // Options page saves settings.
  const opt = await ctx.newPage(); await opt.goto(`chrome-extension://${id}/options.html`); await opt.getByLabel('Risk per trade').fill('2'); await opt.waitForTimeout(400);
  const savedRisk = await sw.evaluate(() => chrome.storage.local.get('settings').then((r) => r.settings?.riskPercent)); ok('options page saves settings', savedRisk === 2, String(savedRisk));
  await opt.getByRole('switch', { name: 'Demo prices' }).click(); await opt.waitForTimeout(300); ok('the demo switch is stored', (await sw.evaluate(() => chrome.storage.local.get('demo').then((r) => r.demo))) === false); await opt.getByRole('switch', { name: 'Demo prices' }).click(); await opt.waitForTimeout(2500); await opt.close();

  // Content script on a (mocked) TradingView gold chart.
  await ctx.route('https://www.tradingview.com/**', (route) => route.fulfill({ contentType: 'text/html', body: MOCK(route.request().url().includes('eur') ? 'EURUSD 1.0834 ▲ +0.1%' : 'XAUUSD 2,345.67 ▲ +0.32% Unnamed', '15') }));
  const tv = await ctx.newPage(); await tv.goto('https://www.tradingview.com/chart/gold/'); await tv.waitForTimeout(3500);
  const host = await tv.locator('#bwenge-overlay-host').count(); ok('overlay is injected on a TradingView page', host === 1);
  const inside = await tv.evaluate(() => { const r = document.getElementById('bwenge-overlay-host')?.shadowRoot; return { price: r?.querySelector('.bar b')?.textContent ?? '', card: !!r?.querySelector('[data-testid=signal-card]'), none: !!r?.querySelector('[data-testid=no-setup]'), text: r?.textContent ?? '' }; });
  ok('overlay shows a gold chart with price and a signal or no-setup state', /\d{4}\.\d{2}/.test(inside.price) && (inside.card || inside.none), JSON.stringify({ price: inside.price, card: inside.card }));
  ok('overlay does not leak styles into the page', await tv.evaluate(() => getComputedStyle(document.body).backgroundColor === 'rgb(19, 23, 34)'));
  await tv.screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/ext-tv.png` : undefined });
  const eur = await ctx.newPage(); await eur.goto('https://www.tradingview.com/chart/eur/'); await eur.waitForTimeout(2500);
  ok('overlay stays hidden on a non-gold chart', (await eur.evaluate(() => !!document.getElementById('bwenge-overlay-host')?.shadowRoot?.querySelector('.wrap'))) === false);
  ok('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
  await ctx.close(); process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
