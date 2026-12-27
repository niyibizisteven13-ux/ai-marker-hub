import '@fontsource-variable/geist';
import './welcome.css';

interface Market { id: string; name: string; digits: number; price: number; change: number | null; open: boolean }
interface Next { time: number; title: string; forecast?: string; previous?: string; about: { name: string; higher: Array<{ id: string; way: 'up' | 'down' | 'mixed' }> } }
interface Public { count: number; markets: Market[]; chart: { id: string; tf: string; candles: number[][] } | null; next: Next | null; plans: Array<{ name: string; usd: number; ai: number }> }
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T, el = (tag: string, text = '', cls = '') => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
const GREEN = '#3ecf8e', RED = '#ff6b6b', NAME: Record<string, string> = { USD: 'Dollar', XAUUSD: 'Gold', US500: 'S&P 500', BTCUSD: 'Bitcoin', EURUSD: 'EUR/USD', GBPUSD: 'GBP/USD', USDJPY: 'USD/JPY' };
/** What one unit of a market is called. */
const UNIT: Record<string, [string, number]> = { XAUUSD: ['ounces of gold', 2], BTCUSD: ['bitcoin', 4], ETHUSD: ['ether', 3], EURUSD: ['euros', 0], USOIL: ['barrels', 1], NVDA: ['shares', 2], US500: ['index units', 3] }, RISK = 10;
const live = $('live'), canvas = $<HTMLCanvasElement>('chart'), slider = $<HTMLInputElement>('stop'), read = $('read');
let data: Public | null = null, want = '', off = -0.45, touched = false;

const market = () => data?.markets.find((m) => m.id === data?.chart?.id), text = (n: number, d: number) => n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
/** The candles as they are now, and over them the trade the visitor is planning: see-through, so nothing real is hidden. */
function draw() {
  const m = market(), all = data?.chart?.candles; if (!m || !all?.length) return;
  const W = canvas.clientWidth, H = canvas.clientHeight, dpr = Math.min(3, devicePixelRatio || 1); if (!W || !H) return; if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
  const g = canvas.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const phone = W < 760, step = phone ? 7 : Math.max(9, W / 150), foot = phone ? 96 : 124, room = W * (phone ? 0.3 : 0.24), n = Math.min(all.length, Math.ceil((W - room) / step)), c = all.slice(-n).map((x) => [...x]), last = c[c.length - 1]!; last[4] = m.price; last[2] = Math.max(last[2]!, m.price); last[3] = Math.min(last[3]!, m.price);
  const hi = Math.max(...c.map((x) => x[2]!)), lo = Math.min(...c.map((x) => x[3]!)), reach = (hi - lo) * 0.5, stop = m.price + off * reach, target = m.price - off * reach * 2, top = Math.max(hi, stop, target), low = Math.min(lo, stop, target), y = (p: number) => 26 + ((top - p) / (top - low)) * (H - 26 - foot), x0 = W - room - n * step;
  const left = W - room - step * (phone ? 5 : 8), right = W, box = (a: number, b: number, color: string) => { g.fillStyle = color; g.fillRect(left, Math.min(y(a), y(b)), right - left, Math.abs(y(a) - y(b))); };
  box(m.price, target, 'rgba(62,207,142,.11)'); box(m.price, stop, 'rgba(255,107,107,.13)');
  c.forEach((k, i) => { const up = k[4]! >= k[1]!, x = x0 + i * step + step / 2, w = Math.max(3, Math.round(step * 0.62)), fade = Math.min(1, 0.12 + (i / n) * 1.5); g.globalAlpha = fade; g.fillStyle = up ? '#f2f2f2' : '#5e5e5e'; g.fillRect(Math.round(x) - 0.5, y(k[2]!), 1, y(k[3]!) - y(k[2]!)); g.fillRect(Math.round(x - w / 2), Math.min(y(k[1]!), y(k[4]!)), w, Math.max(1, Math.abs(y(k[1]!) - y(k[4]!)))); }); g.globalAlpha = 1;
  const line = (p: number, color: string, word: string, dash: number[] = []) => { g.strokeStyle = color; g.lineWidth = 1.5; g.setLineDash(dash); g.beginPath(); g.moveTo(left, y(p)); g.lineTo(right, y(p)); g.stroke(); g.setLineDash([]); g.font = `600 ${phone ? 13 : 15}px "Geist Variable", sans-serif`; g.textAlign = 'right'; g.lineWidth = 4; g.strokeStyle = 'rgba(0,0,0,.75)'; g.lineJoin = 'round'; const t = `${word} ${text(p, m.digits)}`, ty = y(p) + (p < m.price ? 20 : -9); g.strokeText(t, W - 18, ty); g.fillStyle = color; g.fillText(t, W - 18, ty); };
  line(target, GREEN, 'Target'); line(m.price, '#fff', off < 0 ? 'Buy' : 'Sell', [2, 4]); line(stop, RED, 'Stop');
  const sy = y(stop), hx = left; g.fillStyle = '#000'; g.strokeStyle = RED; g.lineWidth = 2; g.beginPath(); g.arc(hx, sy, 10, 0, 7); g.fill(); g.stroke(); g.lineWidth = 1.6; g.beginPath(); g.moveTo(hx - 3, sy - 2.2); g.lineTo(hx, sy - 5); g.lineTo(hx + 3, sy - 2.2); g.moveTo(hx - 3, sy + 2.2); g.lineTo(hx, sy + 5); g.lineTo(hx + 3, sy + 2.2); g.stroke();
  geo = { hx, sy, of: (py: number) => { const p = top - ((py - 26) / (H - 26 - foot)) * (top - low); return (p - m.price) / reach; } };
  const [unit, d] = UNIT[m.id] ?? ['units', 2], size = RISK / Math.abs(m.price - stop); read.replaceChildren('With $1,000, risking 1%: ', el('b', `${off < 0 ? 'buy' : 'sell'} ${text(size, d)} ${unit}`), '. ', el('span', `Lose $${RISK}`, 'r'), ' or ', el('span', `make $${RISK * 2}`, 'g'), '.', el('small', touched ? 'Before costs. A plan, not a signal.' : 'Drag the stop. These are live prices.'));
}
let geo: { hx: number; sy: number; of: (y: number) => number } | null = null;
const move = (v: number) => { off = Math.max(-1, Math.min(1, v)); if (Math.abs(off) < 0.08) off = off < 0 ? -0.08 : 0.08; touched = true; slider.value = String(Math.round(off * 100)); draw(); };
/** While a finger moves, the scale stands still; otherwise the line would run away from it. */
let held: ((y: number) => number) | null = null;
canvas.addEventListener('pointerdown', (e) => { if (!geo) return; const near = Math.abs(e.offsetY - geo.sy) < 34 && e.offsetX > geo.hx - 34; if (!near && e.pointerType !== 'mouse') return; held = geo.of; canvas.setPointerCapture(e.pointerId); move(held(e.offsetY)); });
canvas.addEventListener('pointermove', (e) => { if (held) move(held(e.offsetY)); }); for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, () => { held = null; });
canvas.addEventListener('touchstart', (e) => { const t = e.touches[0]!, r = canvas.getBoundingClientRect(); if (geo && Math.abs(t.clientY - r.top - geo.sy) < 34 && t.clientX - r.left > geo.hx - 34) e.preventDefault(); }, { passive: false });
slider.addEventListener('input', () => move(Number(slider.value) / 100));

function picks() {
  const box = $('picks'); box.replaceChildren(...data!.markets.map((m) => { const b = el('button', m.name, m.id === data!.chart?.id ? 'on' : '') as HTMLButtonElement; b.setAttribute('aria-pressed', String(m.id === data!.chart?.id)); b.append(el('span', text(m.price, m.digits))); b.onclick = () => { want = m.id; void load(); }; return b; }));
}
const left = (ms: number) => { const m = Math.max(0, Math.floor(ms / 60_000)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60); return d ? `${d}d ${h}h` : h ? `${h}h ${m % 60}m` : `${m}m`; };
function next() {
  const box = $('next'), n = data!.next; box.hidden = !n || n.time < Date.now(); if (box.hidden || !n) return;
  const head = el('div'), dl = el('dl'), row = (k: string, ...v: Array<string | Node>) => { const d = el('div'), dd = el('dd'); dd.append(...v); d.append(el('dt', k), dd); dl.append(d); }, go = (flip: boolean) => n.about.higher.filter((m) => m.way !== 'mixed').slice(0, 3).map((m) => { const up = (m.way === 'up') !== flip, s = el('span', NAME[m.id] ?? m.id, up ? 'up' : 'down'); s.append(el('i', up ? '↑' : '↓')); return s; });
  const t = el('time', left(n.time - Date.now())); t.setAttribute('datetime', new Date(n.time).toISOString()); head.append(el('small', 'Next big number'), el('h2', n.about.name), t); if (n.forecast) row('Expected', n.forecast); if (n.previous) row('Last time', n.previous); row('If higher, usually', ...go(false)); row('If lower, usually', ...go(true)); box.replaceChildren(head, dl);
}
function plans() { const ul = $('plans'); while (ul.children.length > 1) ul.lastElementChild!.remove(); for (const p of data!.plans) { const li = el('li'), s = el('span', `$${p.usd}`); s.append(el('small', 'a month')); li.append(el('b', p.name), s, el('p', `Every signal, ${p.ai} AI answers a month, no ads.`)); ul.append(li); } }
let ruled = '';
async function load() {
  try { const r = await fetch(`/api/public${want ? `?chart=${encodeURIComponent(want)}` : ''}`); if (!r.ok) return; data = await r.json() as Public; } catch { return; }
  live.hidden = !data.chart?.candles.length; if (!live.hidden) { picks(); draw(); } next(); const p = JSON.stringify(data.plans); if (p !== ruled) { ruled = p; plans(); }
}
void load(); setInterval(() => { if (!document.hidden && !held) void load(); }, 5000); new ResizeObserver(draw).observe(canvas); void document.fonts?.ready.then(draw);

// Signing in is on this page: the same links lead to the field, and the password form takes the place of the email one.
const sign = $('sign'), mail = sign.querySelector<HTMLFormElement>('.byemail')!, pass = sign.querySelector<HTMLFormElement>('.bypass')!, swap = $<HTMLAnchorElement>('swap'), canMail = (sign.dataset.ways ?? '').split(' ').includes('email');
const field = () => (pass.hidden ? canMail ? mail : null : pass)?.querySelector('input') ?? null;
swap.addEventListener('click', (e) => { e.preventDefault(); const typed = field()?.value ?? ''; pass.hidden = !pass.hidden; mail.hidden = !pass.hidden; swap.textContent = pass.hidden ? 'Password' : canMail ? 'Email code' : 'Back'; const f = field(); if (f) { f.value = typed; f.focus(); } });
for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href="/login"]')) a.addEventListener('click', (e) => { const f = field(); if (!f || e.metaKey || e.ctrlKey) return; e.preventDefault(); scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); f.focus({ preventScroll: true }); });
for (const f of [mail, pass]) f.addEventListener('submit', () => { const b = f.querySelector('button')!; setTimeout(() => { b.disabled = true; b.textContent = 'One moment'; }); }); addEventListener('pageshow', () => { for (const f of [mail, pass]) { const b = f.querySelector('button')!; b.disabled = false; b.textContent = f === mail ? 'Start free' : 'Sign in'; } });

/** How the bot waits, drawn, not a record of a trade: a quiet range, an order on each side, one fills and the other goes. */
const SHOW = [[52, 40, 43], [43, 47, 60], [58, 50, 48], [48, 55, 57], [55, 46, 44], [46, 49, 52], [49, 45, 43], [45, 52, 54], [52, 48, 46], [48, 51, 53], [51, 47, 45], [47, 50, 53], [50, 46, 45], [46, 51, 53], [51, 54, 56], [54, 69, 71], [69, 66, 73], [66, 78, 80], [78, 75, 81], [75, 90, 92]], HI = 58.5, LO = 41.5, stage = $<HTMLCanvasElement>('wait');
function wait(t: number) {
  const W = stage.clientWidth, H = stage.clientHeight, dpr = Math.min(3, devicePixelRatio || 1); if (!W) return; if (stage.width !== Math.round(W * dpr)) { stage.width = Math.round(W * dpr); stage.height = Math.round(H * dpr); } const g = stage.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const y = (p: number) => H - ((p - 22) / 76) * H, room = Math.min(190, W * 0.34), step = (W - room) / SHOW.length, at = Math.min(SHOW.length, t), filled = at >= 15.55, gone = Math.max(0, Math.min(1, (at - 15.55) / 1.2)), shown = Math.max(0, Math.min(1, (at - 9) / 1.5));
  g.fillStyle = `rgba(255,255,255,${0.055 * shown})`; g.fillRect(step * 5, y(57), step * 10, y(42.4) - y(57));
  SHOW.forEach(([o, c, x], i) => { const f = Math.max(0, Math.min(1, at - i)); if (!f) return; const cl = o! + (c! - o!) * f, up = cl >= o!, hi = Math.max(o!, cl) + (up ? 1.6 : 1) * f, lo = Math.min(o!, cl, f > 0.5 ? Math.min(x!, o!, c!) : o!) - 0.6 * f, px = i * step + step / 2, w = Math.max(4, step * 0.6); g.fillStyle = up ? '#f2f2f2' : '#5e5e5e'; g.fillRect(px - 0.75, y(hi), 1.5, y(lo) - y(hi)); g.fillRect(px - w / 2, y(Math.max(o!, cl)), w, Math.max(1.5, y(Math.min(o!, cl)) - y(Math.max(o!, cl)))); });
  const line = (p: number, color: string, word: string, a: number, solid = false) => { if (a <= 0) return; g.globalAlpha = a; g.strokeStyle = color; g.lineWidth = 1.5; g.setLineDash(solid ? [] : [7, 6]); g.beginPath(); g.moveTo(step * (solid ? 15 : 9), y(p)); g.lineTo(W, y(p)); g.stroke(); g.setLineDash([]); g.font = `600 ${W < 560 ? 13 : 15}px "Geist Variable", sans-serif`; g.textAlign = 'right'; g.fillStyle = color; g.fillText(word, W - 18, y(p) - 9); g.globalAlpha = 1; };
  line(HI, '#fff', filled ? 'Bought' : 'Buy stop', shown, filled); line(LO, '#fff', gone ? 'Sell stop, off' : 'Sell stop', shown * (1 - gone * 0.72)); if (filled) line(88, GREEN, 'Target', gone, true);
}
const still = matchMedia('(prefers-reduced-motion:reduce)').matches; let from = 0, seen = false; const LOOP = 11_500;
const play = (n: number) => { if (!seen) return; if (!from) from = n; wait(((n - from) % LOOP) / 400); requestAnimationFrame(play); };
if (still) new ResizeObserver(() => wait(99)).observe(stage); else new IntersectionObserver(([e]) => { const was = seen; seen = !!e?.isIntersecting; if (seen && !was) { from = 0; requestAnimationFrame(play); } }, { threshold: 0.25 }).observe(stage);
