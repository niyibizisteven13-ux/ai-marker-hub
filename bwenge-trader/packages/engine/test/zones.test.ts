import { describe, expect, it } from 'vitest';
import { atr } from '../src/indicators.js';
import { findZones } from '../src/zones.js';
import { bars } from './helpers.js';

type Row = [number, number, number, number];
const filler = (n: number, mid = 100): Row[] => Array.from({ length: n }, (_, i) => [mid + (i % 2 ? 0.25 : -0.25), mid + 1, mid - 1, mid + (i % 2 ? -0.25 : 0.25)] as Row);
const opts = { impulseAtr: 1.5, baseMaxCandles: 2, baseBodyAtr: 0.6 };

describe('supply and demand zones', () => {
  // 20 quiet candles (range 2, ATR about 2), a 2-candle base, then a big bullish impulse.
  const demandRows: Row[] = [...filler(20), [100.1, 100.6, 99.8, 100.3], [100.3, 100.7, 99.9, 100.2], [100.3, 105.2, 100.2, 105.0], [105.0, 106, 104.5, 105.5]];
  it('finds a demand zone from a base and an upward impulse', () => {
    const c = bars(demandRows); const z = findZones(c, atr(c, 14), opts);
    expect(z).toHaveLength(1);
    expect(z[0]).toMatchObject({ kind: 'demand', impulseIndex: 22, baseStart: 20, touches: 0, broken: false });
    expect(z[0]!.low).toBeCloseTo(99.8); expect(z[0]!.high).toBeCloseTo(100.7);
    expect(z[0]!.strength).toBeGreaterThan(40);
  });
  it('finds a supply zone from a base and a downward impulse', () => {
    const c = bars([...filler(20), [100.1, 100.6, 99.8, 100.3], [100.3, 100.7, 99.9, 100.2], [100.2, 100.3, 95.0, 95.2], [95.2, 95.8, 94.5, 94.9]]);
    const z = findZones(c, atr(c, 14), opts); expect(z).toHaveLength(1); expect(z[0]).toMatchObject({ kind: 'supply', touches: 0 });
  });
  it('counts a return into the zone as a test, once per visit, and keeps it unbroken', () => {
    const c = bars([...demandRows, [105.4, 105.6, 103, 103.5], [103.5, 104, 100.5, 101], [101, 101.5, 100.4, 101.2], [101.2, 106, 101, 105.8], [105.8, 106.5, 100.6, 101]]);
    const z = findZones(c, atr(c, 14), opts)[0]!; expect(z.touches).toBe(2); expect(z.broken).toBe(false);
    const fresh = z.strength, c2 = bars(demandRows); expect(findZones(c2, atr(c2, 14), opts)[0]!.strength).toBeGreaterThan(fresh);
  });
  it('marks the zone broken when a candle closes through its far edge', () => {
    const c = bars([...demandRows, [105.5, 105.6, 99, 99.2]]);
    expect(findZones(c, atr(c, 14), opts)[0]!.broken).toBe(true);
  });
  it('ignores a small move that is not an impulse', () => {
    const c = bars([...filler(20), [100.1, 100.6, 99.8, 100.3], [100.3, 100.7, 99.9, 100.2], [100.3, 101.5, 100.2, 101.4]]);
    expect(findZones(c, atr(c, 14), opts)).toHaveLength(0);
  });
  it('does not use candles after `upTo` (zones as they stood earlier)', () => {
    const c = bars(demandRows); expect(findZones(c, atr(c, 14), opts, 21)).toHaveLength(0);
  });
});
