// Real-browser check of the Quiz tools panel (needs Playwright, Vite on :5199, mock-studio-server.mjs on :3000).
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:5199';
const out = []; const ok = (n, p, i = '') => { out.push({ n, p, i }); console.log(p ? 'PASS' : 'FAIL', n, i); };
(async () => {
  const browser = await chromium.launch();
  const p = await (await browser.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto(`${BASE}/forms/F1/edit?tab=results`);
  const panel = p.getByRole('region', { name: 'Quiz tools' });
  await panel.waitFor({ timeout: 25000 });
  // 1. answer key check shows the problem
  await panel.getByText('1 problem to fix').waitFor({ timeout: 10000 });
  ok('answer key check reports the error and the warning', (await panel.getByText(/matches no option/).count()) === 1 && (await panel.getByText(/Two options read the same/).count()) === 1);
  await p.screenshot({ path: 'shots-key.png', fullPage: true });
  // 2. analysis
  await panel.getByRole('tab', { name: 'Question analysis' }).click();
  await panel.getByText('Reliability').first().waitFor({ timeout: 10000 });
  ok('analysis shows the summary and plain-language reliability', (await panel.getByText(/0\.52 · poor/).count()) === 1);
  ok('analysis flags the likely wrong key', (await panel.getByText(/answer key may be wrong/).count()) === 1);
  ok('the distribution chart is described for screen readers', (await panel.getByRole('img', { name: /Marks spread/ }).count()) === 1);
  await panel.getByText('Who chose what').first().click();
  ok('option counts can be opened', (await panel.getByText(/Kigali: 34/).count()) === 1);
  await p.screenshot({ path: 'shots-analysis.png', fullPage: true });
  // 3. re-mark: preview first, nothing applied yet
  await panel.getByRole('tab', { name: 'Re-mark' }).click();
  await panel.getByRole('button', { name: /See who would be affected/ }).click();
  await panel.getByText(/would change/).waitFor({ timeout: 10000 });
  ok('the preview says how many gain and lose', (await panel.getByText(/8 gain/).count()) >= 1 && (await panel.getByText(/4 lose/).count()) >= 1);
  ok('the preview lists students before and after', (await panel.getByText('Uwase Aline').count()) === 1 && (await panel.getByText('Unnamed').count()) === 1);
  let calls = await (await fetch('http://127.0.0.1:3000/__calls')).json();
  ok('previewing changed nothing', calls.length === 1 && calls[0] === 'preview');
  const apply = panel.getByRole('button', { name: /Re-mark 12 responses/ });
  ok('re-marking is disabled until a reason is written', await apply.isDisabled());
  await panel.getByLabel(/Why are you re-marking/).fill('Question 5 had the wrong answer key');
  ok('and enabled once there is one', await apply.isEnabled());
  await p.screenshot({ path: 'shots-remark.png', fullPage: true });
  await apply.click();
  await panel.getByText(/Re-marked 12 responses/).waitFor({ timeout: 10000 });
  calls = await (await fetch('http://127.0.0.1:3000/__calls')).json();
  ok('apply was sent once with confirmation and the reason', calls.length === 2 && calls[1][1].confirm === true && calls[1][1].reason === 'Question 5 had the wrong answer key', JSON.stringify(calls[1]));
  // 4. after the re-mark the panel reflects the new state
  await panel.getByRole('tab', { name: 'Answer key check' }).click();
  await p.waitForTimeout(500);
  await panel.getByRole('button', { name: /Check again/ }).click();
  await panel.getByText('No problems found').waitFor({ timeout: 10000 });
  ok('after fixing, the key check is clean', true);
  // 5. mobile width: no horizontal overflow
  await p.setViewportSize({ width: 375, height: 800 }); await p.waitForTimeout(300);
  const ov = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  ok('no horizontal overflow on a phone', ov.sw <= ov.iw, `${ov.sw}/${ov.iw}`);
  await p.screenshot({ path: 'shots-mobile.png', fullPage: true });
  ok('no uncaught page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
  await browser.close();
  process.exit(out.every((o) => o.p) ? 0 : 1);
})().catch((e) => { console.error('ERROR', e.message); process.exit(2); });
