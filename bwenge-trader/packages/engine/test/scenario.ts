import type { Candle, CandleSet } from '../src/types.js';
import { fromPivots, mirror } from './helpers.js';

/** Open time of the last M15 candle: 14:00 UTC, so the analysis happens at 14:15, inside both the London and New York sessions. */
export const LAST_M15 = Date.UTC(2026, 2, 10, 14, 0);
const M15 = 900_000, H1 = 3_600_000;

/**
 * A textbook long: an hourly uptrend, then on M15 a quiet base, a big impulse up (a demand zone), a run to new highs, a pullback, and on
 * the last candle a bullish pin bar that taps the zone. The last M15 candle is index 100.
 */
export function longScenario(): { candles: CandleSet; m15: Candle[]; h1: Candle[] } {
  const start = LAST_M15 - 100 * M15;
  const m15 = fromPivots([[0, 2290], [10, 2298], [18, 2293], [28, 2304], [36, 2298], [46, 2308], [54, 2303], [59, 2306], [60, 2306.2], [61, 2306.4], [76, 2322], [90, 2311], [95, 2313], [99, 2309.6]], start, 'M15', 0.5);
  // Base (indexes 60, 61): two tight candles. Impulse (62): a big bullish candle that leaves the base.
  m15[60] = { time: start + 60 * M15, open: 2306.3, high: 2306.9, low: 2306.0, close: 2306.4 };
  m15[61] = { time: start + 61 * M15, open: 2306.4, high: 2306.8, low: 2306.1, close: 2306.3 };
  m15[62] = { time: start + 62 * M15, open: 2306.4, high: 2312.8, low: 2306.3, close: 2312.5 };
  // Last candle: bullish pin bar into the zone.
  m15.push({ time: start + 100 * M15, open: 2308.0, high: 2308.7, low: 2306.3, close: 2308.6 });
  const h1 = fromPivots([[0, 2250], [10, 2262], [16, 2257], [26, 2275], [32, 2268], [44, 2288], [50, 2281], [62, 2300], [66, 2295], [79, 2312]], LAST_M15 - 80 * H1 + 0, 'H1', 0.6);
  return { candles: { M15: m15, H1: h1 }, m15, h1 };
}

/** The same scenario flipped around a price axis: an hourly downtrend, a supply zone and a bearish pin bar. */
export function shortScenario() {
  const L = longScenario(); const axis = 2300;
  const m15 = mirror(L.m15, axis), h1 = mirror(L.h1, axis);
  return { candles: { M15: m15, H1: h1 } as CandleSet, m15, h1 };
}
