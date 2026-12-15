import { specOf } from '@bwenge/data';
import type { Candle } from '@bwenge/engine';
import type { Outlook } from './predict.js';

/**
 * A "variant" is one way of trading the model's chances: how it picks a side, where the stop and the target go, and how long it waits. The bot's real demo account
 * trades the CHAMPION variant. Every other variant (the challengers) trades the same moments on paper in a shadow ledger: no account, no notifications, just honest
 * results in R after costs. That is how the bot tries many ideas at once, and loses nothing when most of them are wrong.
 */
export interface Variant {
  id: string; label: string; /** Stop distance in ATR, target in multiples of the stop, and the longest a trade may stay open (M15 candles). */ stopAtr: number; rr: number; maxBars: number;
  /** How much better than its usual rate the model's chance must be, and whether the model must also have passed its walk-forward test. */ minEdge: number; requireUseful: boolean;
  /** Obey the learned rulebook (skip conditions that keep losing). */ useRules: boolean; /** A coin-flip control: random side, same exits. If the model cannot beat it, the model has no skill. */ control?: boolean;
}
export const BASE_EXITS = { stopAtr: 1.5, rr: 1.5, maxBars: 48 } as const;
export const CHAMPION: Variant = { id: 'champion', label: 'Champion', ...BASE_EXITS, minEdge: 0.04, requireUseful: true, useRules: true };
/** The first challengers: each changes one idea. They are replaced by mutations of the best ones as results come in. */
export const SEED_CHALLENGERS: Variant[] = [
  { id: 'twin', label: 'Champion twin (measured the same way)', ...BASE_EXITS, minEdge: 0.04, requireUseful: true, useRules: true },
  { id: 'loose', label: 'Loose: any small edge', ...BASE_EXITS, minEdge: 0, requireUseful: false, useRules: false },
  { id: 'wide', label: 'Wide stop (2 ATR)', stopAtr: 2, rr: 1.5, maxBars: 48, minEdge: 0.02, requireUseful: false, useRules: false },
  { id: 'tight', label: 'Tight stop, big target', stopAtr: 1, rr: 2, maxBars: 36, minEdge: 0.02, requireUseful: false, useRules: false },
  { id: 'runner', label: 'Runner (long hold)', stopAtr: 1.5, rr: 2.5, maxBars: 96, minEdge: 0.02, requireUseful: false, useRules: false },
  { id: 'quick', label: 'Quick scalp', stopAtr: 1, rr: 1, maxBars: 24, minEdge: 0.02, requireUseful: false, useRules: false },
  { id: 'control', label: 'Control: random side', ...BASE_EXITS, minEdge: 0, requireUseful: false, useRules: false, control: true },
];
/** True when a variant's exits are the ones the model was trained on, so its results mean the same thing as the move book's. */
export const isBase = (v: Pick<Variant, 'stopAtr' | 'rr' | 'maxBars' | 'control'>) => !v.control && v.stopAtr === BASE_EXITS.stopAtr && v.rr === BASE_EXITS.rr && v.maxBars === BASE_EXITS.maxBars;

/** Which side a variant would take now, or null. The champion's default needs the model's own "lean"; looser variants take the side with the bigger edge. */
export function pickSide(o: Outlook | null, v: Pick<Variant, 'minEdge' | 'requireUseful' | 'control'>, coin = 0.5): 'long' | 'short' | null {
  if (v.control) return coin < 0.5 ? 'long' : 'short';
  if (!o) return null;
  if (v.requireUseful) return o.lean === 'buy' ? 'long' : o.lean === 'sell' ? 'short' : null;
  const eb = o.buy.chance - o.buy.base, es = o.sell.chance - o.sell.base; if (Math.max(eb, es) < v.minEdge) return null; return eb >= es ? 'long' : 'short';
}

export interface ShadowPos {
  id: string; variant: string; symbol: string; direction: 'long' | 'short'; entry: number; stop: number; target: number; rr: number; maxBars: number; openedAt: number; barsOpen: number; best: number;
  session: string; regime?: string; bias?: string; align: 'aligned' | 'mixed' | 'against' | 'unknown'; atr: number; base: boolean; vec?: number[];
}
export interface ShadowResult { pos: ShadowPos; outcome: 'tp' | 'sl' | 'timeout'; r: number; bars: number; closedAt: number }

/** Opens a virtual position at a closed candle's close. */
export function openShadow(v: Variant, symbol: string, direction: 'long' | 'short', price: number, atr: number, time: number, ctx: { session: string; regime?: string; bias?: string; align: ShadowPos['align'] }, vec?: number[]): ShadowPos | null {
  if (!(price > 0) || !(atr > 0)) return null; const d = direction === 'long' ? 1 : -1, risk = atr * v.stopAtr, r2 = (n: number) => Math.round(n * 100) / 100;
  return { id: `sh-${v.id}-${symbol}-${time}`, variant: v.id, symbol, direction, entry: r2(price), stop: r2(price - d * risk), target: r2(price + d * risk * v.rr), rr: v.rr, maxBars: v.maxBars, openedAt: time, barsOpen: 0, best: price, atr, base: isBase(v), ...ctx, ...(isBase(v) && vec ? { vec } : {}) };
}
/** Moves a virtual position forward by one closed candle. A stop and a target in the same candle count as the stop (the pessimistic way, like the paper book). Costs are charged. */
export function advanceShadow(p: ShadowPos, c: Candle, now = c.time): ShadowResult | null {
  if (c.time <= p.openedAt) return null; const long = p.direction === 'long', d = long ? 1 : -1, risk = Math.abs(p.entry - p.stop), sp = specOf(p.symbol), cost = (sp.spread + sp.slippage) / risk;
  p.barsOpen++; p.best = long ? Math.max(p.best, c.high) : Math.min(p.best, c.low); const net = (gross: number) => Math.round((gross - cost) * 100) / 100;
  if (long ? c.low <= p.stop : c.high >= p.stop) return { pos: p, outcome: 'sl', r: net(-1), bars: p.barsOpen, closedAt: now };
  if (long ? c.high >= p.target : c.low <= p.target) return { pos: p, outcome: 'tp', r: net(p.rr), bars: p.barsOpen, closedAt: now };
  if (p.barsOpen >= p.maxBars) return { pos: p, outcome: 'timeout', r: net(Math.max(-1, Math.min(p.rr, ((c.close - p.entry) * d) / risk))), bars: p.barsOpen, closedAt: now };
  return null;
}

/** A small seeded random generator, so the learning is repeatable in tests. */
export function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const snap = (x: number, step: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(x / step) * step));
/** A new challenger: a good variant with one or two ideas nudged (stop, target, hold time, how picky it is). */
export function mutate(parent: Variant, next: () => number, id: string): Variant {
  const pick = <T,>(xs: T[]) => xs[Math.floor(next() * xs.length)]!; const child: Variant = { ...parent, id, label: `${parent.label.replace(/ \(mutant.*$/, '')} (mutant ${id})`, control: false, useRules: false };
  const knobs = [() => { child.stopAtr = snap(parent.stopAtr + pick([-0.5, -0.25, 0.25, 0.5]), 0.25, 0.75, 3); }, () => { child.rr = snap(parent.rr + pick([-0.5, -0.25, 0.25, 0.5]), 0.25, 1, 3); }, () => { child.maxBars = pick([24, 36, 48, 72, 96]); }, () => { child.minEdge = snap(parent.minEdge + pick([-0.02, 0.02]), 0.01, 0, 0.1); }, () => { child.requireUseful = !parent.requireUseful; }];
  const n = next() < 0.4 ? 2 : 1, used = new Set<number>(); while (used.size < n) { const i = Math.floor(next() * knobs.length); if (!used.has(i)) { used.add(i); knobs[i]!(); } } return child;
}
