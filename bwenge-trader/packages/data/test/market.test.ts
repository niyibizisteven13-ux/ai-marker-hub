import { describe, expect, it } from 'vitest';
import { dropClosedMarket, isGoldOpen } from '../src/market.js';

const at = (iso: string) => Date.parse(iso);
describe('gold market hours', () => {
  it('is closed from Friday 22:00 to Sunday 23:00 UTC and open otherwise', () => {
    expect(isGoldOpen(at('2026-12-11T21:45:00Z'))).toBe(true); expect(isGoldOpen(at('2026-12-11T22:00:00Z'))).toBe(false); expect(isGoldOpen(at('2026-12-12T12:15:00Z'))).toBe(false);
    expect(isGoldOpen(at('2026-12-13T22:45:00Z'))).toBe(false); expect(isGoldOpen(at('2026-12-13T23:00:00Z'))).toBe(true); expect(isGoldOpen(at('2026-12-14T09:00:00Z'))).toBe(true);
  });
  it('removes the weekend candles a feed may publish', () => {
    const c = (iso: string) => ({ time: at(iso), open: 1, high: 1, low: 1, close: 1 }); expect(dropClosedMarket([c('2026-12-11T10:00:00Z'), c('2026-12-12T12:15:00Z'), c('2026-12-14T00:00:00Z')])).toHaveLength(2);
  });
});
