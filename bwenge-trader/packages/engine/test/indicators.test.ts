import { describe, expect, it } from 'vitest';
import { atr, ema, rsi, sma, volumeRatio } from '../src/indicators.js';
import { bars } from './helpers.js';

describe('indicators', () => {
  it('ema is seeded with the simple average and then follows the formula', () => {
    const e = ema([1, 2, 3, 4, 5], 3);
    expect(e[0]).toBeNaN(); expect(e[1]).toBeNaN(); expect(e[2]).toBeCloseTo(2); expect(e[3]).toBeCloseTo(3); expect(e[4]).toBeCloseTo(4);
  });
  it('ema of a constant is that constant', () => expect(ema(Array(30).fill(7), 21).at(-1)).toBeCloseTo(7));
  it('sma averages the window', () => { const s = sma([1, 2, 3, 4, 5, 6], 3); expect(s[2]).toBeCloseTo(2); expect(s[5]).toBeCloseTo(5); });
  it('atr of constant-range candles equals the range', () => {
    const c = bars(Array.from({ length: 30 }, () => [100, 101, 99, 100] as [number, number, number, number]));
    expect(atr(c, 14).at(-1)).toBeCloseTo(2); expect(atr(c, 14)[13]).toBeNaN(); expect(atr(c, 14)[14]).toBeCloseTo(2);
  });
  it('atr counts gaps through the previous close', () => {
    const c = bars([[100, 101, 99, 100], [110, 111, 109, 110]]); expect(atr(c, 1)[1]).toBeCloseTo(11);
  });
  it('rsi is 100 for a pure rise, 0 for a pure fall and 50-ish for alternation', () => {
    expect(rsi(Array.from({ length: 30 }, (_, i) => 100 + i), 14).at(-1)).toBe(100);
    expect(rsi(Array.from({ length: 30 }, (_, i) => 100 - i), 14).at(-1)).toBeCloseTo(0);
    expect(rsi(Array.from({ length: 60 }, (_, i) => 100 + (i % 2)), 14).at(-1)).toBeGreaterThan(40);
  });
  it('volumeRatio is null without volume and a ratio with it', () => {
    const plain = bars(Array.from({ length: 30 }, () => [1, 2, 0, 1] as [number, number, number, number]));
    expect(volumeRatio(plain)).toBeNull();
    const withVol = plain.map((x, i) => ({ ...x, volume: i === 29 ? 300 : 100 }));
    expect(volumeRatio(withVol, 20)).toBeCloseTo(3);
  });
});
