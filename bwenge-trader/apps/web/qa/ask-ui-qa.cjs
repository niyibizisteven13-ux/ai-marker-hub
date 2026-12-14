// Screenshot + behaviour check of the Ask AI panel with a mocked API. Needs the dev server (vite --port 5174).
const { chromium } = require('playwright'); const BASE = process.env.BASE || 'http://127.0.0.1:5174/'; const OUT = process.env.SHOTS || '/tmp'; let bad = 0; const ok = (n, c) => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}`); if (!c) bad++; };
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1440, height: 860 } })).newPage(); await p.addInitScript(() => localStorage.setItem('bwenge.agentmode', '0')); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.route('**/api/alerts/status', (r) => r.fulfill({ json: { ai: true, push: false, kinds: [] } }));
  await p.route('**/api/me', (r) => r.fulfill({ json: { owner: false, email: 'a@b.co', credits: { plan: 'Pro', wallet: 40, dayUsed: 120, dayLimit: 400 } } }));
  let n = 0; await p.route('**/api/ai/chat', (r) => { n++; return n === 1 ? r.fulfill({ json: { answer: '**Entry 3720.06, stop loss 3702.43**, targets 3746.50 and 3772.95.\n- The stop sits beyond the trend band and ATR.\n- Setup is invalid beyond 3702.43 in 2026.', unverified: ['3750'], credits: 4 } }) : r.fulfill({ status: 402, json: { error: 'You have used your credits for today.', upgradeUrl: 'https://bwenge.space/upgrade?renew=1' } }); });
  await p.goto(BASE); await p.getByRole('tab', { name: 'Ask AI' }).click(); await p.getByTestId('credits').waitFor();
  ok('a small line shows what is left today', (await p.getByTestId('credits').innerText()).includes('280 of 400'));
  await p.screenshot({ path: `${OUT}/ask-empty.png` });
  await p.locator('.suggpill').first().click(); await p.locator('.msg.assistant code.px').first().waitFor();
  await p.waitForFunction(() => document.querySelectorAll('code.px').length >= 3, null, { timeout: 5000 }).catch(() => {});
  ok('price chips and bold render', (await p.locator('code.px').count()) >= 3 && (await p.locator('.msg strong').count()) === 1);
  ok('the credit cost shows under the reply', (await p.locator('.spent').first().innerText()).includes('−4'));
  await p.getByLabel('Ask the AI analyst').fill('and now?'); await p.getByLabel('Send').click(); await p.getByText('Renew credits').waitFor();
  ok('out of credits shows an upgrade button', (await p.getByText('Renew credits').getAttribute('href')).includes('/upgrade'));
  await p.screenshot({ path: `${OUT}/ask-chat.png` }); ok('no page errors', errs.length === 0); await b.close(); process.exit(bad ? 1 : 0);
})();
