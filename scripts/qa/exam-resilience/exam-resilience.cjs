// Real-browser check of the exam page's answer safety (needs Playwright, the Vite dev client on :5199 and mock-exam-server.mjs on :3000).
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:5199';
const out = []; const ok = (name, pass, info = '') => { out.push({ name, pass, info }); console.log(pass ? 'PASS' : 'FAIL', name, info); };
const stats = async () => (await fetch('http://127.0.0.1:3000/__stats')).json();
const down = (on) => fetch(`http://127.0.0.1:3000/__down?on=${on ? 1 : 0}`);
const open = async (ctx) => { const p = await ctx.newPage(); await p.goto(`${BASE}/forms/F1`); return p; };
(async () => {
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 400, height: 800 } });
  let p = await open(ctx);
  await p.getByText('Entrepreneurship CAT').first().waitFor({ timeout: 20000 });
  // start the test
  const inputs = p.locator('input[type="text"], input:not([type])'); await inputs.first().fill('222001');
  const boxes = await p.locator('input').all(); for (const i of boxes) { if ((await i.getAttribute('type')) === 'checkbox') await i.check().catch(() => undefined); }
  if (await p.getByLabel(/name/i).count()) await p.getByLabel(/name/i).first().fill('Aline').catch(() => undefined);
  await p.getByRole('button', { name: /start/i }).first().click();
  await p.getByText('Q1. Capital of Rwanda?').waitFor({ timeout: 15000 });
  ok('exam started', true);

  // 1. answers are saved on the server while typing
  const q1 = p.getByLabel(/Q1\./).first(); await q1.fill('Kigali');
  await p.getByText(/Answers saved/).waitFor({ timeout: 15000 });
  let st = await stats();
  ok('answers reach the server shortly after typing', st.sessions[0]?.draft?.answers?.q1 === 'Kigali', JSON.stringify(st.sessions[0]?.draft?.answers));

  // 2. refresh: same attempt, answers back
  await p.reload(); await p.getByText('Q1. Capital of Rwanda?').waitFor({ timeout: 15000 });
  ok('refresh restores the attempt and the answer', (await p.getByLabel(/Q1\./).first().inputValue()) === 'Kigali');

  // 3. close the tab (session storage is lost), open the link again
  await p.close(); p = await open(ctx);
  await p.getByText('Q1. Capital of Rwanda?').waitFor({ timeout: 15000 });
  ok('closing the tab and reopening the link continues the same attempt', (await stats()).sessions.length === 1);
  ok('the answer is still there after the tab was closed', (await p.getByLabel(/Q1\./).first().inputValue()) === 'Kigali');

  // 4. this device's copy is gone (cleared), the server's copy comes back
  await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('exam-draft:')) localStorage.removeItem(k); sessionStorage.clear(); });
  await p.close(); p = await open(ctx);
  await p.getByText('Q1. Capital of Rwanda?').waitFor({ timeout: 15000 });
  ok('with this device\'s copy gone, the server\'s copy restores the answer', (await p.getByLabel(/Q1\./).first().inputValue()) === 'Kigali');

  // 5. connection lost: typing continues, the page says so, and nothing is lost when it returns
  await down(true);
  await p.getByLabel(/Q2\./).first().fill('Risk taking and resilience');
  await p.getByText(/Not saved yet/).waitFor({ timeout: 20000 });
  ok('while offline the page says answers are not saved yet', true);
  await p.screenshot({ path: 'offline.png' });
  await down(false);
  await p.getByText(/Answers saved/).waitFor({ timeout: 30000 });
  st = await stats();
  ok('when the connection returns the newest answers are saved', st.sessions[0]?.draft?.answers?.q2 === 'Risk taking and resilience' && st.sessions[0]?.draft?.answers?.q1 === 'Kigali');

  // 6. a failed submit keeps the answers; the next try succeeds exactly once
  await down(true);
  await p.getByRole('button', { name: /submit/i }).first().click();
  await p.waitForTimeout(1500);
  ok('a submit while offline does not lose the answers', (await p.getByLabel(/Q2\./).first().inputValue()) === 'Risk taking and resilience' && (await stats()).submissions.length === 0);
  await down(false);
  await p.getByRole('button', { name: /submit/i }).first().click();
  await p.getByText(/recorded/i).first().waitFor({ timeout: 15000 });
  st = await stats();
  ok('the submit is stored once, with every answer', st.submissions.length === 1 && st.submissions[0].answers.q1 === 'Kigali' && st.submissions[0].answers.q2 === 'Risk taking and resilience');
  const left = await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('exam')));
  ok('after submitting, the saved copies on the device are removed', left.length === 0, JSON.stringify(left));
  require('fs').writeFileSync('results.json', JSON.stringify(out, null, 1));
  await browser.close();
  process.exit(out.every((o) => o.pass) ? 0 : 1);
})().catch((e) => { console.error('ERROR', e.message); process.exit(2); });
