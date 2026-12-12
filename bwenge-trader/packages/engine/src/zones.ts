import type { Candle } from './types.js';

export interface Zone {
  kind: 'demand' | 'supply'; high: number; low: number;
  /** Index of the first base candle and of the impulse candle that left the base. */
  baseStart: number; impulseIndex: number; from: number;
  /** Times price came back into the zone after it formed (0 = untested). */
  touches: number; broken: boolean; strength: number;
}

/**
 * Supply and demand zones: a tight BASE of 1 to `baseMaxCandles` small candles followed by an IMPULSE candle that leaves it with a
 * large body in one direction. The zone is the full range of the base. It is judged fresh (untested) or tested by counting later
 * candles that trade back into it, and `broken` once a candle closes through the far edge. Strength (0 to 100) rewards a big
 * departure, a tight base and freshness.
 */
export function findZones(c: Candle[], atrSeries: number[], opts: { impulseAtr: number; baseMaxCandles: number; baseBodyAtr: number }, upTo = c.length - 1): Zone[] {
  const zones: Zone[] = [];
  for (let i = 1; i <= upTo; i++) {
    const a = atrSeries[i - 1]; if (a === undefined || !Number.isFinite(a) || a <= 0) continue;
    const imp = c[i]!, body = Math.abs(imp.close - imp.open);
    if (body < opts.impulseAtr * a || (imp.high - imp.low) < opts.impulseAtr * a) continue;
    const bull = imp.close > imp.open;
    // Base: up to N small candles immediately before the impulse.
    let start = i; while (start - 1 >= 0 && i - (start - 1) <= opts.baseMaxCandles) { const b = c[start - 1]!; if (Math.abs(b.close - b.open) <= opts.baseBodyAtr * a && (b.high - b.low) <= 1.2 * a) start--; else break; }
    if (start === i) continue;
    const base = c.slice(start, i); const high = Math.max(...base.map((x) => x.high)), low = Math.min(...base.map((x) => x.low));
    // The impulse must actually leave the base.
    if (bull ? imp.close <= high : imp.close >= low) continue;
    let touches = 0, broken = false, inside = false;
    for (let j = i + 1; j <= upTo; j++) {
      const x = c[j]!; const overlaps = x.low <= high && x.high >= low;
      if (bull ? x.close < low : x.close > high) { broken = true; break; }
      if (overlaps && !inside) touches++; inside = overlaps;
    }
    const size = Math.min(40, (body / a - opts.impulseAtr) * 20 + 20);
    const tight = Math.max(0, 15 * (1 - (high - low) / (1.5 * a)));
    const fresh = touches === 0 ? 30 : touches === 1 ? 15 : 0;
    const left = c.slice(Math.max(0, start - 12), start); const breaksStructure = left.length > 0 && (bull ? imp.close > Math.max(...left.map((x) => x.high)) : imp.close < Math.min(...left.map((x) => x.low)));
    zones.push({ kind: bull ? 'demand' : 'supply', high, low, baseStart: start, impulseIndex: i, from: c[start]!.time, touches, broken, strength: Math.round(Math.min(100, size + tight + fresh + (breaksStructure ? 15 : 0))) });
  }
  return zones;
}
