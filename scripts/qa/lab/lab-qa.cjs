const { chromium } = require('playwright');
const fs = require('fs');
const BASE = process.env.BASE || 'http://127.0.0.1:5199';
const out = []; const ok = (n, p, i = '') => { out.push(p); console.log(p ? 'PASS' : 'FAIL', n, i); };
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, permissions: ['microphone'] });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(BASE + '/lab'); await page.getByText('3D Lab').first().waitFor({ timeout: 25000 });
  await page.waitForTimeout(2500);
  const canvas = page.locator('[data-testid=lab-view] canvas').first();
  const px = async () => canvas.evaluate((c) => { const o = document.createElement('canvas'); o.width = 64; o.height = 64; const x = o.getContext('2d'); x.drawImage(c, 0, 0, 64, 64); const d = x.getImageData(0, 0, 64, 64).data; let s = 0, n = 0; for (let i = 0; i < d.length; i += 4) { s += d[i] + d[i + 1] + d[i + 2]; if (d[i + 3] > 0) n++; } return { sum: s, drawn: n }; });
  const a = await px(); ok('3D view draws something (WebGL works)', a.drawn > 200, JSON.stringify(a));
  await page.screenshot({ path: 'shots/lab-heart.png' });
  const labels = await page.locator('button:has-text("Left ventricle")').count(); ok('pins are shown for labelled parts', labels >= 1);
  // animation changes the picture over time
  await page.getByLabel('Pause').click(); await page.getByLabel('Time').fill('0.2'); await page.waitForTimeout(300); const t1 = await px();
  await page.getByLabel('Time').fill('1.6'); await page.waitForTimeout(300); const t2 = await px();
  ok('picture differs between two moments of the heartbeat', t1.sum !== t2.sum, `${t1.sum} vs ${t2.sum}`);
  // layers
  const before = await px(); await page.getByRole('button', { name: 'Muscle', exact: true }).click(); await page.waitForTimeout(300); const after = await px();
  ok('hiding a layer changes the view', before.sum !== after.sum); await page.getByRole('button', { name: 'Muscle', exact: true }).click();
  // pick a part
  await page.getByRole('button', { name: 'Left ventricle' }).first().click(); await page.waitForTimeout(200);
  ok('selecting a part shows what it does', (await page.getByText(/ventricle/i).count()) > 2);
  // lesson
  await page.getByRole('button', { name: 'Lesson', exact: true }).click(); await page.getByLabel('Play').click(); await page.waitForTimeout(1200);
  ok('lesson shows the step caption', (await page.locator('[data-testid=lab-view] >> text=/^1\\./').count()) === 1);
  await page.screenshot({ path: 'shots/lab-lesson.png' });
  // quiz
  // drawing
  await page.getByLabel('Draw').click(); const box = await canvas.boundingBox();
  await page.mouse.move(box.x + 200, box.y + 200); await page.mouse.down(); await page.mouse.move(box.x + 320, box.y + 260, { steps: 8 }); await page.mouse.up();
  const ink = await page.locator('[data-testid=lab-view] canvas').nth(1).evaluate((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; });
  ok('drawing leaves ink on the overlay', ink > 100, `${ink}px`);
  await page.getByLabel('Undo').click(); const ink2 = await page.locator('[data-testid=lab-view] canvas').nth(1).evaluate((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; });
  ok('undo removes it', ink2 === 0); await page.getByLabel('Draw').click();
  // AI
  await page.locator('#lab-topic').fill('how a water pump works'); await page.getByRole('button', { name: /Build/ }).click();
  await page.getByText('Building Body').waitFor({ timeout: 5000 }); ok('progress shows the stage being built', true);
  await page.getByRole('tab', { name: 'Water pump' }).waitFor({ timeout: 8000 }); ok('the draft appears as a tab while building', true);
  await page.waitForFunction(() => document.querySelectorAll('[role=status] li svg.lucide-check').length >= 3, null, { timeout: 8000 }); ok('requested details tick off as they are built', true);
  await page.getByText('Details 2/2').waitFor({ timeout: 8000 }); ok('details counter shows 2/2 when done', true);
  const req = await (await fetch('http://127.0.0.1:3000/__calls')).json(); ok('request carried topic and web-search flag', req[0]?.topic === 'how a water pump works' && req[0]?.search === true);
  ok('sources are listed as links', (await page.locator('a[href="https://example.org/pumps"]').count()) === 1);
  await page.waitForTimeout(800); await page.screenshot({ path: 'shots/lab-ai.png' });
  // photo
  fs.writeFileSync('shots/photo.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFklEQVR4nGP8z8Dwn4EIwESMolGF5AEAvt4CCrhPjdUAAAAASUVORK5CYII=', 'base64'));
  await page.locator('input[type=file]').setInputFiles('shots/photo.png'); await page.getByRole('button', { name: 'Picture' }).click(); await page.waitForTimeout(700);
  ok('a photo can be placed in the scene', (await page.getByRole('button', { name: 'Photos', exact: true }).count()) === 1);
  // record
  await page.getByRole('button', { name: 'Record' }).click(); await page.waitForTimeout(3000);
  await page.getByRole('button', { name: /Stop/ }).click(); await page.locator('video[controls]').waitFor({ timeout: 10000 });
  const info = await page.locator('video[controls]').evaluate(async (v) => { const b = await (await fetch(v.src)).blob(); return { size: b.size, type: b.type }; });
  ok('recording produced a video file', info.size > 5000, JSON.stringify(info));
  ok('no page errors', errors.filter((e) => !/favicon|net::|Failed to load resource/.test(e)).length === 0, errors.slice(0, 3).join(' | '));
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(600); await page.screenshot({ path: 'shots/lab-mobile.png' });
  await browser.close(); process.exit(out.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
