// The Brief tab with a mocked API. Needs the dev server (vite --port 5174).
const { chromium } = require('playwright'); const BASE = process.env.BASE || 'http://127.0.0.1:5174/'; const OUT = process.env.SHOTS || '/tmp'; let bad = 0; const ok = (n, c) => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}`); if (!c) bad++; };
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1440, height: 860 } })).newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); let seed = null; const now = Date.now();
  await p.route('**/api/alerts/status', (r) => r.fulfill({ json: { ai: true } }));
  await p.route('**/api/brief', (r) => r.fulfill({ json: { brief: { weekStart: now, builtAt: now, price: 2401, weekOpen: 2398.5, gap: -3.2, priorWeek: { open: 2380, high: 2412, low: 2371, close: 2401.7 }, rangeSoFar: { high: 2406, low: 2392 }, dailyAtr: 28.4, levels: [{ label: 'Last week high', price: 2412 }, { label: 'Last week low', price: 2371 }, { label: 'Week open', price: 2398.5 }], events: [] },
    edge: { builtAt: now, days: 365, trades: 612, items: [{ key: 'swift|london|buy', label: 'Swift · London · buy', trades: 48, winRate: 0.46, avgR: 0.21, reliable: true, verdict: 'good' }, { key: 'zones|asia|sell', label: 'Zones · Asia · sell', trades: 41, winRate: 0.3, avgR: -0.24, reliable: true, verdict: 'weak' }, { key: 'swift|ny|sell', label: 'Swift · Ny · sell', trades: 9, winRate: 0.5, avgR: 0.4, reliable: false, verdict: 'unproven' }] },
    news: { state: 'ok', upcoming: [{ time: now + 5 * 3_600_000, title: 'Core CPI m/m', forecast: '0.3%', previous: '0.2%' }], headlines: [{ title: 'Gold edges up as dollar slips', source: 'Reuters', time: now - 3_600_000 }] } } }));
  await p.route('**/api/ai/agent', (r) => { seed = JSON.parse(r.request().postData() || '{}'); r.fulfill({ json: { answer: 'Bias neutral.', unverified: [], steps: ['Read the weekly brief'] } }); });
  await p.goto(BASE); await p.getByRole('tab', { name: 'Brief' }).click(); await p.getByTestId('brief').waitFor();
  ok('shows the week: open, gap, key levels', (await p.getByTestId('brief').innerText()).includes('2398.50') && (await p.getByTestId('brief').innerText()).includes('Last week high'));
  ok('shows the next big event with forecast and a headline', (await p.getByTestId('brief').innerText()).includes('Core CPI m/m') && (await p.getByTestId('brief').innerText()).includes('Gold edges up'));
  ok('shows what worked and what lost, and hides the unproven bucket', (await p.getByTestId('brief').innerText()).includes('Swift · London · buy') && (await p.getByTestId('brief').innerText()).includes('Zones · Asia · sell') && !(await p.getByTestId('brief').innerText()).includes('Ny'));
  await p.screenshot({ path: `${OUT}/brief.png` }); await p.getByText('Analyse the week').click(); await p.getByTestId('ask').waitFor(); await p.locator('.steps').waitFor();
  ok('Analyse the week switches the agent on and asks it', seed && /Analyse this week/.test(seed.question) && (await p.getByRole('button', { name: /Agent/ }).getAttribute('aria-pressed')) === 'true');
  ok('no page errors', errs.length === 0); await b.close(); process.exit(bad ? 1 : 0);
})();
