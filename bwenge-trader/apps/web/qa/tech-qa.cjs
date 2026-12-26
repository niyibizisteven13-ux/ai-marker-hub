// The technical read card in a real browser (demo data). Needs the dev server (vite --port 5174).
const { chromium } = require('playwright'); const BASE = process.env.BASE || 'http://127.0.0.1:5174/'; const OUT = process.env.SHOTS || '/tmp'; let bad = 0; const ok = (n, c, x = '') => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}${x ? ' ' + x : ''}`); if (!c) bad++; };
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); let asked = null;
  await p.route('**/api/alerts/status', (r) => r.fulfill({ json: { ai: true } })); await p.route('**/api/ai/agent', (r) => { asked = JSON.parse(r.request().postData() || '{}'); r.fulfill({ json: { answer: 'Range-bound.', unverified: [], steps: ['Read the technicals'] } }); });
  await p.goto(BASE); await p.getByTestId('tech').waitFor({ timeout: 15000 }); await p.waitForTimeout(800);
  const t = await p.getByTestId('tech').innerText();
  ok('shows a bias word, a score and a regime', /(Bullish|Bearish|Neutral)/.test(t) && /(trending|ranging|volatile)/.test(t));
  ok('has a row for each timeframe with trend, RSI and strength', (await p.locator('.tfrow').count()) >= 3 && /RSI \d+/.test(t));
  ok('shows the plan, and keeps the rest out of the way', /Plan:/.test(t) && !/Momentum/.test(t));
  await p.getByRole('button', { name: 'Details' }).click(); const t2 = await p.getByTestId('tech').innerText(); ok('the reasons are one tap away', (await p.locator('.tsum li').count()) >= 4 && /Momentum/.test(t2) && /Location/.test(t2)); ok('levels and Fibonacci too', (await p.locator('.tmore .tag').count()) >= 4);
  await p.screenshot({ path: `${OUT}/tech.png` });
  await p.getByRole('button', { name: 'Show on chart' }).click(); ok('the chart overlay switch is remembered', (await p.evaluate(() => localStorage.getItem('bwenge.ta'))) === '1' && (await p.getByRole('button', { name: 'On chart' }).getAttribute('aria-pressed')) === 'true');
  await p.waitForTimeout(700); await p.screenshot({ path: `${OUT}/tech-chart.png` });
  await p.getByRole('button', { name: 'Explain' }).click(); await p.locator('.steps').waitFor(); ok('Explain sends the read to the agent', asked && /technical read/i.test(asked.question));
  ok('no page errors', errs.length === 0, errs.join()); await b.close(); process.exit(bad ? 1 : 0);
})();
