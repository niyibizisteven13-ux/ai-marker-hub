const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:5199';
const TAG = process.env.TAG || 'after';
const out = []; const ok = (name, pass, info = '') => { out.push({ name, pass, info }); console.log(pass ? 'PASS' : 'FAIL', name, info); };
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE + '/chat'); await page.getByText('How can I help?').waitFor({ timeout: 20000 });
  await page.waitForTimeout(600);
  const composer = page.locator('[data-composer-mode]');
  const hasMode = await composer.count();
  await page.screenshot({ path: `shots/${TAG}-home-1440.png` });
  if (hasMode) {
    const box = await composer.boundingBox();
    ok('composer width about 768 on desktop', box.width > 700 && box.width <= 770, `${Math.round(box.width)}px`);
    const greet = await page.getByText('How can I help?').boundingBox();
    ok('home: composer sits below the greeting, in the middle of the pane', box.y > greet.y && box.y < 700, `greeting y=${Math.round(greet.y)} composer y=${Math.round(box.y)}`);
    ok('mode empty and dictation mic shown', (await composer.getAttribute('data-composer-mode')) === 'empty' && (await page.getByLabel('Dictate message').count()) === 1);
  }
  const ta = page.getByLabel('Message Bwenge');
  await ta.click(); await ta.fill('Explain photosynthesis in simple words');
  if (hasMode) ok('typing replaces mic with send', (await page.getByLabel('Send message').count()) === 1 && (await page.getByLabel('Dictate message').count()) === 0);
  await page.screenshot({ path: `shots/${TAG}-typing-1440.png` });
  await ta.press('Enter');
  ok('input cleared immediately after submit', (await ta.inputValue()) === '');
  await page.getByText('Explain photosynthesis in simple words').first().waitFor({ timeout: 3000 });
  ok('user message displayed at once', true);
  await page.waitForTimeout(900);
  if (hasMode) {
    const f = await composer.boundingBox(); const vh = 900;
    ok('after first message the composer is at the bottom', f.y + f.height > vh - 90, `bottom edge ${Math.round(f.y + f.height)} of ${vh}`);
    ok('stop button while generating', (await page.getByLabel('Stop generating').count()) === 1);
    // draft kept, Enter does not send a second message
    await ta.click(); await ta.fill('my next question'); await ta.press('Enter');
    await page.waitForTimeout(300);
    ok('Enter during generation keeps the draft', (await ta.inputValue()) === 'my next question');
    ok('still only one request started', (await (await fetch('http://127.0.0.1:3000/__stats')).json()).started === 1);
  }
  await page.screenshot({ path: `shots/${TAG}-streaming-1440.png` });
  // manual scroll up while streaming
  const sc = page.locator('div.scrollbar-hidden.overflow-y-auto').first();
  await page.waitForTimeout(6500);
  await sc.hover(); await page.mouse.wheel(0, -4000);
  await page.waitForTimeout(400);
  const toBottom = page.getByLabel('Scroll to latest message');
  ok('scroll-to-bottom button appears when scrolled away', (await toBottom.count()) === 1 || !hasMode);
  const pos1 = await sc.evaluate((el) => el.scrollTop); await page.waitForTimeout(800); const pos2 = await sc.evaluate((el) => el.scrollTop);
  ok('manual scroll position is respected while streaming', pos1 === pos2, `${pos1} -> ${pos2}`);
  await page.screenshot({ path: `shots/${TAG}-scrolled-1440.png` });
  if (hasMode && (await toBottom.count())) { await toBottom.click(); await page.waitForTimeout(700); const d = await sc.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight); ok('button returns to the bottom', d < 90, `${Math.round(d)}px from bottom`); }
  // stop
  const stop = page.getByLabel('Stop generating');
  if (await stop.count()) {
    await stop.click(); await page.waitForTimeout(800);
    const st = await (await fetch('http://127.0.0.1:3000/__stats')).json();
    ok('stop propagates: server saw the connection abort', st.aborted >= 1, JSON.stringify(st));
    ok('composer restored after stop (send shown for the kept draft)', (await page.getByLabel('Send message').count()) === 1 && (await ta.inputValue()) === 'my next question');
    const txt = await page.locator('.bw-actions').count();
    ok('partial answer preserved after stop', (await page.getByText('Here is a longer answer').count()) >= 1);
  }
  await page.screenshot({ path: `shots/${TAG}-stopped-1440.png` });
  // finish a second answer fully, then actions
  await ta.fill('second question'); await ta.press('Enter');
  await page.waitForFunction(() => !document.querySelector('[aria-label="Stop generating"]'), null, { timeout: 40000 });
  await page.waitForTimeout(500);
  ok('composer back to normal when generation finishes', (await page.getByLabel('Stop generating').count()) === 0);
  const labels = ['Copy', 'Good response', 'Bad response', 'Read aloud', 'Share', 'More options', 'Try again'];
  const present = {}; for (const l of labels) present[l] = (await page.getByLabel(l, { exact: true }).count()) > 0;
  ok('response actions present', labels.filter((l) => l !== 'Read aloud').every((l) => present[l]), JSON.stringify(present));
  await page.screenshot({ path: `shots/${TAG}-done-1440.png` });
  // offline
  await ctx.setOffline(true); await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await ta.fill('offline message'); await page.waitForTimeout(300);
  if (hasMode) { ok('offline shows a notice and disables send', (await page.getByText(/You are offline/).count()) === 1 && (await page.getByLabel('Send message').isDisabled())); }
  await page.screenshot({ path: `shots/${TAG}-offline-1440.png` });
  await ctx.setOffline(false); await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForTimeout(300);
  if (hasMode) ok('back online: send enabled again', await page.getByLabel('Send message').isEnabled());
  // failure
  await ta.fill('please fail'); await ta.press('Enter'); await page.waitForTimeout(1800);
  ok('after an API failure the composer is usable', (await page.getByLabel('Stop generating').count()) === 0);
  await page.screenshot({ path: `shots/${TAG}-error-1440.png` });
  // viewports
  for (const w of [320, 375, 390, 768, 1024, 1440]) {
    const p2 = await ctx.newPage(); await p2.setViewportSize({ width: w, height: w < 500 ? 700 : 900 });
    await p2.goto(BASE + '/chat'); await p2.getByText('How can I help?').waitFor({ timeout: 20000 }); await p2.waitForTimeout(500);
    const ov = await p2.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    const cb = hasMode ? await p2.locator('[data-composer-mode]').boundingBox() : null;
    ok(`viewport ${w}: no horizontal overflow`, ov.sw <= ov.iw, `${ov.sw}/${ov.iw}`);
    if (cb) ok(`viewport ${w}: composer inside the screen`, cb.x >= 0 && cb.x + cb.width <= w + 0.5 && cb.width <= 770, `x=${Math.round(cb.x)} w=${Math.round(cb.width)}`);
    await p2.screenshot({ path: `shots/${TAG}-home-${w}.png` }); await p2.close();
  }
  ok('no uncaught page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
  require('fs').writeFileSync(`results-${TAG}.json`, JSON.stringify(out, null, 1));
  await browser.close();
})();
