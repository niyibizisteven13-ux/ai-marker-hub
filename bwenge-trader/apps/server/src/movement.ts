import { askForest, chance, growForest, sound, trim, type Forest } from './forest.js';

/**
 * The movement specialist: it learns one thing only, how a coin moves. How far over the next day (it is good at that) and which way over the next 12 hours (a little better
 * than a coin flip, and only when it is sure). It studies hourly candles of every coin together. `brain/movement.ts` tests these same functions on months they never saw, so the test and the live one cannot drift apart.
 * Paper only: nothing here can reach a broker.
 */
export const HOUR = 3_600_000, DAY = 24 * HOUR, /** How far is said for a day ahead. */ AHEAD = 24, /** Which way is said for half a day: on months it never saw that held up better than a day, 4 hours or a week. */ WAY = 12;
export const MOVE = { /** Hours it looks back over. */ back: 700, /** One example every so many hours. */ step: 6, /** Fee, spread and slip, in and out. */ cost: 0.0015, /** It speaks on the surest tenth only. */ surest: 0.9, /** Days no version has studied, kept to compare them on. */ held: 28, /** Days between lessons. */ every: 7, /** Five years. */ hours: 44_000 };
const LOOKS = [1, 4, 12, 24, 72, 168, 672], CALM = [4, 24, 72, 168, 672], BUSY = [1, 4, 24, 168], PLACE = [24, 168, 672];
export const WIDTH = LOOKS.length * 4 + CALM.length * 2 + BUSY.length + PLACE.length + 2;

/** One coin's candles: five numbers an hour, being the time, high, low, close and volume. */
export type Bars = Float64Array;
export const barsOf = (c: Array<{ time: number; high: number; low: number; close: number; volume?: number }>): Bars => { const b = new Float64Array(c.length * 5); c.forEach((x, i) => { b.set([x.time, x.high, x.low, x.close, x.volume ?? 0], i * 5); }); return b; };
interface Line { from: number; to: number; high: Float64Array; low: Float64Array; close: Float64Array; vol: Float64Array; /** Sums from the start: of the moves, of their squares, and of the volume. */ s: Float64Array; q: Float64Array; w: Float64Array }
export interface Grid { t0: number; n: number; coins: Map<string, Line>; s: Float64Array; q: Float64Array }
/** All coins on one clock. An hour without a candle counts as an hour without a move. */
export function gridOf(all: Record<string, Bars>): Grid {
  let t0 = Infinity, end = 0; for (const b of Object.values(all)) if (b.length) { t0 = Math.min(t0, b[0]!); end = Math.max(end, b[b.length - 5]!); }
  const n = end ? Math.round((end - t0) / HOUR) + 1 : 0, coins = new Map<string, Line>(), sum = new Float64Array(n), cnt = new Float64Array(n);
  for (const [id, b] of Object.entries(all)) {
    if (!b.length) continue; const at = (i: number) => Math.round((b[i * 5]! - t0) / HOUR), m = b.length / 5, L: Line = { from: at(0), to: at(m - 1), high: new Float64Array(n), low: new Float64Array(n), close: new Float64Array(n), vol: new Float64Array(n), s: new Float64Array(n + 1), q: new Float64Array(n + 1), w: new Float64Array(n + 1) };
    for (let i = 0; i < m; i++) { const j = at(i); L.high[j] = b[i * 5 + 1]!; L.low[j] = b[i * 5 + 2]!; L.close[j] = b[i * 5 + 3]!; L.vol[j] = b[i * 5 + 4]!; }
    for (let j = L.from; j <= L.to; j++) { if (!L.close[j]) L.high[j] = L.low[j] = L.close[j] = L.close[j - 1]!; }
    for (let j = 0; j < n; j++) { const r = j > L.from && j <= L.to ? Math.log(L.close[j]! / L.close[j - 1]!) : 0; L.s[j + 1] = L.s[j]! + r; L.q[j + 1] = L.q[j]! + r * r; L.w[j + 1] = L.w[j]! + L.vol[j]!; if (j > L.from && j <= L.to) { sum[j]! += r; cnt[j]! += 1; } }
    coins.set(id, L);
  }
  const s = new Float64Array(n + 1), q = new Float64Array(n + 1); for (let j = 0; j < n; j++) { const r = cnt[j] ? sum[j]! / cnt[j]! : 0; s[j + 1] = s[j]! + r; q[j + 1] = q[j]! + r * r; } return { t0, n, coins, s, q };
}
const over = (a: Float64Array, i: number, w: number) => a[i + 1]! - a[i + 1 - w]!;
const wild = (g: { s: Float64Array; q: Float64Array }, i: number, w: number) => { const m = over(g.s, i, w) / w; return Math.sqrt(Math.max(1e-12, over(g.q, i, w) / w - m * m)); };
/** How far it travels in a day, on a log scale: the size of its hourly moves together. */
const travel = (L: Line, i: number, w = AHEAD) => Math.log(Math.sqrt(Math.max(0, over(L.q, i, w))) + 1e-5);
export const pastTravel = (g: Grid, id: string, i: number) => travel(g.coins.get(id)!, i);
export const seen = (g: Grid, id: string, i: number) => { const L = g.coins.get(id); return !!L && i - L.from >= MOVE.back && i <= L.to; };
/** What it looks at, using finished candles only: this coin, Bitcoin and the whole market over an hour to a month. False when there is too little history. */
export function lookAt(g: Grid, id: string, i: number, out: Float32Array, at = 0): boolean {
  const L = g.coins.get(id), B = g.coins.get('BTCUSD'); if (!L || !B || !seen(g, id, i) || !seen(g, 'BTCUSD', i)) return false; let k = at; const a = wild(L, i, 168), b = wild(B, i, 168), m = wild(g, i, 168);
  for (const w of LOOKS) { const r = over(L.s, i, w), sq = Math.sqrt(w); out[k++] = r / (a * sq); out[k++] = over(g.s, i, w) / (m * sq); out[k++] = over(B.s, i, w) / (b * sq); let below = 0, of = 0; for (const [x, X] of g.coins) if (seen(g, x, i)) { of++; if (over(X.s, i, w) <= r) below++; } out[k++] = below / of; }
  for (const w of CALM) { out[k++] = Math.log(wild(L, i, w) + 1e-6); out[k++] = Math.log(wild(B, i, w) + 1e-6); }
  const usual = over(L.w, i, 672) / 672 + 1e-9; for (const w of BUSY) out[k++] = Math.log((over(L.w, i, w) / w + 1e-9 * usual) / usual);
  for (const w of PLACE) { let hi = -Infinity, lo = Infinity; for (let j = i - w + 1; j <= i; j++) { if (L.high[j]! > hi) hi = L.high[j]!; if (L.low[j]! < lo) lo = L.low[j]!; } out[k++] = hi > lo ? (L.close[i]! - lo) / (hi - lo) : 0.5; }
  const d = new Date(g.t0 + i * HOUR); out[k++] = d.getUTCHours(); out[k++] = d.getUTCDay(); return true;
}

/** Past moments and what came after. */
export interface Study { x: Float32Array; n: number; /** When the last candle it saw had closed. */ t: Float64Array; coin: string[]; /** The move of the next 12 hours. */ y: Float64Array; /** How far it travelled in it. */ far: Float64Array; /** And in the day before. */ past: Float64Array }
export function studyOf(g: Grid, step = MOVE.step): Study {
  const most = g.coins.size * Math.ceil(g.n / step), x = new Float32Array(most * WIDTH), t: number[] = [], coin: string[] = [], y: number[] = [], far: number[] = [], past: number[] = []; let n = 0;
  for (const [id, L] of g.coins) for (let i = Math.ceil((L.from + MOVE.back) / step) * step; i + AHEAD <= L.to; i += step) if (lookAt(g, id, i, x, n * WIDTH)) { n++; t.push(g.t0 + (i + 1) * HOUR); coin.push(id); y.push(over(L.s, i + WAY, WAY)); far.push(travel(L, i + AHEAD)); past.push(travel(L, i)); }
  return { x: x.slice(0, n * WIDTH), n, t: Float64Array.from(t), coin, y: Float64Array.from(y), far: Float64Array.from(far), past: Float64Array.from(past) };
}
export interface Past { /** Sure calls on months it never saw. */ calls: number; days: number; right: number; /** Won per call, after costs. */ mean: number; /** Half-years, and in how many it lost. */ parts: number; lost: number; /** Of the differences in how far coins move, this much was foreseen; and by yesterday alone. */ far: number; plain: number }
export interface MovementModel { v: 1; trainedAt: number; /** It has studied nothing that ended after this. */ until: number; samples: number; way: Forest[]; far: Forest; /** Sure means at least this far from even. */ sure: number; past?: Past }
const pickRows = (s: Study, from: number, to: number) => { const r: number[] = []; for (let i = 0; i < s.n; i++) if (s.t[i]! >= from && s.t[i]! + DAY <= to) r.push(i); return Int32Array.from(r); };
/** Three forests with different luck vote on the way, so no single lucky one decides. */
const learnWay = (s: Study, rows: Int32Array) => { const up = Float64Array.from(s.y, (v) => (v > 0 ? 1 : 0)); return [1, 2, 3].map((seed) => trim(growForest(s.x, WIDTH, up, rows, { trees: 120, leaves: 15, rate: 0.04, least: Math.max(50, Math.round(rows.length / 120)), seed, yes: true }))); };
export const wayOf = (way: Forest[], x: ArrayLike<number>, at = 0) => chance(way.reduce((a, m) => a + askForest(m, x, at), 0) / way.length);
const HALF = 182 * DAY;
/** Studies everything that had ended by `until`. How sure is sure is read from the last half-year, by forests that had not seen it. */
export function teach(s: Study, until: number, now = until): MovementModel | null {
  const rows = pickRows(s, 0, until), early = pickRows(s, 0, until - HALF); if (early.length < 5000) return null;
  const trial = learnWay(s, early), off: number[] = []; for (const i of pickRows(s, until - HALF, until)) off.push(Math.abs(wayOf(trial, s.x, i * WIDTH) - 0.5)); if (off.length < 500) return null; off.sort((a, b) => a - b);
  return { v: 1, trainedAt: now, until, samples: rows.length, way: learnWay(s, rows), far: trim(growForest(s.x, WIDTH, s.far, rows, { trees: 200, leaves: 15, rate: 0.05, least: Math.max(50, Math.round(rows.length / 120)), seed: 4, yes: false })), sure: +off[Math.floor(off.length * MOVE.surest)]!.toFixed(5) };
}
/** How wrong a version is on some moments: on the way, and on how far. Lower is better. */
export function errorOf(m: MovementModel, s: Study, rows: Int32Array) { let way = 0, far = 0; for (const i of rows) { const p = Math.min(0.999, Math.max(0.001, wayOf(m.way, s.x, i * WIDTH))); way -= Math.log(s.y[i]! > 0 ? p : 1 - p) / rows.length; far += (askForest(m.far, s.x, i * WIDTH) - s.far[i]!) ** 2 / rows.length; } return { way, far }; }
export interface Lesson { model: MovementModel | null; /** Differences in how far coins moved, foreseen in the last weeks. */ score: number; base: number; n: number }
/** The weekly lesson: a new version against the one in use, both on the last four weeks, which neither has studied. Only a better one is kept. */
export function relearn(old: MovementModel, s: Study, now: number): Lesson | null {
  const until = now - MOVE.held * DAY, next = teach(s, until, now), test = pickRows(s, Math.max(until, old.until), now); if (!next || test.length < 300) return null; const a = errorOf(old, s, test), b = errorOf(next, s, test), win = b.way / a.way + b.far / a.far < 2 && b.way < a.way * 1.01 && b.far < a.far * 1.01;
  let mean = 0, all = 0, plain = 0; for (const i of test) mean += s.far[i]! / test.length; for (const i of test) { all += (s.far[i]! - mean) ** 2 / test.length; plain += (s.far[i]! - s.past[i]!) ** 2 / test.length; } const r = (e: number) => Math.max(0, 1 - e / (all || 1));
  return { model: win ? { ...next, ...(old.past ? { past: old.past } : {}) } : null, score: r((win ? b : a).far), base: r(plain), n: s.n };
}
export const soundModel = (m: MovementModel | null | undefined): m is MovementModel => !!m && m.v === 1 && Array.isArray(m.way) && m.way.length > 0 && m.way.every((f) => sound(f, WIDTH)) && sound(m.far, WIDTH) && m.sure > 0 && m.sure < 0.5;

export interface Forecast { /** The close it was read at. */ at: number; /** The chance that it is higher 12 hours later. */ up: number; side: 'up' | 'down' | null; /** About two days in three end within this much, as a part of the price. */ far: number; /** And how far the last day went. */ past: number }
export function forecast(m: MovementModel, g: Grid, id: string): Forecast | null {
  const i = g.n - 1, x = new Float32Array(WIDTH); if (!lookAt(g, id, i, x)) return null; const up = wayOf(m.way, x), off = Math.abs(up - 0.5);
  return { at: g.t0 + (i + 1) * HOUR, up, side: off < m.sure ? null : up > 0.5 ? 'up' : 'down', far: Math.exp(askForest(m.far, x)), past: Math.exp(pastTravel(g, id, i)) };
}
