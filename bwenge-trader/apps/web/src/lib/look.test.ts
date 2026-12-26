import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK, heikin, heikinAll, parseLook } from './look.js';
import { tidy } from './useOlder.js';
import { liveChange, offered } from './markets.js';

const c = (time: number, open: number, high: number, low: number, close: number) => ({ time, open, high, low, close });
describe('the chart look', () => {
  it('survives anything stored on the device', () => { expect(parseLook(null)).toEqual(DEFAULT_LOOK); expect(parseLook('{bad')).toEqual(DEFAULT_LOOK); expect(parseLook('{"type":"constructor","scale":"log","volume":false}')).toEqual({ ...DEFAULT_LOOK, scale: 'log', volume: false }); expect(parseLook('{"up":"#00ff00","down":"red;x"}')).toMatchObject({ up: '#00ff00', down: DEFAULT_LOOK.down }); });
  it('builds Heikin Ashi candles, and the last one alone equals the last of all', () => {
    const cs = [c(0, 10, 14, 8, 12), c(1, 12, 16, 11, 15)], ha = heikinAll(cs); expect(ha[0]).toEqual({ time: 0, open: 11, close: 11, high: 14, low: 8 }); expect(ha[1]).toEqual({ time: 1, open: 11, close: 13.5, high: 16, low: 11 }); expect(heikin(cs[1]!, ha[0]!)).toEqual(ha[1]);
  });
});
describe('older candles', () => { it('keeps only real ones, in order, each time once', () => { const bad = [c(0, 1, 1, 1, 1), c(20, 1, 1, 1, 1), c(10, 1, 1, 1, 1), c(20, 2, 2, 2, 2), c(15, NaN, 1, 1, 1), c(40, 1, 1, 1, 1)]; expect(tidy(bad, 40).map((x) => x.time)).toEqual([10, 20]); expect(tidy(undefined, 40)).toEqual([]); }); });
describe('live list prices', () => {
  const row = { id: 'BTCUSD', price: 110, change: 10 } as never;
  it('moves the day change with the price', () => { expect(liveChange(row, 120)).toBeCloseTo(20); expect(liveChange(row, null)).toBe(10); expect(liveChange({ id: 'BTCUSD', price: null, change: null } as never, 5)).toBeNull(); });
  it('offers only markets this server really has', () => { expect(offered(null)).not.toContain('AUDUSD'); expect(offered(null)).toContain('US500'); expect(offered([row])).toEqual(['BTCUSD']); });
});
