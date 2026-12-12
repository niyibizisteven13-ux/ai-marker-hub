import type { Candle, Timeframe } from '../src/types.js';
import { TF_MS } from '../src/types.js';

/** Candles from [open, high, low, close] rows, one per timeframe step starting at `start`. */
export function bars(rows: Array<[number, number, number, number]>, start = Date.UTC(2026, 2, 10, 0, 0), tf: Timeframe = 'M15'): Candle[] {
  return rows.map(([open, high, low, close], i) => ({ time: start + i * TF_MS[tf], open, high, low, close }));
}

/** A price path through pivots [index, price], linear in between, as candles that open at the previous close and carry `wick` on both sides. */
export function fromPivots(pivots: Array<[number, number]>, start: number, tf: Timeframe, wick = 0.5): Candle[] {
  const out: Candle[] = []; const last = pivots[pivots.length - 1]![0]; let prev = pivots[0]![1];
  for (let i = 0; i <= last; i++) {
    let k = 0; while (k < pivots.length - 2 && pivots[k + 1]![0] < i) k++;
    const [i0, p0] = pivots[k]!, [i1, p1] = pivots[k + 1]!; const close = i1 === i0 ? p1 : p0 + ((p1 - p0) * (i - i0)) / (i1 - i0);
    const open = i === 0 ? close : prev; out.push({ time: start + i * TF_MS[tf], open, high: Math.max(open, close) + wick, low: Math.min(open, close) - wick, close }); prev = close;
  }
  return out;
}

/** Mirrors a series around `axis` (prices flip, highs and lows swap), turning an uptrend scenario into the matching downtrend. */
export const mirror = (c: Candle[], axis: number): Candle[] => c.map((x) => ({ ...x, open: 2 * axis - x.open, close: 2 * axis - x.close, high: 2 * axis - x.low, low: 2 * axis - x.high }));
