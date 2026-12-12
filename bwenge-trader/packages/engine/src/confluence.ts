import type { Candle, Direction, Timeframe, Trend } from './types.js';
import { ema } from './indicators.js';
import { trendOf } from './structure.js';

/**
 * Bias of one timeframe: the structure trend; when structure is a range, the EMA stack breaks the tie
 * (EMA21 above EMA50 with price above EMA50 is bullish, the mirror is bearish).
 */
export function biasOf(c: Candle[], left = 3, right = 3): Trend {
  if (c.length < 20) return 'range';
  const t = trendOf(c, left, right); if (t !== 'range') return t;
  const closes = c.map((x) => x.close), e21 = ema(closes, 21), e50 = ema(closes, 50), last = c.length - 1;
  if (Number.isFinite(e21[last]) && Number.isFinite(e50[last])) {
    if (e21[last]! > e50[last]! && closes[last]! > e50[last]!) return 'up';
    if (e21[last]! < e50[last]! && closes[last]! < e50[last]!) return 'down';
  }
  return 'range';
}

export interface Confluence { trends: Partial<Record<Timeframe, Trend>>; bias: Trend }

/** Multi-timeframe picture. `bias` is the bias timeframe's own bias; the others only add or remove confidence. */
export function confluence(sets: Partial<Record<Timeframe, Candle[]>>, biasTf: Timeframe, left = 3, right = 3): Confluence {
  const trends: Partial<Record<Timeframe, Trend>> = {};
  for (const tf of Object.keys(sets) as Timeframe[]) { const c = sets[tf]; if (c && c.length) trends[tf] = biasOf(c, left, right); }
  return { trends, bias: trends[biasTf] ?? 'range' };
}

export const agrees = (bias: Trend, d: Direction) => (d === 'long' ? bias === 'up' : bias === 'down');
