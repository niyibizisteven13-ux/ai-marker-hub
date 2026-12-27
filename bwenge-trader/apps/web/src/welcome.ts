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
  if (data.count > 1) $('lead').textContent = `Live charts, signals and AI for ${data.count} markets: forex, gold, crypto and stocks.`;
  live.hidden = !data.chart?.candles.length; if (!live.hidden) { picks(); draw(); } next(); const p = JSON.stringify(data.plans); if (p !== ruled) { ruled = p; plans(); }
}
void load(); setInterval(() => { if (!document.hidden && !held) void load(); }, 5000); new ResizeObserver(draw).observe(canvas); void document.fonts?.ready.then(draw);
