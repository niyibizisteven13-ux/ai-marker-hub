// The password-protected site in a real browser: login page, wrong and right password, no 401s afterwards (stylesheet, manifest, API, service worker). Build first: pnpm build
const { chromium } = require('playwright'); const { spawn } = require('node:child_process'); const path = require('node:path'); const os = require('node:os'); const fs = require('node:fs');
const root = path.resolve(__dirname, '../../..'); const results = []; const ok = (n, p, i = '') => { results.push(p); console.log(p ? 'PASS' : 'FAIL', n, i); };
const PORT = 5183, BASE = `http://127.0.0.1:${PORT}`, PW = 'correct horse battery';
(async () => {
  const srv = spawn('node', ['apps/server/dist/server.mjs'], { cwd: root, env: { ...process.env, PORT: String(PORT), TRADER_PASSWORD: PW, TRADER_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'bw-login-')) }, stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 1500));
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } }); const page = await ctx.newPage();
  const bad = []; const errors = []; let phase = 'before'; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', (r) => { if (phase === 'after' && r.status() >= 400) bad.push(`${r.status()} ${r.url().replace(BASE, '')}`); });
  try {
    await page.goto(BASE); ok('an unauthenticated visit lands on the login page', page.url().endsWith('/login') && (await page.getByLabel('Password').count()) === 1);
    await page.getByLabel('Password').fill('wrong'); await page.getByRole('button', { name: 'Sign in' }).click(); await page.waitForLoadState();
    ok('a wrong password shows a message and stays on the login page', /Wrong password/.test(await page.locator('body').innerText()));
    phase = 'after'; await page.getByLabel('Password').fill(PW); await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByTestId('chart').locator('canvas').first().waitFor({ timeout: 15000 }); ok('the right password opens the app and its chart', true);
    await page.waitForTimeout(1500); await page.reload(); await page.getByTestId('chart').locator('canvas').first().waitFor(); await page.waitForTimeout(1500);
    ok('the session survives a reload (and the service worker)', page.url() === `${BASE}/`);
    ok('no request failed after signing in (stylesheet, manifest, API)', bad.length === 0, bad.slice(0, 4).join(' | '));
    const css = await page.evaluate(() => [...document.styleSheets].length); ok('the stylesheet loaded', css >= 1);
    const out = await ctx.cookies(BASE); ok('the session cookie is HttpOnly', out.some((c) => c.name === 'bw_session' && c.httpOnly));
  } finally { await browser.close(); srv.kill(); }
  ok('no page errors', errors.filter((e) => !/401/.test(e)).length === 0, errors.slice(0, 2).join(' | '));
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
