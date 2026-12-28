import type { Trend } from './types.js';
import { closedIndex, stateAt, type MarketState, type Prepared } from './regime.js';

/**
 * The chances of the next day, as numbers that were tested: up, down, or quiet. "Up" means the price rises by one usual four hour candle before it
 * falls by one, within 24 hours; "quiet" means it does neither. A small model weighs what the market state shows. It was trained on some years and
 * judged on later ones it had not seen, and it is only used where it beat the plain averages there.
 */
export type Chances = [up: number, down: number, quiet: number];
export interface ForecastModel { /** For each of the three: a constant, then one weight for each feature. */ w: number[][]; mean: number[]; dev: number[]; /** How often each came in the years it was trained on. */ base: Chances; /** On the years it had not seen: how many, and its error next to that of the averages. */ test: { n: number; own: number; plain: number } }
export const FEATURES = ['day trend', 'four hour trend', 'one hour trend', '15 minute trend', 'straight with trend', 'straight', 'shift stage', 'distance to the high', 'distance to the low', 'momentum of four hours', 'momentum of the week', 'speed now', 'speed of the last day', 'hour a', 'hour b', 'hour c', 'hour d', 'week ends'] as const;
const sign = (t?: Trend) => (t === 'up' ? 1 : t === 'down' ? -1 : 0), cap = (n: number, m: number) => (Number.isFinite(n) ? Math.max(-m, Math.min(m, n)) : 0);
/** What the model looks at. Null while there are too few candles. */
export function forecastFeatures(p: Prepared, t: number, s: MarketState | null = stateAt(p, t)): { x: number[]; price: number; unit: number } | null {
  const h4 = p.H4, m = p.M15, d = p.D1; if (!s || !h4 || !m || !d) return null; const i4 = closedIndex(h4, t), i = closedIndex(m, t), id = closedIndex(d, t), unit = h4.atr[i4]!, a = m.atr[i]!; if (i < 120 || i4 < 30 || id < 16 || !(unit > 0) || !(a > 0)) return null;
  const price = m.c[i]!.close, main = sign(s.trends.H4), h = ((t / 3_600_000) % 24) * (Math.PI / 12), day = m.c.slice(i - 95, i + 1), range = Math.max(...day.map((x) => x.high)) - Math.min(...day.map((x) => x.low)), k = new Date(t).getUTCDay();
  return { price, unit, x: [sign(s.trends.D1), main, sign(s.trends.H1), sign(s.trends.M15), s.straight * main, s.straight, s.shift ? (s.shift.dir === 'up' ? 1 : -1) * (s.shift.stage - 2) : 0, cap(((s.above ?? price) - price) / unit, 6), cap((price - (s.below ?? price)) / unit, 6), cap((h4.rsi[i4]! - 50) / 20, 3), cap((price - d.c[id - 5]!.close) / d.atr[id]!, 5), Math.log((a * 4) / unit), Math.log(Math.max(range, a) / unit), Math.sin(h), Math.cos(h), Math.sin(2 * h), Math.cos(2 * h), k === 5 || k === 6 ? 1 : 0] };
}
export function chancesOf(m: Pick<ForecastModel, 'w' | 'mean' | 'dev'>, x: number[]): Chances { const z = m.w.map((w) => w.reduce((a, v, i) => a + v * (i ? (x[i - 1]! - m.mean[i - 1]!) / m.dev[i - 1]! : 1), 0)), top = Math.max(...z), e = z.map((v) => Math.exp(v - top)), sum = e[0]! + e[1]! + e[2]!; return [e[0]! / sum, e[1]! / sum, e[2]! / sum]; }
export interface Case { x: number[]; /** 0 up, 1 down, 2 quiet. */ y: 0 | 1 | 2; t: number }
/** The usual error of chances: small when what came had been given a high chance. */
export const logLoss = (list: Array<{ p: Chances; y: number }>) => (list.length ? list.reduce((a, q) => a - Math.log(Math.max(1e-6, q.p[q.y]!)), 0) / list.length : 0);
/** What came: which side was reached first, looking at candles after `from`. Both in one candle counts as neither. Null while the day is not over. */
export function outcomeAfter(c: Array<{ time: number; high: number; low: number }>, from: number, start: number, price: number, unit: number, until: number, now: number): 0 | 1 | 2 | null {
  for (let i = from; i < c.length; i++) { const k = c[i]!; if (k.time < start) continue; if (k.time >= until) return 2; const up = k.high >= price + unit, down = k.low <= price - unit; if (up || down) return up && down ? 2 : up ? 0 : 1; } return now >= until ? 2 : null;
}
export function trainForecast(cases: Case[], rounds = 300, hold = 0.02): Pick<ForecastModel, 'w' | 'mean' | 'dev' | 'base'> {
  const n = cases.length, k = cases[0]!.x.length, mean = Array.from({ length: k }, (_, i) => cases.reduce((a, c) => a + c.x[i]!, 0) / n), dev = mean.map((m, i) => Math.sqrt(cases.reduce((a, c) => a + (c.x[i]! - m) ** 2, 0) / n) || 1), base = [0, 1, 2].map((y) => cases.filter((c) => c.y === y).length / n) as Chances, w = base.map((b) => [Math.log(Math.max(b, 1e-3)), ...new Array<number>(k).fill(0)]), xs = cases.map((c) => c.x.map((v, i) => (v - mean[i]!) / dev[i]!));
  for (let r = 0; r < rounds; r++) { const g = w.map((v) => v.map(() => 0)); for (let j = 0; j < n; j++) { const x = xs[j]!, z = w.map((v) => { let a = v[0]!; for (let i = 0; i < k; i++) a += v[i + 1]! * x[i]!; return a; }), top = Math.max(...z), e = z.map((v) => Math.exp(v - top)), sum = e[0]! + e[1]! + e[2]!; for (let y = 0; y < 3; y++) { const d = e[y]! / sum - (cases[j]!.y === y ? 1 : 0), q = g[y]!; q[0]! += d; for (let i = 0; i < k; i++) q[i + 1]! += d * x[i]!; } } for (let y = 0; y < 3; y++) for (let i = 0; i <= k; i++) w[y]![i]! -= 0.5 * (g[y]![i]! / n + (i ? hold * w[y]![i]! : 0)); }
  return { w, mean, dev, base };
}
