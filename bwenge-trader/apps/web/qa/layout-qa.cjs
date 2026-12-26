// Real-browser check of the adjustable layout. Needs the dev server (vite --port 5174) or BASE.
const { chromium } = require('playwright'); const BASE = process.env.BASE || 'http://127.0.0.1:5174/'; const OUT = process.env.SHOTS || '/tmp';
let bad = 0; const ok = (n, c, x = '') => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}${x ? ' ' + x : ''}`); if (!c) bad++; };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1440, height: 860 } }); const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.side'); await p.waitForTimeout(800);
  const w = async (sel) => (await p.locator(sel).boundingBox());
  let side = await w('.side'); ok('starts docked right at ~320px', Math.abs(side.width - 320) < 4, String(side.width));
  const h = await w('.handle'); await p.mouse.move(h.x + h.width / 2, h.y + h.height / 2); await p.mouse.down(); await p.mouse.move(h.x - 160, h.y + 40, { steps: 8 }); await p.mouse.up();
  side = await w('.side'); ok('dragging the handle widens the panel', side.width > 460, String(side.width));
  const chart = await w('.chartcol'); ok('chart shrinks to make room', chart.width < 1440 - 500, String(chart.width));
  await p.reload(); await p.waitForSelector('.side'); side = await w('.side'); ok('width is remembered after reload', side.width > 460, String(side.width));
  await p.locator('.handle').dblclick(); side = await w('.side'); ok('double-click resets', Math.abs(side.width - 320) < 4, String(side.width));
  await p.locator('.handle').focus(); await p.keyboard.press('ArrowLeft'); side = await w('.side'); ok('arrow keys resize', Math.abs(side.width - 344) < 4, String(side.width));
  await p.getByRole('button', { name: 'View', exact: true }).click(); await p.getByLabel('Panel left').click(); side = await w('.side'); ok('can dock left', side.x < 5);
  await p.getByRole('button', { name: 'View', exact: true }).click(); await p.getByLabel('Panel bottom').click(); side = await w('.side'); ok('can dock bottom', side.y > 400 && side.width > 1380, `${side.y} ${side.width}`);
  await p.screenshot({ path: `${OUT}/dock-bottom.png` });
  await p.getByRole('button', { name: 'View', exact: true }).click(); await p.getByLabel('Panel right').click(); await p.getByRole('button', { name: 'View', exact: true }).click(); await p.getByLabel('Hide panel').click(); ok('can hide the panel', (await p.locator('.side').count()) === 0 || !(await p.locator('.side').isVisible()));
  await p.getByRole('button', { name: 'View', exact: true }).click(); await p.getByLabel('Show panel').click(); ok('and show it again', await p.locator('.side').isVisible());
  const rail = p.getByRole('tab', { name: 'Paper' }); await rail.click(); ok('a rail icon opens its panel', (await p.locator('.ptitle').innerText()) === 'Paper'); await rail.click(); ok('the same icon closes the panel and the rail stays', !(await p.locator('.side').isVisible()) && await rail.isVisible()); await rail.click(); ok('and opens it again', await p.locator('.side').isVisible());
  await p.screenshot({ path: `${OUT}/dock-right.png` });
  ok('no page errors', errs.length === 0, errs.join('|')); await b.close(); process.exit(bad ? 1 : 0);
})();
