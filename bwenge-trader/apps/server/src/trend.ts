import type { Candle } from '@bwenge/engine';

/**
 * The bot's trend brain. Once a day it looks at every coin's last 1, 4 and 13 weeks, buys a little of each one that points up,
 * stays out of the rest, and holds less of what is about to move a lot. Paper money only, in a book of its own: nothing here can reach a broker.
 * `brain/trend.ts` trains the forecast of the move and tests these same functions on the past, so the test and the live bot cannot drift apart.
 */
export const DAY = 86_400_000;
export const RULES = { looks: [7, 28, 90], /** The daily move each coin is sized for. */ daily: 0.02, /** Charged on every change: fee and spread together. */ cost: 0.001, /** Emergency stop, in expected weekly moves. */ stop: 3, /** A change smaller than this part of the holding is not worth its fee. */ band: 0.1, /** Sell short when it points down. Off: it did worse on the past, and borrowing costs money the test cannot see. */ sells: false, history: 640 };

/** One finished day (UTC) of a coin: its close, and how far it moved inside the day (the square root of its summed squared 4-hour returns). */
export interface DayBar { day: number; close: number; move: number }
/** Whole days only: a day with fewer than six 4-hour candles is left out. */
export function daysOf(h4: Candle[]): DayBar[] {
  const out: DayBar[] = []; let day = -1, n = 0, sum = 0;
  h4.forEach((c, i) => { const d = Math.floor(c.time / DAY); if (d !== day) { day = d; n = 0; sum = 0; } const r = Math.log(c.close / (h4[i - 1]?.close ?? c.open)); n++; sum += r * r; if (n === 6) out.push({ day, close: c.close, move: Math.sqrt(sum) }); });
  return out;
}
/** What is known about the size of the next week's moves, at `i`. Null while there is too little, or a hole in the days. */
export function signs(d: DayBar[], i: number): number[] | null {
  if (i < 30 || d[i]!.day - d[i - 30]!.day !== 30) return null; const rms = (n: number) => { let s = 0; for (let k = i - n + 1; k <= i; k++) s += d[k]!.move ** 2; return Math.sqrt(s / n); };
  const x = [d[i]!.move, rms(7), rms(30)]; return x.every((v) => v > 0) ? [1, ...x.map(Math.log), Math.max(0, -Math.log(d[i]!.close / d[i - 7]!.close))] : null;
}
/** One lesson for the forecast: what was known on a day, and the size of the days in the week after it. */
export interface MoveRow { day: number; x: number[]; y: number }
export const rowsOf = (d: DayBar[]): MoveRow[] => d.flatMap((b, i) => { const x = signs(d, i), end = d[i + 7]; if (!x || !end || end.day - b.day !== 7) return []; let s = 0; for (let k = 1; k <= 7; k++) s += d[i + k]!.move ** 2; return s > 0 ? [{ day: b.day, x, y: Math.log(Math.sqrt(s / 7)) }] : []; });
export const sayMove = (w: number[], x: number[]) => x.reduce((s, v, k) => s + v * w[k]!, 0);
/** Least squares, with a light pull to zero on everything but the constant. With `half`, a lesson counts half as much for every so many days before `now`. */
export function fitMoves(r: MoveRow[], half?: { days: number; now: number }): number[] {
  const n = r[0]!.x.length, A = Array.from({ length: n }, () => new Array<number>(n + 1).fill(0)); for (const { x, y, day } of r) { const g = half ? 0.5 ** ((half.now - day) / half.days) : 1; for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i]![j]! += g * x[i]! * x[j]!; A[i]![n]! += g * x[i]! * y; } } for (let i = 1; i < n; i++) A[i]![i]! += 1;
  for (let i = 0; i < n; i++) { let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(A[k]![i]!) > Math.abs(A[p]![i]!)) p = k; [A[i], A[p]] = [A[p]!, A[i]!]; for (let k = 0; k < n; k++) if (k !== i) { const f = A[k]![i]! / A[i]![i]!; for (let j = i; j <= n; j++) A[k]![j]! -= f * A[i]![j]!; } }
  return A.map((a, i) => a[n]! / a[i]!);
}
/** How the forecast improves itself: it learns again with the newest year counting most, and the last nine weeks, which the new one has not seen, decide. */
export const IMPROVE = { half: 365, test: 63, every: 7 } as const;
/** One lesson: the weights to use from now on (null when the ones in use are as good; the new one must win by more than luck), and how much of the last nine weeks is explained by the one in use after it, by the one before, and by the last month alone. */
export interface MoveLesson { w: number[] | null; score: number; was: number; plain: number }
export function judgeMoves(w: number[], rows: MoveRow[]): MoveLesson | null {
  if (!rows.length) return null; const last = rows.reduce((a, r) => Math.max(a, r.day), 0), cut = last - IMPROVE.test, teach = rows.filter((r) => r.day + 7 <= cut), test = rows.filter((r) => r.day > cut); if (teach.length < 2000 || test.length < 200) return null;
  const next = fitMoves(teach, { days: IMPROVE.half, now: cut }), weeks = new Map<number, number[]>(); for (const r of test) { const k = Math.floor((r.day - cut) / 7), gain = (sayMove(w, r.x) - r.y) ** 2 - (sayMove(next, r.x) - r.y) ** 2; weeks.set(k, [...(weeks.get(k) ?? []), gain]); }
  const avg = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length, g = [...weeks.values()].map(avg), mean = avg(g), err = Math.sqrt(g.reduce((a, b) => a + (b - mean) ** 2, 0) / (g.length * (g.length - 1))), better = mean > err;
  const mid = avg(test.map((r) => r.y)), all = avg(test.map((r) => (r.y - mid) ** 2)) || 1, part = (say: (r: MoveRow) => number) => 1 - avg(test.map((r) => (say(r) - r.y) ** 2)) / all;
  const was = part((r) => sayMove(w, r.x)); return { w: better ? fitMoves(rows, { days: IMPROVE.half, now: last }) : null, score: better ? part((r) => sayMove(next, r.x)) : was, was, plain: part((r) => r.x[3]!) };
}
export const improve = (w: number[], rows: MoveRow[]): number[] | null => judgeMoves(w, rows)?.w ?? null;
/** The trained forecast. */
export interface MoveModel { w: number[]; trainedAt: number; samples: number; /** How much of the difference between weeks it explains on weeks it never saw, next to simply repeating last month. */ score: number; plain: number }
/** The size of a usual day over the next week, as a part of the price. */
export const forecast = (m: MoveModel, x: number[]) => Math.min(0.5, Math.max(0.002, Math.exp(sayMove(m.w, x))));
/** From -1 (every look points down) to 1 (every look points up). */
export function voteOf(d: DayBar[], i: number): number | null { const far = RULES.looks[RULES.looks.length - 1]!; if (i < far || d[i]!.day - d[i - far]!.day !== far) return null; return RULES.looks.reduce((s, n) => s + Math.sign(d[i]!.close - d[i - n]!.close), 0) / RULES.looks.length; }
export interface View { vote: number; /** Usual daily move over the next week. */ daily: number; /** Usual weekly move. */ week: number; /** Part of the coin's equal share, signed. Zero is out. */ size: number }
export function viewOf(m: MoveModel, d: DayBar[], i = d.length - 1): View | null { const v = i < 0 ? null : voteOf(d, i), x = i < 0 ? null : signs(d, i); if (v === null || !x) return null; const daily = forecast(m, x); return { vote: v, daily, week: daily * Math.sqrt(7), size: (RULES.sells ? v : Math.max(0, v)) * Math.min(1, RULES.daily / daily) }; }

export interface Held { units: number; /** Average price paid. */ entry: number; stop: number; since: number }
export interface TrendDone { at: number; symbol: string; long: boolean; entry: number; exit: number; pnl: number; why: 'turned' | 'stopped' }
export interface TrendBook { start: number; since: number; cash: number; fees: number; held: Record<string, Held>; /** Stopped out, and which way: not again until the trend has turned. */ out: Record<string, number>; done: TrendDone[]; /** Equity at the end of each day looked at, next to buying the same coins on the first day and holding. */ curve: Array<{ day: number; equity: number; hold: number }>; first: Record<string, number>; last: number }
export const newTrendBook = (start: number, now: number): TrendBook => ({ start, since: now, cash: start, fees: 0, held: {}, out: {}, done: [], curve: [], first: {}, last: -1 });
type Price = (symbol: string) => number | null;
/** Null when a coin it holds has no price now: a guess would not be a balance. */
export function equityOf(b: TrendBook, price: Price): number | null { let e = b.cash; for (const [s, h] of Object.entries(b.held)) { const p = price(s); if (!(p && p > 0)) return null; e += h.units * p; } return e; }
/** The first day's coins, bought in equal parts and never touched. */
export function holdOf(b: TrendBook, price: Price): number | null { const x = Object.entries(b.first); if (!x.length) return null; let s = 0; for (const [k, p0] of x) { const p = price(k); if (!(p && p > 0)) return null; s += p / p0; } return b.start * (s / x.length); }

function trade(b: TrendBook, s: string, units: number, p: number, now: number, why: TrendDone['why']) {
  const h = b.held[s], had = h?.units ?? 0, change = units - had, fee = Math.abs(change) * p * RULES.cost; b.cash -= change * p + fee; b.fees += fee;
  if (h && (units === 0 || Math.sign(units) !== Math.sign(had))) b.done = [...b.done, { at: now, symbol: s, long: had > 0, entry: h.entry, exit: p, pnl: had * (p - h.entry), why }].slice(-300);
  if (units === 0) { delete b.held[s]; return; } const same = h && Math.sign(had) === Math.sign(units);
  b.held[s] = { units, entry: same ? (Math.abs(units) > Math.abs(had) ? (h.entry * Math.abs(had) + p * Math.abs(change)) / Math.abs(units) : h.entry) : p, stop: h?.stop ?? 0, since: same ? h.since : now };
}
/** The day's one decision. A coin with no fresh view or no price is left as it is. `equal` is how many coins the money is shared between. */
export function rebalance(b: TrendBook, day: number, views: Record<string, View>, price: Price, now: number, equal: number): string[] {
  const eq = equityOf(b, price); if (eq === null || eq <= 0 || day <= b.last) return []; const said: string[] = [];
  if (!Object.keys(b.first).length) for (const s of Object.keys(views)) { const p = price(s); if (p && p > 0) b.first[s] = p; }
  for (const [s, v] of Object.entries(views)) {
    const p = price(s); if (!(p && p > 0)) continue; const way = Math.sign(v.size), h = b.held[s], had = Math.sign(h?.units ?? 0); if (b.out[s] !== undefined) { if (b.out[s] === Math.sign(v.vote)) continue; delete b.out[s]; }
    if (!way) { if (h) { trade(b, s, 0, p, now, 'turned'); said.push(`${s} out`); } continue; }
    const want = (v.size * eq) / equal / p; if (had !== way || Math.abs(want - h!.units) > RULES.band * Math.abs(h!.units)) { trade(b, s, want, p, now, 'turned'); if (had !== way) said.push(`${s} ${way > 0 ? 'buy' : 'sell'}`); }
    const to = b.held[s]; if (to) { const far = p * (1 - way * RULES.stop * v.week); to.stop = had === way && h ? (way > 0 ? Math.max(h.stop, far) : Math.min(h.stop, far)) : far; if (to.stop <= 0) to.stop = p * 0.1; }
  }
  b.last = day; const e = equityOf(b, price), hold = holdOf(b, price); if (e !== null && hold !== null) b.curve = [...b.curve, { day, equity: Math.round(e * 100) / 100, hold: Math.round(hold * 100) / 100 }].slice(-1500); return said;
}
/** Closes a coin whose price went through its emergency stop. `p` is the price it would really get. */
export function stopOut(b: TrendBook, s: string, p: number, now: number): TrendDone | null { const h = b.held[s]; if (!h || !(p > 0) || (h.units > 0 ? p > h.stop : p < h.stop)) return null; const way = Math.sign(h.units); trade(b, s, 0, p, now, 'stopped'); b.out[s] = way; return b.done[b.done.length - 1]!; }
