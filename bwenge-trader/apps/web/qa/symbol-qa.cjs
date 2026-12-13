// Bitcoin next to gold: switching, live history by symbol, 24/7 market, no gold-only gating, AI with the right symbol, phone Quotes. Needs the dev server (vite --port 5174).
const { chromium, devices } = require('playwright'); const BASE = process.env.BASE || 'http://127.0.0.1:5174/'; const OUT = process.env.SHOTS || '/tmp'; let bad = 0; const ok = (n, c, x = '') => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}${x ? ' ' + x : ''}`); if (!c) bad++; };
const STEP = { M5: 300, M15: 900, H1: 3600, H4: 14400, D1: 86400 };
const candles = (tf, base) => { const n = 400, end = Math.floor(Date.now() / 1000 / STEP[tf]) * STEP[tf] - STEP[tf], out = []; let prev = base; for (let i = 0; i < n; i++) { const t = (end - (n - 1 - i) * STEP[tf]) * 1000, c = base + base * 0.002 * i / 20 + base * 0.004 * Math.sin(i / 7) + base * 0.0006 * Math.sin(i * 2.3), o = i ? prev : c; out.push({ time: t, open: o, high: Math.max(o, c) + base * 0.0004, low: Math.min(o, c) - base * 0.0004, close: c }); prev = c; } return out; };
(async () => {
  const b = await chromium.launch(); const errs = []; const urls = []; let asked = null;
  const setup = async (page) => { page.on('pageerror', (e) => errs.push(e.message)); await page.addInitScript(() => localStorage.setItem('bwenge.agentmode', '0'));
    await page.route('**/api/status', (r) => r.fulfill({ json: { live: true } })); await page.route('**/api/alerts/status', (r) => r.fulfill({ json: { ai: true } }));
    await page.route('**/api/history*', (r) => { const u = new URL(r.request().url()); urls.push(u.search); const sym = u.searchParams.get('symbol') ?? 'XAUUSD'; r.fulfill({ json: { candles: candles(u.searchParams.get('tf'), sym === 'BTCUSD' ? 100000 : 2400) } }); });
    await page.route('**/api/ai/chat', (r) => { asked = JSON.parse(r.request().postData() || '{}'); r.fulfill({ json: { answer: 'Range-bound.', unverified: [] } }); }); await page.route('**/api/me', (r) => r.fulfill({ json: { owner: false, email: 'a@b.co', credits: null } })); };
  const d = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); await setup(d); await d.goto(BASE); await d.getByTestId('price').waitFor(); await d.waitForTimeout(1500);
  ok('starts on gold', (await d.locator('.hd-sym').innerText()).includes('XAU/USD') && /^2[45]\d\d/.test(await d.getByTestId('price').innerText()));
  await d.getByRole('button', { name: 'Bitcoin' }).click(); await d.waitForTimeout(2000);
  ok('switching to bitcoin loads bitcoin history and shows its price', urls.some((u) => u.includes('symbol=BTCUSD')) && /^(9|10)\d,?\d{3}/.test((await d.getByTestId('price').innerText()).replace(/\s/g, '')) && (await d.locator('.hd-sym').innerText()).includes('BTC/USD'));
  ok('bitcoin is always open: LIVE chip, 24/7, no closed bar', (await d.locator('.chip.live').count()) === 1 && (await d.locator('.statuspill').innerText()).includes('24/7') && (await d.locator('.closedbar').count()) === 0);
  const live = await d.locator('.chip.live').boundingBox(); ok('the LIVE chip is a small chip in the header, not an overlay', live && live.width < 120 && live.height < 40);
  await d.getByRole('tab', { name: 'Brief' }).click(); await d.getByTestId('brief').waitFor(); ok('bitcoin has its own weekly brief (nothing is gold-only)', (await d.getByTestId('gold-only').count()) === 0);
  await d.getByRole('tab', { name: 'Paper' }).click(); ok('paper trading works for bitcoin', (await d.getByTestId('gold-only').count()) === 0);
  await d.getByRole('tab', { name: 'Signal' }).click(); await d.getByTestId('tech').waitFor(); ok('the technical read works for bitcoin', /(Bullish|Bearish|Neutral)/.test(await d.getByTestId('tech').innerText()));
  await d.getByRole('tab', { name: 'Ask AI' }).click(); await d.getByLabel('Ask the AI analyst').fill('range?'); await d.keyboard.press('Enter'); await d.locator('.msg.assistant').first().waitFor(); ok('the AI is asked about bitcoin', asked && asked.symbol === 'BTCUSD');
  await d.screenshot({ path: `${OUT}/btc.png` }); await d.reload(); await d.getByTestId('price').waitFor(); await d.waitForTimeout(1200); ok('the choice is remembered', (await d.locator('.hd-sym').innerText()).includes('BTC/USD'));
  await d.getByRole('button', { name: 'Gold' }).click(); await d.waitForTimeout(1500); ok('and gold comes back', (await d.locator('.hd-sym').innerText()).includes('XAU/USD') && /^2[45]\d\d/.test(await d.getByTestId('price').innerText()));
  const m = await (await b.newContext({ ...devices['iPhone 14'] })).newPage(); await setup(m); await m.goto(BASE); await m.getByTestId('mt5').waitFor(); await m.getByRole('button', { name: 'Quotes', exact: true }).click(); await m.locator('.m5-qrow.other').waitFor(); await m.waitForTimeout(1200);
  ok('Quotes lists the other market with its price', (await m.locator('.m5-qrow.other').innerText()).includes('BTCUSD') && /\d{2,3},?\d{3}/.test((await m.locator('.m5-qrow.other').innerText()).replace(/\s/g, '')));
  await m.screenshot({ path: `${OUT}/mt5-quotes2.png` }); await m.locator('.m5-qrow.other').click(); await m.waitForTimeout(1800); ok('tapping it opens the bitcoin chart', (await m.locator('.m5-sym b').innerText()).startsWith('BTCUSD, M15'));
  await m.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Trade' }).click(); await m.waitForTimeout(400); ok('Trade explains paper trading is for gold', (await m.locator('.m5-trade').innerText()).includes('Paper trading is for gold'));
  ok('no page errors', errs.length === 0, errs.join()); await b.close(); process.exit(bad ? 1 : 0);
})();
