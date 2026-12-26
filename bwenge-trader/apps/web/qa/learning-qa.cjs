// The Learning section of the AI bot page, with a mocked API. Needs the dev server (vite --port 5174).
const { chromium } = require('playwright'); const BASE = process.env.BASE || 'http://127.0.0.1:5174/'; const OUT = process.env.SHOTS || '/tmp'; let bad = 0; const ok = (n, c, x = '') => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}${x ? ' ' + x : ''}`); if (!c) bad++; };
const st = (n, a) => ({ n, avgR: a, sd: 1, winRate: 0.5, lo90: a - 0.2, hi90: a + 0.2 });
const pst = { trades: 0, wins: 0, winRate: 0, ci: [0, 1], avgR: 0, totalR: 0, profitFactor: null, maxDrawdownR: 0, reliable: false, curve: [0] };
const BOT = { canControl: false, config: { on: true, riskPercent: 1, dailyLossR: 3, brains: { model: true, engine: true } }, markets: ['XAUUSD'], account: { balance: 10000, equity: 10000, floating: 0, start: 10000, riskPercent: 1, autoFollow: {}, open: [], closed: [], ideas: {}, score: { ai: pst, engine: pst, manual: pst, all: pst } }, verdict: 'Too early to judge.', todayR: 0, byBrain: { model: pst, engine: pst }, byMarket: { XAUUSD: pst }, models: { XAUUSD: { info: null, note: 'Not trained.', outlook: null, rules: { stopAtr: 1.5, rr: 1.5, maxBars: 48 } } }, activity: [],
  learning: { on: true, champion: { stopAtr: 1.5, rr: 1.5, maxBars: 48, minEdge: 0.04, requireUseful: true }, championStat: st(40, 0.1), lessons: 312, taught: 280,
    variants: [{ id: 'twin', label: 'Champion twin', stopAtr: 1.5, rr: 1.5, maxBars: 48, control: false, stat: st(90, 0.1), open: 1 }, { id: 'wide', label: 'Wide stop', stopAtr: 2, rr: 1.5, maxBars: 48, control: false, stat: st(88, 0.15), open: 0 }, { id: 'control', label: 'Random side', stopAtr: 1.5, rr: 1.5, maxBars: 48, control: true, stat: st(85, -0.05), open: 0 }],
    rules: [{ key: 'session=asia', kind: 'avoid', n: 40, avgR: -0.3, winRate: 0.3, lo90: -0.5, hi90: -0.1, text: 'Skip the Asia session', since: 1 }],
    diary: [{ day: '2026-12-14', headline: 'Lost 2 of 3, learned one thing', lines: ['Two losses reversed after working.'] }], events: [{ at: 1, kind: 'promote', text: 'Wide stop took over as champion.' }], causes: { stopped_fast: 5, against_trend: 3 }, recent: [] } };
(async () => {
  const b = await chromium.launch(); const errs = []; const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); p.on('pageerror', (e) => { console.log('PAGEERR', e.message); errs.push(e.message); });
  await p.route('**/api/me', (r) => r.fulfill({ json: { owner: false, email: 'a@b.co' } })); await p.route('**/api/bot', (r) => r.fulfill({ json: BOT }));
  await p.goto(BASE); await p.getByRole('button', { name: 'More panels' }).click(); await p.locator('.railmore .mrow', { hasText: 'Bot' }).click(); await p.waitForTimeout(1500); await p.getByTestId('learning').waitFor({ timeout: 5000 }); const t = await p.getByTestId('learning').innerText();
  ok('shows lessons and the champion', t.includes('312 lessons') && t.includes('1.5 ATR stop'));
  ok('shows the rule and the diary', t.includes('Asia session') && t.includes('Lost 2 of 3'));
  ok('shows why trades lose and the leaderboard', t.includes('Stopped within two candles') && t.includes('Random side') && t.includes('Champion twin'));
  ok('says the model beats the random control', t.includes('has some skill'));
  await p.screenshot({ path: `${OUT}/learning.png` }); ok('no page errors', errs.length === 0, errs.join()); await b.close(); process.exit(bad ? 1 : 0);
})();
