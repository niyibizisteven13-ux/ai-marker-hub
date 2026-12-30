import { describe, expect, it } from 'vitest';
import { busyHours, checklist, sideFrom, technicalRead, weekTrend, type Candle, type Timeframe } from '../src/index.js';

const NOW = Date.UTC(2026, 2, 11, 9), MS: Partial<Record<Timeframe, number>> = { M15: 900_000, H1: 3_600_000, H4: 14_400_000, D1: 86_400_000 };
const candles = (tf: Timeframe, drift: number): Candle[] => { let p = 3000; return Array.from({ length: 320 }, (_, i) => { const open = p, close = p + drift * 10 + Math.sin(i / (tf === 'D1' ? 12 : 4)) * 6; p = close; return { time: NOW - (320 - i) * MS[tf]!, open, close, high: Math.max(open, close) + 2, low: Math.min(open, close) - 2, volume: 1 }; }); };
const sets = (day: number, rest = day) => ({ D1: candles('D1', day), H4: candles('H4', rest), H1: candles('H1', rest), M15: candles('M15', rest) });

describe('the steps before a trade', () => {
  it('the day decides the side, also when the smaller charts disagree', () => {
    expect(sideFrom(technicalRead(sets(0.1), NOW)!)).toBe('buy'); const mixed = technicalRead(sets(-0.1, 0.1), NOW)!; expect(sideFrom(mixed)).toBe('sell'); expect(mixed.text).toMatch(/Reasons for a sell: \d of \d\./);
  });
  it('counts what is there and says what is missing', () => {
    const t = technicalRead(sets(0.1), NOW)!, c = checklist(t, 'buy', NOW), against = checklist(t, 'sell', NOW); expect(c.checks.find((x) => x.id === 'day')!.on).toBe(true); expect(c.checks.find((x) => x.id === 'week')!.on).toBe(true); expect(against.have).toBeLessThan(c.have);
    expect(c.have).toBe(c.checks.filter((x) => x.on).length); expect(t.text).toContain(`Reasons for a buy: ${c.have} of ${c.of}. There: weekly trend, daily trend`); expect(c.checks.find((x) => x.id === 'candle')!.on && !c.checks.find((x) => x.id === 'zone')!.on).toBe(false);
  });
  it('does not guess a week from a few days, and knows the busy hours', () => { expect(weekTrend(candles('D1', 0.1).slice(-60))).toBeNull(); expect(weekTrend(candles('D1', -0.1))).toBe('down'); expect(busyHours(NOW)).toBe(true); expect(busyHours(Date.UTC(2026, 2, 14, 9))).toBe(false); expect(busyHours(Date.UTC(2026, 2, 11, 2))).toBe(false); });
});
