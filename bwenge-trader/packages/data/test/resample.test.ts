import { describe, expect, it } from 'vitest';
import { TF_MS, type Candle } from '@bwenge/engine';
import { buildAllTimeframes, resample } from '../src/resample.js';
import { isGoldSymbol, vendorSymbol } from '../src/provider.js';

const D = Date.UTC(2024, 0, 2);
const m5 = (n: number, start = D): Candle[] => Array.from({ length: n }, (_, i) => ({ time: start + i * TF_MS.M5, open: 100 + i, high: 101 + i, low: 99 + i, close: 100.5 + i, volume: 1 }));
describe('resample', () => {
  it('builds M15 from M5 with the right open, high, low, close and volume', () => {
    const r = resample(m5(6), 'M5', 'M15'); expect(r).toHaveLength(2);
    expect(r[0]).toEqual({ time: D, open: 100, high: 103, low: 99, close: 102.5, volume: 3 }); expect(r[1]!.time).toBe(D + TF_MS.M15);
  });
  it('drops a first bucket that starts mid-period and a last bucket that ends mid-period', () => {
    const r = resample(m5(7, D + TF_MS.M5), 'M5', 'M15'); // starts at 00:05 and ends at 00:40 (last bar 00:35)
    expect(r.map((x) => x.time)).toEqual([D + TF_MS.M15]); // only 00:15 is complete; 00:00 starts late and 00:30 ends early
  });
  it('keeps interior buckets with missing bars (market closed)', () => {
    const c = m5(12).filter((x) => x.time !== D + 7 * TF_MS.M5); const r = resample(c, 'M5', 'M15'); expect(r).toHaveLength(4);
    expect(r[1]).toMatchObject({ open: 103 });
  });
  it('aligns H4 and D1 to UTC', () => {
    const h1: Candle[] = Array.from({ length: 48 }, (_, i) => ({ time: D + i * TF_MS.H1, open: i, high: i + 1, low: i - 1, close: i + 0.5 }));
    const h4 = resample(h1, 'H1', 'H4'); expect(h4).toHaveLength(12); expect(new Date(h4[1]!.time).getUTCHours()).toBe(4);
    const d1 = resample(h1, 'H1', 'D1'); expect(d1).toHaveLength(2); expect(d1[0]).toMatchObject({ open: 0, close: 23.5, high: 24, low: -1 });
  });
  it('refuses to go from a longer to a shorter timeframe', () => { expect(() => resample(m5(3), 'H1', 'M5')).toThrow(); });
  it('same timeframe returns a copy', () => { const c = m5(3); const r = resample(c, 'M5', 'M5'); expect(r).toEqual(c); expect(r[0]).not.toBe(c[0]); });
  it('buildAllTimeframes makes everything at or above the base', () => {
    const all = buildAllTimeframes(m5(600), 'M5'); expect(Object.keys(all).sort()).toEqual(['D1', 'H1', 'H4', 'M10', 'M15', 'M30', 'M5'].sort()); expect(all.M1).toBeUndefined();
  });
});
describe('symbols', () => {
  it('recognises gold under broker naming differences', () => {
    for (const s of ['XAUUSD', 'xauusd', 'XAU/USD', 'XAU_USD', 'XAUUSDm', 'XAUUSD.pro', 'GOLD']) expect(isGoldSymbol(s), s).toBe(true);
    for (const s of ['EURUSD', 'XAGUSD', 'BTCUSD']) expect(isGoldSymbol(s), s).toBe(false);
  });
  it('maps to the vendor name', () => { expect(vendorSymbol('hyperliquid')).toBe('xyz:GOLD'); expect(vendorSymbol('Yahoo')).toBe('GC=F'); expect(() => vendorSymbol('nobody')).toThrow(); });
});
