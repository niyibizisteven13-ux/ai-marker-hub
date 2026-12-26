/** Indicator maths used by the indicator library and by scripts. Every function takes and returns one value per candle; NaN means "not enough candles yet". */
import { atr, ema, rsi, sma } from './indicators.js';
import type { Candle } from './types.js';

export type V = number[];
export const src = {
  open: (c: Candle[]) => c.map((x) => x.open), high: (c: Candle[]) => c.map((x) => x.high), low: (c: Candle[]) => c.map((x) => x.low), close: (c: Candle[]) => c.map((x) => x.close),
  volume: (c: Candle[]) => c.map((x) => x.volume ?? 0), hl2: (c: Candle[]) => c.map((x) => (x.high + x.low) / 2), hlc3: (c: Candle[]) => c.map((x) => (x.high + x.low + x.close) / 3), ohlc4: (c: Candle[]) => c.map((x) => (x.open + x.high + x.low + x.close) / 4),
};
export const map2 = (a: V, b: V, f: (x: number, y: number) => number): V => a.map((x, i) => f(x, b[i]!));
export const sub = (a: V, b: V) => map2(a, b, (x, y) => x - y);
/** Runs `f` on the values after the warm-up, and puts the result back in place. */
export function after(v: V, f: (x: V) => V): V { const s = v.findIndex((x) => Number.isFinite(x)), out = new Array<number>(v.length).fill(NaN); if (s >= 0) f(v.slice(s)).forEach((x, i) => { out[s + i] = x; }); return out; }
export const roll = (v: V, n: number, f: (w: V, i: number) => number): V => v.map((_, i) => { if (i < n - 1) return NaN; const w = v.slice(i - n + 1, i + 1); return w.every(Number.isFinite) ? f(w, i) : NaN; });

export const SMA = (v: V, n: number) => after(v, (x) => sma(x, n));
export const EMA = (v: V, n: number) => after(v, (x) => ema(x, n));
export const RSI = (v: V, n: number) => after(v, (x) => rsi(x, n));
export const ATR = (c: Candle[], n: number) => atr(c, n);
/** Wilder's average, seeded with the simple average. */
export const RMA = (v: V, n: number) => after(v, (x) => { const out = new Array<number>(x.length).fill(NaN); if (x.length < n) return out; let p = x.slice(0, n).reduce((a, b) => a + b, 0) / n; out[n - 1] = p; for (let i = n; i < x.length; i++) { p = (p * (n - 1) + x[i]!) / n; out[i] = p; } return out; });
export const WMA = (v: V, n: number) => roll(v, n, (w) => w.reduce((a, x, i) => a + x * (i + 1), 0) / ((n * (n + 1)) / 2));
export const HMA = (v: V, n: number) => { const a = WMA(v, Math.max(1, Math.floor(n / 2))), b = WMA(v, n); return WMA(map2(a, b, (x, y) => 2 * x - y), Math.max(1, Math.floor(Math.sqrt(n)))); };
export const DEMA = (v: V, n: number) => { const a = EMA(v, n), b = EMA(a, n); return map2(a, b, (x, y) => 2 * x - y); };
export const TEMA = (v: V, n: number) => { const a = EMA(v, n), b = EMA(a, n), c = EMA(b, n); return a.map((x, i) => 3 * x - 3 * b[i]! + c[i]!); };
export const VWMA = (v: V, vol: V, n: number) => { const a = SMA(map2(v, vol, (x, y) => x * y), n), b = SMA(vol, n), plain = SMA(v, n); return a.map((x, i) => (b[i]! > 0 ? x / b[i]! : plain[i]!)); };
export const highest = (v: V, n: number) => roll(v, n, (w) => Math.max(...w));
export const lowest = (v: V, n: number) => roll(v, n, (w) => Math.min(...w));
export const sum = (v: V, n: number) => roll(v, n, (w) => w.reduce((a, b) => a + b, 0));
export const stdev = (v: V, n: number) => roll(v, n, (w) => { const m = w.reduce((a, b) => a + b, 0) / n; return Math.sqrt(w.reduce((a, b) => a + (b - m) ** 2, 0) / n); });
/** The straight line of best fit over the last n values: its end value, slope and start. */
export const fit = (w: V) => { const n = w.length, mx = (n - 1) / 2, my = w.reduce((a, b) => a + b, 0) / n; let xy = 0, xx = 0; w.forEach((y, x) => { xy += (x - mx) * (y - my); xx += (x - mx) ** 2; }); const slope = xx ? xy / xx : 0; return { slope, start: my - slope * mx, end: my + slope * (n - 1 - mx) }; };
export const LSMA = (v: V, n: number) => roll(v, n, (w) => fit(w).end);
export const slope = (v: V, n: number) => roll(v, n, (w) => fit(w).slope);
export const change = (v: V, n = 1): V => v.map((x, i) => (i >= n ? x - v[i - n]! : NaN));
export const ROC = (v: V, n: number): V => v.map((x, i) => (i >= n && v[i - n] ? (100 * (x - v[i - n]!)) / v[i - n]! : NaN));
export const shift = (v: V, n: number): V => v.map((_, i) => v[i - n] ?? NaN);
/** True range; the first candle has only its own height. */
export const TR = (c: Candle[]): V => c.map((x, i) => (i ? Math.max(x.high - x.low, Math.abs(x.high - c[i - 1]!.close), Math.abs(x.low - c[i - 1]!.close)) : x.high - x.low));
export const correl = (a: V, b: V, n: number): V => a.map((_, i) => { if (i < n - 1) return NaN; const x = a.slice(i - n + 1, i + 1), y = b.slice(i - n + 1, i + 1), mx = x.reduce((p, q) => p + q, 0) / n, my = y.reduce((p, q) => p + q, 0) / n; let xy = 0, xx = 0, yy = 0; for (let k = 0; k < n; k++) { xy += (x[k]! - mx) * (y[k]! - my); xx += (x[k]! - mx) ** 2; yy += (y[k]! - my) ** 2; } return xx && yy ? xy / Math.sqrt(xx * yy) : 0; });
export const cum = (v: V): V => { let s = 0; return v.map((x) => (s += Number.isFinite(x) ? x : 0)); };
/** Where the close sits in the range of the last n candles, 0 to 100. */
export const rangePos = (c: Candle[], n: number): V => { const h = highest(src.high(c), n), l = lowest(src.low(c), n); return c.map((x, i) => (Number.isFinite(h[i]!) ? (h[i] === l[i] ? 50 : (100 * (x.close - l[i]!)) / (h[i]! - l[i]!)) : NaN)); };

export const ALMA = (v: V, n: number, offset = 0.85, sigma = 6) => { const m = offset * (n - 1), s = n / sigma, k = Array.from({ length: n }, (_, i) => Math.exp(-((i - m) ** 2) / (2 * s * s))), t = k.reduce((a, b) => a + b, 0); return roll(v, n, (w) => w.reduce((a, x, i) => a + x * k[i]!, 0) / t); };
export const KAMA = (v: V, n: number, fast = 2, slow = 30): V => { const f = 2 / (fast + 1), s = 2 / (slow + 1), out = new Array<number>(v.length).fill(NaN); if (v.length <= n) return out; let p = v[n - 1]!; for (let i = n; i < v.length; i++) { let noise = 0; for (let j = i - n + 1; j <= i; j++) noise += Math.abs(v[j]! - v[j - 1]!); const er = noise ? Math.abs(v[i]! - v[i - n]!) / noise : 0, sc = (er * (f - s) + s) ** 2; p += sc * (v[i]! - p); out[i] = p; } return out; };
export const T3 = (v: V, n: number, b = 0.7): V => { const e: V[] = []; let x = v; for (let i = 0; i < 6; i++) { x = EMA(x, n); e.push(x); } const c1 = -(b ** 3), c2 = 3 * b * b + 3 * b ** 3, c3 = -6 * b * b - 3 * b - 3 * b ** 3, c4 = 1 + 3 * b + b ** 3 + 3 * b * b; return v.map((_, i) => c1 * e[5]![i]! + c2 * e[4]![i]! + c3 * e[3]![i]! + c4 * e[2]![i]!); };
export const ZLEMA = (v: V, n: number) => { const lag = Math.floor((n - 1) / 2); return EMA(v.map((x, i) => (i >= lag ? 2 * x - v[i - lag]! : NaN)), n); };
export const McGinley = (v: V, n: number): V => { const s = SMA(v, n); let p = NaN; return v.map((x, i) => { if (!Number.isFinite(p)) { p = s[i]!; return p; } p += (x - p) / (n * (x / p) ** 4); return p; }); };
export const median = (v: V, n: number) => roll(v, n, (w) => { const s = [...w].sort((a, b) => a - b), m = n >> 1; return n % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; });

/** SuperTrend: the line price has to close through to turn the trend, and which side it is on. */
export function superTrend(c: Candle[], n: number, mult: number): { line: V; dir: V } {
  const a = ATR(c, n), line: V = [], dir: V = []; let up = NaN, dn = NaN, d = 1;
  c.forEach((x, i) => {
    if (!Number.isFinite(a[i]!)) { line.push(NaN); dir.push(NaN); return; } const mid = (x.high + x.low) / 2, u = mid + mult * a[i]!, l = mid - mult * a[i]!, pc = c[i - 1]?.close ?? x.close, pu = up, pl = dn;
    up = !Number.isFinite(pu) || u < pu || pc > pu ? u : pu; dn = !Number.isFinite(pl) || l > pl || pc < pl ? l : pl;
    if (Number.isFinite(pu)) d = d === 1 ? (x.close < dn ? -1 : 1) : x.close > up ? 1 : -1; line.push(d === 1 ? dn : up); dir.push(d);
  });
  return { line, dir };
}
/** Parabolic stop and reverse. */
export function psar(c: Candle[], step: number, max: number): V {
  if (c.length < 2) return c.map(() => NaN); const out: V = [NaN]; let long = c[1]!.close >= c[0]!.close, af = step, ep = long ? Math.max(c[0]!.high, c[1]!.high) : Math.min(c[0]!.low, c[1]!.low), s = long ? c[0]!.low : c[0]!.high; out.push(s);
  for (let i = 2; i < c.length; i++) {
    s += af * (ep - s); s = long ? Math.min(s, c[i - 1]!.low, c[i - 2]!.low) : Math.max(s, c[i - 1]!.high, c[i - 2]!.high); const x = c[i]!;
    if (long ? x.low < s : x.high > s) { long = !long; s = ep; ep = long ? x.high : x.low; af = step; } else if (long ? x.high > ep : x.low < ep) { ep = long ? x.high : x.low; af = Math.min(max, af + step); }
    out.push(s);
  }
  return out;
}
/** Directional movement: +DI, −DI and their trend strength. */
export function dmi(c: Candle[], n: number, smooth: number) {
  const up = c.map((x, i) => (i ? x.high - c[i - 1]!.high : NaN)), dn = c.map((x, i) => (i ? c[i - 1]!.low - x.low : NaN)), tr = RMA(TR(c).map((x, i) => (i ? x : NaN)), n), p = RMA(up.map((u, i) => (i ? (u > dn[i]! && u > 0 ? u : 0) : NaN)), n), m = RMA(dn.map((d, i) => (i ? (d > up[i]! && d > 0 ? d : 0) : NaN)), n);
  const plus = map2(p, tr, (a, b) => (b ? (100 * a) / b : 0)), minus = map2(m, tr, (a, b) => (b ? (100 * a) / b : 0)); return { plus, minus, adx: RMA(map2(plus, minus, (a, b) => (a + b ? (100 * Math.abs(a - b)) / (a + b) : 0)), smooth) };
}
export const aroon = (c: Candle[], n: number) => { const since = (v: V, best: (a: number, b: number) => boolean) => v.map((_, i) => { if (i < n) return NaN; let k = i - n; for (let j = i - n + 1; j <= i; j++) if (best(v[j]!, v[k]!)) k = j; return (100 * (n - (i - k))) / n; }); return { up: since(src.high(c), (a, b) => a >= b), down: since(src.low(c), (a, b) => a <= b) }; };
/** Turning points: a new one counts when price has moved `pct` percent away from it. */
export function zigzag(c: Candle[], pct: number): V {
  const out = new Array<number>(c.length).fill(NaN); if (c.length < 2) return out; const k = pct / 100, pts: Array<{ i: number; p: number }> = []; let dir = 0, hi = 0, lo = 0;
  for (let i = 1; i < c.length; i++) {
    if (c[i]!.high >= c[hi]!.high && dir >= 0) hi = i; if (c[i]!.low <= c[lo]!.low && dir <= 0) lo = i;
    if (dir >= 0 && c[i]!.low < c[hi]!.high * (1 - k) && i > hi) { pts.push({ i: hi, p: c[hi]!.high }); dir = -1; lo = i; } else if (dir <= 0 && c[i]!.high > c[lo]!.low * (1 + k) && i > lo) { pts.push({ i: lo, p: c[lo]!.low }); dir = 1; hi = i; }
  }
  pts.push(dir >= 0 ? { i: hi, p: c[hi]!.high } : { i: lo, p: c[lo]!.low }); if (pts[pts.length - 1]!.i < c.length - 1) pts.push({ i: c.length - 1, p: c[c.length - 1]!.close });
  for (let q = 0; q < pts.length; q++) { const a = pts[q]!, b = pts[q + 1]; out[a.i] = a.p; if (b) for (let i = a.i + 1; i < b.i; i++) out[i] = a.p + ((b.p - a.p) * (i - a.i)) / (b.i - a.i); } return out;
}
/** Yesterday's high, low and close (UTC days) for every candle of today. */
type Day = { h: number; l: number; c: number };
export function prevDay(c: Candle[]): Array<Day | null> {
  const out: Array<Day | null> = []; let day = -1, cur: Day | null = null, prev: Day | null = null;
  for (const x of c) { const d = Math.floor(x.time / 86_400_000); if (d !== day) { prev = cur; cur = null; day = d; } cur = cur ? { h: Math.max(cur.h, x.high), l: Math.min(cur.l, x.low), c: x.close } : { h: x.high, l: x.low, c: x.close }; out.push(prev); }
  return out;
}
export function pivots(c: Candle[], kind: number): Record<'p' | 'r1' | 'r2' | 'r3' | 's1' | 's2' | 's3', V> {
  const out = { p: [] as V, r1: [] as V, r2: [] as V, r3: [] as V, s1: [] as V, s2: [] as V, s3: [] as V };
  for (const d of prevDay(c)) {
    if (!d) { for (const k of Object.values(out)) k.push(NaN); continue; } const p = (d.h + d.l + d.c) / 3, r = d.h - d.l, z = kind === 2 ? [0.382 * r, 0.618 * r, r].flatMap((x) => [p + x, p - x]) : kind === 3 ? [1.1 / 12, 1.1 / 6, 1.1 / 4].flatMap((x) => [d.c + r * x, d.c - r * x]) : [2 * p - d.l, 2 * p - d.h, p + r, p - r, d.h + 2 * (p - d.l), d.l - 2 * (d.h - p)];
    out.p.push(p); (['r1', 's1', 'r2', 's2', 'r3', 's3'] as const).forEach((k, i) => out[k].push(z[i]!));
  }
  return out;
}
