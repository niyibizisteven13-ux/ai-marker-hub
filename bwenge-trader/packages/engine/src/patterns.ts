import type { Candle } from './types.js';

export type PatternName = 'pin_bar' | 'engulfing' | 'inside_bar' | 'morning_star' | 'evening_star';
export interface Pattern { index: number; name: PatternName; direction: 'bull' | 'bear' | 'neutral' }

const body = (x: Candle) => Math.abs(x.close - x.open), range = (x: Candle) => x.high - x.low;
const bullish = (x: Candle) => x.close > x.open, bearish = (x: Candle) => x.close < x.open;

/** Pin bar: a long wick (at least twice the body and 60% of the range) with the body in the far third. Bullish = long lower wick. */
export function isPinBar(x: Candle, minRange = 0): 'bull' | 'bear' | null {
  const r = range(x); if (r <= 0 || r < minRange) return null;
  const upper = x.high - Math.max(x.open, x.close), lower = Math.min(x.open, x.close) - x.low, b = body(x);
  if (lower >= 2 * b && lower >= 0.6 * r && Math.max(x.open, x.close) >= x.low + (2 / 3) * r) return 'bull';
  if (upper >= 2 * b && upper >= 0.6 * r && Math.min(x.open, x.close) <= x.low + (1 / 3) * r) return 'bear';
  return null;
}

/** Engulfing: the body of the current candle fully covers the body of the previous one, which has the opposite colour. */
export function isEngulfing(prev: Candle, x: Candle): 'bull' | 'bear' | null {
  if (body(x) <= body(prev) || body(prev) === 0) return null;
  if (bearish(prev) && bullish(x) && x.close >= prev.open && x.open <= prev.close) return 'bull';
  if (bullish(prev) && bearish(x) && x.close <= prev.open && x.open >= prev.close) return 'bear';
  return null;
}

/** Inside bar: the whole candle sits within the previous candle's range. */
export const isInsideBar = (prev: Candle, x: Candle) => x.high < prev.high && x.low > prev.low;

/** Morning star: a big bearish candle, a small-bodied candle, then a bullish candle closing above the midpoint of the first. Evening star is the mirror. */
export function isStar(a: Candle, b: Candle, c: Candle): 'bull' | 'bear' | null {
  const big = body(a); if (big <= 0 || body(b) > 0.35 * big || body(c) < 0.5 * big) return null;
  const mid = (a.open + a.close) / 2;
  if (bearish(a) && bullish(c) && c.close > mid && Math.max(b.open, b.close) < a.open) return 'bull';
  if (bullish(a) && bearish(c) && c.close < mid && Math.min(b.open, b.close) > a.open) return 'bear';
  return null;
}

/** Patterns completed on the candle at `index` (the last closed candle when analysing live). `minRange` ignores candles too small to matter (use a fraction of ATR). */
export function patternsAt(c: Candle[], index: number, minRange = 0): Pattern[] {
  const out: Pattern[] = []; const x = c[index]; if (!x) return out;
  const pin = isPinBar(x, minRange); if (pin) out.push({ index, name: 'pin_bar', direction: pin });
  const prev = c[index - 1];
  if (prev) {
    const eng = range(x) >= minRange ? isEngulfing(prev, x) : null; if (eng) out.push({ index, name: 'engulfing', direction: eng });
    if (isInsideBar(prev, x)) out.push({ index, name: 'inside_bar', direction: 'neutral' });
  }
  const a = c[index - 2], b = c[index - 1];
  if (a && b) { const s = isStar(a, b, x); if (s) out.push({ index, name: s === 'bull' ? 'morning_star' : 'evening_star', direction: s }); }
  return out;
}
