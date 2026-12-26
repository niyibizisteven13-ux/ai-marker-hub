// Checks the alert UI and the service worker's push handling against the built production server. Build first:  pnpm build   then:  node apps/web/qa/push-qa.cjs
const { chromium } = require('playwright'); const { spawn } = require('node:child_process'); const path = require('node:path'); const os = require('node:os'); const fs = require('node:fs');
const root = path.resolve(__dirname, '../../..'); const results = []; const ok = (n, p, i = '') => { results.push(p); console.log(p ? 'PASS' : 'FAIL', n, i); };
const PORT = 5182, BASE = `http://127.0.0.1:${PORT}`;
const keys = JSON.parse(require('node:child_process').execFileSync('node', ['-e', "const k=require('web-push').generateVAPIDKeys();console.log(JSON.stringify(k))"], { cwd: path.join(root, 'apps/server') }).toString());
(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-qa-'));
  const srv = spawn('node', ['apps/server/dist/server.mjs'], { cwd: root, env: { ...process.env, PORT: String(PORT), TRADER_ALLOW_OPEN: '1', TWELVEDATA_API_KEY: 'fake-key', VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, VAPID_SUBJECT: 'mailto:test@example.org', TRADER_DATA: dataDir, PUBLIC_URL: BASE }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', (d) => (log += d)); srv.stderr.on('data', (d) => (log += d)); await new Promise((r) => setTimeout(r, 1500));
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } }); await ctx.grantPermissions(['notifications'], { origin: BASE }); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  try {
    // Headless Chromium has no push service, so stand in for the browser's permission prompt and subscribe call; everything after that is real.
    const REAL_KEYS = { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' };
    await ctx.addInitScript((k) => {
      Object.defineProperty(Notification, 'permission', { get: () => 'default', configurable: true }); Notification.requestPermission = async () => 'granted';
      PushManager.prototype.subscribe = async function () { const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/qa-device-1', toJSON() { return { endpoint: this.endpoint, keys: k }; }, unsubscribe: async () => { window.__sub = null; return true; } }; window.__sub = sub; return sub; };
      PushManager.prototype.getSubscription = async function () { return window.__sub ?? null; };
    }, REAL_KEYS);
    ok('server reports push is configured', (await (await fetch(`${BASE}/api/alerts/status`)).json()).push === true);
    await page.goto(BASE); await page.getByRole('button', { name: 'Alerts off' }).waitFor({ timeout: 10000 }); ok('the alert bell appears when the server has push set up', true);
    await page.evaluate(() => navigator.serviceWorker.ready); const regs = await page.evaluate(() => navigator.serviceWorker.getRegistrations().then((r) => r.length)); ok('service worker is registered', regs === 1);
    ok('with a data key on the server the app opens on LIVE, not the demo', (await page.getByRole('button', { name: 'View', exact: true }).click(), await page.getByRole('button', { name: 'Live', exact: true }).evaluate((b) => b.classList.contains('on'))));
    await page.getByRole('button', { name: 'TradingView chart' }).click(); await page.getByTestId('tv-chart').waitFor(); await page.waitForTimeout(1500);
    ok('the TradingView chart view opens (its script is blocked in this sandbox, so it must show a clear message)', (await page.getByTestId('tv-chart').locator('iframe').count()) === 1 || /TradingView could not be loaded/.test(await page.getByTestId('tv-chart').innerText()));
    await page.getByRole('button', { name: 'View', exact: true }).click(); await page.getByRole('button', { name: 'Fidxtrade chart' }).click(); await page.getByTestId('chart').waitFor();
    await page.getByRole('button', { name: 'Alerts off' }).click();
    await page.getByRole('button', { name: 'Alerts on' }).waitFor({ timeout: 5000 }); ok('clicking the bell subscribes this device', true);
    const state = () => JSON.parse(fs.readFileSync(path.join(dataDir, 'server-state.json'), 'utf8')); await page.waitForTimeout(300);
    ok('the server stored the subscription', state().subs.length === 1 && state().subs[0].endpoint.endsWith('qa-device-1'));
    await page.getByRole('button', { name: 'View', exact: true }).click(); await page.getByRole('button', { name: 'Send a test alert' }).click(); await page.getByRole('status').waitFor({ timeout: 8000 });
    ok('the test button reports the outcome (delivery itself needs the real push service)', /test/i.test(await page.getByRole('status').innerText()), await page.getByRole('status').innerText());
    await page.getByRole('button', { name: 'Alerts on' }).click(); await page.getByRole('button', { name: 'Alerts off' }).waitFor({ timeout: 5000 }); await page.waitForTimeout(300);
    ok('turning the bell off removes the subscription from the server', state().subs.length === 0);
  } finally { await browser.close(); srv.kill(); }
  ok('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
  ok('server did not leak the data key into its log', !/fake-key/.test(log), log.split('\n').slice(0, 3).join(' / '));
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
