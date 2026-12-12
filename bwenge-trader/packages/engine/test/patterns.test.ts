import { describe, expect, it } from 'vitest';
import { isEngulfing, isInsideBar, isPinBar, isStar, patternsAt } from '../src/patterns.js';
import { bars } from './helpers.js';

const c = (o: number, h: number, l: number, cl: number) => bars([[o, h, l, cl]])[0]!;
describe('candlestick patterns', () => {
  it('bullish pin bar: long lower wick, small body near the high', () => {
    expect(isPinBar(c(108, 108.7, 106.3, 108.6))).toBe('bull');
    expect(isPinBar(c(106.5, 108.7, 106.3, 108.6))).toBeNull(); // big body, small wick
  });
  it('bearish pin bar: long upper wick, small body near the low', () => {
    expect(isPinBar(c(102, 105.4, 101.9, 102.2))).toBe('bear');
    expect(isPinBar(c(103.5, 104.6, 102.5, 103.9))).toBeNull(); // no dominant wick
  });
  it('pin bars below the minimum range are ignored', () => expect(isPinBar(c(108, 108.7, 106.3, 108.6), 5)).toBeNull());
  it('bullish and bearish engulfing need opposite colours and a covering body', () => {
    expect(isEngulfing(c(105, 105.2, 103.8, 104), c(103.8, 106.5, 103.5, 106))).toBe('bull');
    expect(isEngulfing(c(104, 105.2, 103.8, 105), c(105.2, 105.5, 102.5, 103))).toBe('bear');
    expect(isEngulfing(c(105, 105.2, 103.8, 104), c(104.2, 105.5, 104, 105))).toBeNull(); // smaller body
    expect(isEngulfing(c(104, 105, 103.8, 104.9), c(105, 106.5, 104.9, 106.3))).toBeNull(); // same colour
  });
  it('inside bar sits within the previous range', () => {
    expect(isInsideBar(c(100, 105, 95, 102), c(101, 103, 97, 100))).toBe(true);
    expect(isInsideBar(c(100, 105, 95, 102), c(101, 106, 97, 100))).toBe(false);
  });
  it('morning star: big down candle, small candle, big up candle past the midpoint', () => {
    expect(isStar(c(110, 110.2, 103.8, 104), c(103.5, 104, 102.8, 103.6), c(103.8, 108.8, 103.6, 108.5))).toBe('bull');
    expect(isStar(c(110, 110.2, 103.8, 104), c(103.5, 104, 102.8, 103.6), c(103.8, 106, 103.6, 105.5))).toBeNull(); // does not reach the midpoint (107)
  });
  it('evening star is the mirror', () => {
    expect(isStar(c(100, 106.2, 99.8, 106), c(106.5, 107.2, 106, 106.7), c(106.2, 106.4, 101.2, 101.5))).toBe('bear');
  });
  it('patternsAt reports everything completed on the last candle', () => {
    const rows = bars([[105, 105.2, 103.8, 104], [103.8, 106.5, 103.5, 106]]);
    expect(patternsAt(rows, 1).map((p) => `${p.name}:${p.direction}`)).toContain('engulfing:bull');
    expect(patternsAt(bars([[100, 105, 95, 102], [101, 103, 97, 100]]), 1).map((p) => p.name)).toContain('inside_bar');
    expect(patternsAt(rows, 9)).toEqual([]);
  });
});
