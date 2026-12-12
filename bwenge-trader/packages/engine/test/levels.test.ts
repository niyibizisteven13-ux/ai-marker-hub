import { describe, expect, it } from 'vitest';
import { clusterLevels, previousDay, previousWeek, sessionRanges, sessionsAt } from '../src/levels.js';
import { DEFAULT_CONFIG } from '../src/types.js';
import type { Swing } from '../src/structure.js';
import { bars } from './helpers.js';

const s = (i: number, p: number, type: 'high' | 'low' = 'high'): Swing => ({ index: i, time: i, price: p, type, confirmedIndex: i + 3 });
describe('levels', () => {
  it('clusters nearby swing prices into support/resistance with a touch count', () => {
    const l = clusterLevels([s(1, 100), s(5, 100.2, 'low'), s(9, 99.9), s(12, 120)], 0.5);
    expect(l).toHaveLength(1); expect(l[0]!.touches).toBe(3); expect(l[0]!.price).toBeCloseTo(100.0333, 3);
    expect(clusterLevels([s(1, 100), s(2, 120)], 0.5)).toHaveLength(0);
  });
  it('previous day uses the last completed daily candle', () => {
    const d1 = bars([[1, 20, 5, 10], [10, 30, 8, 25]], Date.UTC(2026, 2, 8), 'D1'); const p = previousDay(d1)!;
    expect(p.high).toBe(30); expect(p.low).toBe(8); expect(previousDay([])).toBeNull();
  });
  it('previous week is the last complete Monday-to-Sunday week', () => {
    // 2026-03-02 is a Monday. Days of that week, then days of the current week (from 2026-03-09).
    const d1 = bars([[1, 10, 1, 5], [5, 14, 2, 6], [6, 12, 0.5, 7], [7, 9, 3, 8], [8, 11, 4, 9], [9, 10, 4, 9], [9, 10, 4, 9], [9, 50, 1, 9]], Date.UTC(2026, 2, 2), 'D1');
    const w = previousWeek(d1, Date.UTC(2026, 2, 11, 10))!; expect(w.high).toBe(14); expect(w.low).toBe(0.5);
    expect(previousWeek([], Date.now())).toBeNull();
  });
  it('knows which session a time belongs to, including the London / New York overlap', () => {
    const t = (h: number) => Date.UTC(2026, 2, 10, h, 30);
    expect(sessionsAt(t(3), DEFAULT_CONFIG.sessions)).toEqual(['asia']);
    expect(sessionsAt(t(9), DEFAULT_CONFIG.sessions)).toEqual(['london']);
    expect(sessionsAt(t(14), DEFAULT_CONFIG.sessions).sort()).toEqual(['london', 'newyork']);
    expect(sessionsAt(t(22), DEFAULT_CONFIG.sessions)).toEqual([]);
  });
  it('session ranges cover today so far and the previous day, and never include future candles', () => {
    const start = Date.UTC(2026, 2, 9, 0, 0); // prior day 00:00, hourly candles for 36 hours
    const c = bars(Array.from({ length: 36 }, (_, i) => [100 + i, 101 + i, 99 + i, 100 + i] as [number, number, number, number]), start, 'H1');
    const now = Date.UTC(2026, 2, 10, 9, 0); const r = sessionRanges(c, now, DEFAULT_CONFIG.sessions);
    const asiaToday = r.find((x) => x.session === 'asia' && x.day === Date.UTC(2026, 2, 10))!; expect(asiaToday.complete).toBe(true); expect(asiaToday.low).toBe(99 + 24); expect(asiaToday.high).toBe(101 + 30);
    const londonToday = r.find((x) => x.session === 'london' && x.day === Date.UTC(2026, 2, 10))!; expect(londonToday.complete).toBe(false);
    expect(londonToday.high).toBe(101 + 33); // candles up to 09:00 only (index 33)
    expect(r.find((x) => x.session === 'newyork' && x.day === Date.UTC(2026, 2, 10))).toBeUndefined();
  });
});
