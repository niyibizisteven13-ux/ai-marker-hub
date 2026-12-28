import type { Candle } from './types.js';
import { atr as atrOf } from './indicators.js';

/**
 * The twenty classic chart patterns, read the way the pattern sheets draw them: numbered turning points, the lines through them, and the last point,
 * where price closes outside. Turning points are only used once price has moved away from them, so nothing here looks ahead.
 */
export const CHART_PATTERNS = ['sym_triangle_bull', 'sym_triangle_bear', 'asc_triangle', 'desc_triangle', 'inv_head_shoulders', 'head_shoulders', 'cup_handle', 'inv_cup_handle', 'falling_wedge', 'rising_wedge', 'rectangle_bull', 'rectangle_bear', 'flag_bull', 'flag_bear', 'pennant_bull', 'pennant_bear', 'double_bottom', 'double_top', 'triple_bottom', 'triple_top'] as const;
export type ChartPatternName = (typeof CHART_PATTERNS)[number];
export interface Turn { i: number; price: number }
export interface ChartPattern { name: ChartPatternName; side: 'long' | 'short'; /** `forming`: the shape is there, price is still inside. `broke`: this candle closed outside. */ stage: 'forming' | 'broke'; points: Turn[]; /** Where the line to break is on this candle. */ level: number; /** Tallest part of the shape, in price. */ height: number }

/** A shape found on the turning points, in "long" terms: for a bearish one every price is negated, so one set of rules serves both sides. */
interface Shape { name: ChartPatternName; up: boolean; points: Turn[]; /** The line price has to close above. */ line: (i: number) => number; /** Price must stay above this. */ floor: (i: number) => number; from: number; until: number; height: number }

const lineOf = (a: Turn, b: Turn) => { const k = (b.price - a.price) / (b.i - a.i || 1); return (i: number) => a.price + k * (i - a.i); };
const flat = (p: number) => () => p, near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

/** Every shape the newest turning points make. `t` ends with the newest turn, a low (in long terms); `closes(i)` is needed for the round bottom of a cup. */
function shapesOf(t: Turn[], up: boolean, close: (i: number) => number): Shape[] {
  const out: Shape[] = [], n = t.length; if (n < 4) return out;
  const L3 = t[n - 1]!, H2 = t[n - 2]!, L2 = t[n - 3]!, H1 = t[n - 4]!, L1 = t[n - 5], H0 = t[n - 6], name = (a: ChartPatternName, b: ChartPatternName) => (up ? a : b);
  const add = (x: Omit<Shape, 'up' | 'until'>, span: number) => out.push({ ...x, up, until: L3.i + Math.max(8, Math.round(span * 0.6)) });

  // Two bottoms: 1 and 3 level, 2 is the neckline, and price fell into it.
  { const h = H2.price - Math.min(L2.price, L3.price); if (h > 0 && near(L2.price, L3.price, 0.12 * h) && H1.price - L2.price >= 1.3 * h) add({ name: name('double_bottom', 'double_top'), points: [L2, H2, L3], line: flat(H2.price), floor: flat(Math.min(L2.price, L3.price) - 0.1 * h), from: L2.i, height: h }, L3.i - L2.i); }
  if (L1) {
    const h = Math.max(H1.price, H2.price) - Math.min(L1.price, L2.price, L3.price), span = L3.i - L1.i, fell = H0 ? H0.price - L1.price : 0;
    if (h > 0 && near(H1.price, H2.price, 0.25 * h)) {
      // Three bottoms, all level.
      if (near(L1.price, L2.price, 0.14 * h) && near(L2.price, L3.price, 0.14 * h) && near(L1.price, L3.price, 0.14 * h) && fell >= h) add({ name: name('triple_bottom', 'triple_top'), points: [L1, H1, L2, H2, L3], line: flat(Math.max(H1.price, H2.price)), floor: flat(Math.min(L1.price, L2.price, L3.price) - 0.1 * h), from: L1.i, height: h }, span);
      // A head below two level shoulders of about the same width.
      const left = L2.i - L1.i, right = L3.i - L2.i;
      if (L1.price - L2.price >= 0.25 * h && L3.price - L2.price >= 0.25 * h && near(L1.price, L3.price, 0.25 * h) && Math.max(left, right) <= 2.5 * Math.min(left, right) && fell >= 0.6 * h) add({ name: name('inv_head_shoulders', 'head_shoulders'), points: [L1, H1, L2, H2, L3], line: lineOf(H1, H2), floor: flat(L2.price), from: L1.i, height: h }, span);
    }
  }
  // Shapes between two lines: 1 and 3 on the upper one, 2 and 4 on the lower one.
  if (L1 && H2.i > H1.i && L3.i > L2.i) {
    const top = lineOf(H1, H2), low = lineOf(L2, L3), a = H1.i, b = L3.i, h = top(a) - low(a), end = top(b) - low(b), span = b - a;
    if (h > 0 && end > 0 && span >= 8) {
      const du = (top(b) - top(a)) / h, dl = (low(b) - low(a)) / h, pole = H1.price - L1.price, poleBars = H1.i - L1.i, room = end < h ? (end * span) / (h - end) : Infinity; // candles until the lines meet
      const both = (x: ChartPatternName) => add({ name: x, points: [H1, L2, H2, L3], line: top, floor: (i) => low(i) - 0.12 * h, from: a, height: h }, Math.min(span, room));
      const isFlat = (d: number) => Math.abs(d) <= 0.14, mast = pole >= 2 * h && poleBars <= 1.2 * span;
      if (isFlat(du) && isFlat(dl) && pole >= 0.9 * h) both(name('rectangle_bull', 'rectangle_bear'));
      else if (isFlat(du) && dl >= 0.25) both(name('asc_triangle', 'desc_triangle'));
      else if (du <= -0.18 && dl >= 0.18) { if (mast) both(name('pennant_bull', 'pennant_bear')); else if (pole >= 0.9 * h) both(name('sym_triangle_bull', 'sym_triangle_bear')); }
      else if (du <= -0.18 && dl <= -0.05) { if (mast && Math.abs(du - dl) <= 0.22) both(name('flag_bull', 'flag_bear')); else if (dl - du >= 0.22) both(name('falling_wedge', 'rising_wedge')); }
    }
  }
  // A cup: a round bottom between two level rims, then a shallow handle.
  for (let k = n - 4; k >= Math.max(0, n - 14); k -= 2) {
    const R1 = t[k]!, R2 = H2; let B = t[k + 1]!; for (let j = k + 1; j < n - 2; j += 2) if (t[j]!.price < B.price) B = t[j]!;
    const h = Math.min(R1.price, R2.price) - B.price, w = R2.i - R1.i; if (h <= 0 || w < 24) continue;
    if (!near(R1.price, R2.price, 0.15 * h)) { if (R1.price > R2.price) break; continue; }
    let inside = true; for (let j = k + 2; j < n - 2; j += 2) if (t[j]!.price > Math.min(R1.price, R2.price)) { inside = false; break; }
    const dip = (R2.price - L3.price) / h, mid = (B.i - R1.i) / w, hand = L3.i - R2.i; if (!inside || dip < 0.12 || dip > 0.5 || mid < 0.25 || mid > 0.75 || hand > 0.6 * w) continue;
    // Round, not a V: price spends real time in the lower half.
    let deep = 0; const half = B.price + 0.45 * h; for (let i = R1.i; i <= R2.i; i++) if (close(i) < half) deep++; if (deep / w < 0.42) continue;
    add({ name: name('cup_handle', 'inv_cup_handle'), points: [R1, B, R2, L3], line: flat(Math.max(R1.price, R2.price)), floor: flat(R2.price - 0.6 * h), from: R2.i, height: h }, Math.min(w, 3 * Math.max(4, hand))); break;
  }
  return out;
}

/** How far price has to come back, in ATR, before a high or low counts as a turn: small, middle and large shapes. */
export const TURN_SIZES = [1.6, 3, 5.5] as const;

/** Reads candles one by one and says, on each, which shapes are there. */
export class PatternScan {
  private c: Candle[] = []; private tr = 0; private atr = 0;
  private legs = TURN_SIZES.map((k) => ({ k, turns: [] as Turn[], dir: 0, ext: { i: 0, price: 0 } as Turn, open: [] as Shape[] }));
  /** Adds one closed candle. `atr` may be given; otherwise it is measured here (14, Wilder). */
  push(x: Candle, atr?: number): ChartPattern[] {
    const i = this.c.length, prev = this.c[i - 1]; this.c.push(x); const range = prev ? Math.max(x.high, prev.close) - Math.min(x.low, prev.close) : x.high - x.low;
    if (i < 14) { this.tr += range; this.atr = this.tr / (i + 1); } else this.atr = (this.atr * 13 + range) / 14; const a = atr ?? this.atr, out = new Map<ChartPatternName, ChartPattern>(); if (!(a > 0)) return [];
    for (const g of this.legs) {
      let turned = false;
      if (g.dir === 0) { g.dir = 1; g.ext = { i, price: x.high }; }
      else if (g.dir > 0) { if (x.high >= g.ext.price) g.ext = { i, price: x.high }; else if (g.ext.price - x.low >= g.k * a) { g.turns.push(g.ext); g.dir = -1; g.ext = this.after(g.ext.i, i, -1); turned = true; } }
      else if (x.low <= g.ext.price) g.ext = { i, price: x.low }; else if (x.high - g.ext.price >= g.k * a) { g.turns.push(g.ext); g.dir = 1; g.ext = this.after(g.ext.i, i, 1); turned = true; }
      if (g.turns.length > 16) g.turns.shift();
      if (turned) { // The newest turn is a low when price now rises: a shape that breaks upward. The other way round, everything is mirrored.
        const up = g.dir > 0, s = up ? 1 : -1, fresh = shapesOf(up ? g.turns : g.turns.map((t) => ({ i: t.i, price: -t.price })), up, (j) => s * this.c[j]!.close);
        // Price may already have moved: a shape counts only if every close until now stayed inside it.
        g.open = [...g.open, ...fresh.filter((h) => { for (let j = h.from + 1; j < i; j++) { const v = s * this.c[j]!.close; if (v > h.line(j) + 0.06 * h.height || v < h.floor(j)) return false; } return true; })];
      }
      g.open = g.open.filter((h) => {
        const s = h.up ? 1 : -1, v = s * x.close, level = h.line(i); if (i > h.until || v < h.floor(i)) return false;
        const broke = v > level + 0.02 * h.height, had = out.get(h.name); if (!had || (broke && had.stage === 'forming')) out.set(h.name, { name: h.name, side: h.up ? 'long' : 'short', stage: broke ? 'broke' : 'forming', points: h.points.map((p) => ({ i: p.i, price: s * p.price })), level: s * level, height: h.height }); return !broke;
      });
    }
    return [...out.values()];
  }
  private after(from: number, to: number, dir: 1 | -1): Turn { let b: Turn = { i: to, price: dir > 0 ? this.c[to]!.high : this.c[to]!.low }; for (let j = from + 1; j <= to; j++) { const p = dir > 0 ? this.c[j]!.high : this.c[j]!.low; if (dir > 0 ? p > b.price : p < b.price) b = { i: j, price: p }; } return b; }
}
/** The shapes on the last closed candle. */
export function chartPatterns(c: Candle[]): ChartPattern[] { const s = new PatternScan(), a = atrOf(c, 14); let last: ChartPattern[] = []; c.forEach((x, i) => { last = s.push(x, Number.isFinite(a[i]!) ? a[i] : undefined); }); return last; }
