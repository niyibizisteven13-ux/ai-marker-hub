// The agent sets an alert: the chip in the chat, and Cancel. Mocked API. Needs the dev server (vite --port 5174).
const { chromium } = require('playwright'); const BASE = process.env.BASE || 'http://127.0.0.1:5174/'; let bad = 0; const ok = (n, c) => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}`); if (!c) bad = 1; };
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1440, height: 860 } })).newPage(); const errs = []; let cancelled = null; p.on('pageerror', (e) => errs.push(e.message));
  await p.route('**/api/alerts/status', (r) => r.fulfill({ json: { ai: true } })); await p.route('**/api/agent/runs*', (r) => r.fulfill({ json: { runs: [] } }));
  await p.route('**/api/ai/agent', (r) => r.fulfill({ json: { answer: 'Still neutral. I set an alert for the break of resistance.', unverified: [], steps: ['Read the market', 'Set an alert'], alerts: [{ ok: true, id: 'w1', text: 'XAUUSD trades above 2410', email: 'me@x.com' }, { ok: false, text: 'You already have 10 active alerts. Cancel one first.' }] } }));
  await p.route('**/api/watches/cancel', (r) => { cancelled = JSON.parse(r.request().postData() || '{}'); r.fulfill({ json: { ok: true } }); });
  await p.goto(BASE); await p.getByRole('tab', { name: 'Ask AI' }).click(); await p.getByTestId('ask').waitFor(); await p.getByLabel('Ask the AI analyst').fill('tell me when it breaks out'); await p.keyboard.press('Enter'); await p.getByTestId('alert-chip').first().waitFor();
  const chips = p.getByTestId('alert-chip'); ok('shows the alert that was set, with its level', (await chips.nth(0).innerText()).includes('Alert set') && (await chips.nth(0).innerText()).includes('trades above 2410') && (await chips.nth(0).innerText()).includes('emailed only to me@x.com'));
  ok('shows plainly when an alert could not be set', (await chips.nth(1).innerText()).includes('Alert not set') && (await chips.nth(1).innerText()).includes('Cancel one first'));
  await chips.nth(0).getByRole('button', { name: 'Cancel this alert' }).click(); await p.waitForFunction(() => document.body.innerText.includes('cancelled'));
  ok('cancel tells the server which alert', cancelled && cancelled.id === 'w1'); ok('no page errors', errs.length === 0); await b.close(); process.exit(bad);
})();
