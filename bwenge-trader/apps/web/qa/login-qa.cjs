// The front page and signing in, in a real browser: what a visitor sees, the owner's password page, wrong and right password, no 401s afterwards (stylesheet, manifest, API, service worker). Build first: pnpm build
const { chromium } = require('playwright'); const { spawn } = require('node:child_process'); const path = require('node:path'); const os = require('node:os'); const fs = require('node:fs');
const root = path.resolve(__dirname, '../../..'); const results = []; const ok = (n, p, i = '') => { results.push(p); console.log(p ? 'PASS' : 'FAIL', n, i); };
const PORT = 5183, BASE = `http://127.0.0.1:${PORT}`, PW = 'correct horse battery', ADMIN = 'another long one';
(async () => {
  const srv = spawn('node', ['apps/server/dist/server.mjs'], { cwd: root, env: { ...process.env, PORT: String(PORT), TRADER_PASSWORD: PW, ADMIN_EMAIL: 'chief@example.com', ADMIN_PASSWORD: ADMIN, TRADER_ALLOWED_EMAILS: '*', RESEND_API_KEY: 're_test', TRADER_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'bw-login-')) }, stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 1500));
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } }); const page = await ctx.newPage();
  const bad = []; const errors = []; let phase = 'before'; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', (r) => { if (phase === 'after' && r.status() >= 400) bad.push(`${r.status()} ${r.url().replace(BASE, '')}`); });
  try {
    await page.goto(BASE); ok('a visitor sees the front page', (await page.locator('h1').innerText()).includes('Trade like a pro') && !(await page.getByTestId('chart').count())); ok('it is light: no part of the app is loaded', (await page.evaluate(() => performance.getEntriesByType('resource').filter((r) => r.name.endsWith('.js')).reduce((n, r) => n + r.decodedBodySize, 0))) < 40_000);
    for (const w of [390, 768, 1280]) { await page.setViewportSize({ width: w, height: 800 }); await page.waitForTimeout(120); ok(`front page fits ${w}`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); } const pics = page.locator('img'); for (let i = 0; i < await pics.count(); i++) { await pics.nth(i).scrollIntoViewIfNeeded(); await pics.nth(i).evaluate((e) => e.decode()); } ok('its pictures load', await pics.evaluateAll((l) => l.length === 2 && l.every((e) => e.naturalWidth > 1000)));
    for (const t of ['Terms', 'Privacy']) { await page.getByRole('link', { name: t }).click(); ok(`${t} opens`, (await page.locator('h1').innerText()) === t); await page.goBack(); }
    ok('signing in is on the front page, with only the ways that work here', (await page.locator('.byemail input').isVisible()) && !(await page.getByRole('link', { name: 'Google' }).isVisible()));
    await page.locator('#cost').getByRole('link', { name: 'Start free' }).click(); await page.waitForTimeout(900); ok('Start free leads to the email field', await page.evaluate(() => document.activeElement.name === 'email' && scrollY < 40));
    await page.getByRole('link', { name: 'Password', exact: true }).click(); ok('a password takes its place', (await page.locator('.bypass input[type=password]').isVisible()) && !(await page.locator('.byemail').isVisible())); await page.locator('.bypass input[type=email]').fill('chief@example.com'); await page.locator('.bypass input[type=password]').fill('not this one'); await page.locator('.bypass button').click(); await page.waitForURL('**/login'); ok('a wrong email or password says so', /Wrong email or password/.test(await page.locator('body').innerText()));
    await page.getByLabel('Password').fill(ADMIN); await page.getByRole('button', { name: 'Sign in' }).click(); await page.waitForURL('**/admin'); await page.getByRole('navigation', { name: 'Admin' }).waitFor({ timeout: 15000 }); ok('the admin lands on the desk and may run it', (await page.evaluate(() => fetch('/api/admin').then((r) => r.status))) === 200); await ctx.clearCookies(); await page.goto(`${BASE}/login?owner`);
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
