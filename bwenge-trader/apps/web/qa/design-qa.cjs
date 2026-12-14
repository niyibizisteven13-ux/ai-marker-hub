// Design and usability: the active tab names itself, tabs work with the keyboard, loading holds the page's shape, and a failed load offers a retry. Needs the dev server (vite --port 5174).
const { chromium } = require('playwright'); const BASE = process.env.BASE || 'http://127.0.0.1:5174/'; const OUT = process.env.SHOTS || '/tmp'; let bad = 0; const ok = (n, c) => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}`); if (!c) bad = 1; };
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1440, height: 860 } })).newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.route('**/api/alerts/status', (r) => r.fulfill({ json: { ai: true } })); let mode = 'slow-then-fail';
  await p.route('**/api/brief**', async (r) => { if (mode === 'slow-then-fail') { await new Promise((x) => setTimeout(x, 1200)); return r.fulfill({ status: 500, json: { error: 'x' } }); } r.fulfill({ json: { news: { state: 'ok', upcoming: [], headlines: [] }, brief: null } }); });
  await p.goto(BASE); await p.waitForTimeout(1200);
  const visibleLabels = await p.locator('.tabs button .tlabel').evaluateAll((els) => els.filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.textContent));
  ok('only the active tab shows its name (the others stay icons)', visibleLabels.length === 1 && visibleLabels[0] === 'Signal');
  await p.getByRole('tab', { name: 'Signal' }).focus(); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(250); ok('the right arrow key moves to the next tab and names it', (await p.getByRole('tab', { selected: true }).getAttribute('aria-label')) === 'Ask AI' && (await p.locator('.tabs button.on .tlabel').innerText()) === 'Ask AI');
  await p.keyboard.press('End'); await p.waitForTimeout(250); const last = await p.getByRole('tab', { selected: true }).getAttribute('aria-label'); await p.keyboard.press('Home'); await p.waitForTimeout(250); ok('End and Home jump to the last and first tab', last === 'Settings' && (await p.getByRole('tab', { selected: true }).getAttribute('aria-label')) === 'Signal');
  await p.getByRole('tab', { name: 'Brief' }).click(); await p.locator('.skel').waitFor({ timeout: 3000 }); ok('while the brief loads, the panel shows the shape of what is coming (not a spinner pill)', (await p.locator('.skelcard').count()) >= 3);
  await p.getByText('The brief did not load').waitFor({ timeout: 5000 }); ok('when it fails it says so plainly and offers Try again', (await p.getByRole('button', { name: 'Try again' }).count()) === 1);
  await p.screenshot({ path: `${OUT}/design-empty.png` }); mode = 'ok'; await p.getByRole('button', { name: 'Try again' }).click(); await p.getByTestId('brief').waitFor({ timeout: 5000 }); ok('Try again loads it', (await p.getByText('The brief did not load').count()) === 0);
  ok('no page errors', errs.length === 0); if (errs.length) console.log(errs); await b.close(); process.exit(bad);
})();
