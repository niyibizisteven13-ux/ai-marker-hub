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

import { marketStatus, untilText } from '../src/market.js';
describe('market status', () => {
  it('says when a closed weekend ends and when an open week closes', () => {
    const sat = marketStatus(Date.parse('2026-12-12T13:20:00Z')); expect(sat.open).toBe(false); expect(new Date(sat.changesAt).toISOString()).toBe('2026-12-13T23:00:00.000Z');
    const wed = marketStatus(Date.parse('2026-12-09T10:00:00Z')); expect(wed.open).toBe(true); expect(new Date(wed.changesAt).toISOString()).toBe('2026-12-11T22:00:00.000Z');
  });
  it('writes the wait in plain units', () => { expect(untilText(35 * 60_000)).toBe('35m'); expect(untilText(14 * 3_600_000 + 5 * 60_000)).toBe('14h 5m'); expect(untilText(52 * 3_600_000)).toBe('2d 4h'); });
});
