import { rate, type Quality } from './predict.js';
import { TRADE } from './ifaRead.js';
import { rng } from './shadow.js';

/** One moment it thought about: the thought, and what a buy and a sell there came to (null: not known, or not taken). `weight` is more than 1 for the bot's own trades. */
export interface Moment { t: number; h: Float32Array; buy: number | null; sell: number | null; weight?: number }
/** Extra neurons on top of the last layer. They are added as lessons add up, so the brain gets bigger with use. */
export interface Extra { n: number; v: Float32Array; u: Float32Array }
export interface Head { w: Float32Array; b: number; x?: Extra }
/** How many extra neurons this many lessons can feed: one for each 150, up to 64. */
export const roomFor = (lessons: number) => { const n = Math.min(64, Math.floor(lessons / 150)); return n < 8 ? 0 : n - (n % 8); };
/** Numbers it has learned here, on top of its training. */
export const sizeOf = (k: Head) => k.w.length + 1 + (k.x ? k.x.v.length + k.x.u.length : 0);
export interface Lesson { head: Head; /** The usual rate of winning. */ base: number; quality: Quality; learned: boolean; moments: number }
const sig = (z: number) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z)))), dot = (w: Float32Array, h: Float32Array) => { let s = 0; for (let i = 0; i < w.length; i++) s += w[i]! * h[i]!; return s; };
const more = (x: Extra, h: Float32Array) => { const d = h.length; let s = 0; for (let k = 0; k < x.n; k++) { let z = 0; for (let i = 0; i < d; i++) z += x.v[k * d + i]! * h[i]!; if (z > 0) s += x.u[k]! * z; } return s; };
export const chanceOf = (k: Head, h: Float32Array) => sig(dot(k.w, h) + k.b + (k.x ? more(k.x, h) : 0));
interface Row { h: Float32Array; y: number; g: number }

/** Moves the last layer from where it is towards what these moments say. The pull back to the start keeps a few lucky weeks from rewriting it. */
function adjust(start: Head, rows: Row[], pull = 0.02, rounds = 160): Head {
  const d = start.w.length, w = Float32Array.from(start.w); let b = start.b; const total = rows.reduce((a, r) => a + r.g, 0) || 1; let size = 0; for (const r of rows) size += dot(r.h, r.h) * r.g; const rateOf = 2 / (size / total / 4 + 0.25 + pull); // a step that cannot overshoot
  for (let k = 0; k < rounds; k++) { const gw = new Float64Array(d); let gb = 0; for (const r of rows) { const e = (sig(dot(w, r.h) + b) - r.y) * r.g; gb += e; for (let i = 0; i < d; i++) gw[i]! += e * r.h[i]!; } b -= (rateOf * gb) / total * 0.5; for (let i = 0; i < d; i++) w[i]! -= rateOf * 0.5 * (gw[i]! / total + pull * (w[i]! - start.w[i]!)); }
  return { w, b };
}
/** Adds `n` neurons to a head and teaches only them, in small steps. They start silent, so a head that has grown first says exactly what it said before. */
function grow(k: Head, rows: Row[], n: number, rounds = 20): Head {
  const d = k.w.length, r = rng(7), v = Float32Array.from({ length: n * d }, () => ((r() - 0.5) * 2) / Math.sqrt(d)), u = new Float32Array(n), mv = new Float32Array(n * d), sv = new Float32Array(n * d), mu = new Float32Array(n), su = new Float32Array(n), gv = new Float32Array(n * d), gu = new Float32Array(n), a = new Float32Array(n), rest = rows.map((x) => dot(k.w, x.h) + k.b), order = rows.map((_, i) => i), B = 64; let t = 0;
  for (let e = 0; e < rounds; e++) { for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j]!, order[i]!]; }
    for (let at = 0; at < order.length; at += B) { const part = order.slice(at, at + B); gv.fill(0); gu.fill(0); for (const i of part) { const { h, y, g } = rows[i]!; let z = rest[i]!; for (let q = 0; q < n; q++) { let s = 0; for (let c = 0; c < d; c++) s += v[q * d + c]! * h[c]!; a[q] = Math.max(0, s); z += u[q]! * a[q]!; } const err = ((sig(z) - y) * g) / part.length; for (let q = 0; q < n; q++) { gu[q]! += err * a[q]!; const f = a[q]! > 0 ? err * u[q]! : 0; if (f) for (let c = 0; c < d; c++) gv[q * d + c]! += f * h[c]!; } }
      t++; const fm = 1 - 0.9 ** t, fs = 1 - 0.999 ** t, step = (p: Float32Array, g: Float32Array, m: Float32Array, s: Float32Array) => { for (let i = 0; i < p.length; i++) { m[i] = 0.9 * m[i]! + 0.1 * g[i]!; s[i] = 0.999 * s[i]! + 0.001 * g[i]! * g[i]!; p[i]! -= 0.006 * (m[i]! / fm / (Math.sqrt(s[i]! / fs) + 1e-8) + 0.05 * p[i]!); } }; step(v, gv, mv, sv); step(u, gu, mu, su); } }
  return { w: k.w, b: k.b, x: { n, v, u } };
}
/**
 * Learns one side (buy or sell) from finished moments. The oldest 70% teach, the newest 30% decide: the change is kept only when it is clearly closer to
 * what happened there, and the extra neurons only when they are clearly better again. Moments up to `knownUntil` are left out, because the brain itself was trained on them. Overlapping trades count as one when judging.
 */
export function learnSide(start: Head, all: Moment[], side: 'buy' | 'sell', knownUntil: number): Lesson {
  const m = all.filter((x) => x[side] !== null && x.t > knownUntil).sort((a, b) => a.t - b.t), rows = m.map((x): Row => ({ h: x.h, y: x[side]! > TRADE.cost ? 1 : 0, g: x.weight ?? 1 })), cut = Math.floor(rows.length * 0.7), gap = m[cut] ? m[cut]!.t - TRADE.bars * 900_000 : 0;
  const teach = rows.slice(0, cut).filter((_, i) => m[i]!.t < gap), test = rows.slice(cut), base = (teach.length ? teach : rows).reduce((a, r) => a + r.y, 0) / Math.max(1, (teach.length ? teach : rows).length) || 0.4;
  const few: Quality = { verdict: 'too_few', auc: 0.5, testSize: test.length, spread: 0, brier: 0, baseBrier: 0, text: 'Not enough finished candles yet to judge it.' }; if (test.length < 200 || teach.length < 400) return { head: start, base, quality: few, learned: false, moments: rows.length };
  const miss = (k: Head, r: Row) => { const p = Math.min(0.999, Math.max(0.001, chanceOf(k, r.h))); return -(r.y ? Math.log(p) : Math.log(1 - p)); };
  /** Is `b` clearly closer to what happened than `a` on the newest candles? */
  const better = (a: Head, b: Head) => { const blocks = new Map<number, number[]>(); test.forEach((r, i) => { const k = Math.floor(m[cut + i]!.t / (TRADE.bars * 900_000)); blocks.set(k, [...(blocks.get(k) ?? []), miss(a, r) - miss(b, r)]); }); const g = [...blocks.values()].map((x) => x.reduce((s, v) => s + v, 0) / x.length), mean = g.reduce((s, v) => s + v, 0) / g.length, err = Math.sqrt(g.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, g.length - 1) / g.length); return g.length >= 10 && mean > 1.65 * err; };
  const next = adjust(start, teach), moved = better(start, next), one = moved ? next : start, n = roomFor(teach.length), big = n ? grow(one, teach, n) : null, grew = !!big && better(one, big), best = grew ? big! : one, last = moved ? adjust(start, rows) : start;
  return { head: grew ? grow(last, rows, n) : last, base, quality: rate(test.map((r) => chanceOf(best, r.h)), test.map((r) => r.y), base), learned: moved || grew, moments: rows.length };
}
