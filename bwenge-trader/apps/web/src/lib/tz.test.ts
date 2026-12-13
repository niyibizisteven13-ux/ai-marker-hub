import { afterEach, describe, expect, it, vi } from 'vitest';
import { axis, dayHm, full, md, mdHm, offsetLabel } from './tz.js';

const T = Date.UTC(2026, 11, 9, 22, 30, 5); // Wed 9 Dec 2026 22:30:05 UTC
const use = (id: string) => vi.stubGlobal('localStorage', { getItem: () => id, setItem: () => {} });
afterEach(() => vi.unstubAllGlobals());

describe('time zones', () => {
  it('shows UTC as UTC and Kigali two hours ahead, crossing midnight into the next day', () => {
    use('UTC'); expect(mdHm(T)).toBe('12-09 22:30'); expect(full(T)).toBe('2026.12.09 22:30:05'); expect(offsetLabel()).toBe('UTC');
    use('Africa/Kigali'); expect(mdHm(T)).toBe('12-10 00:30'); expect(md(T)).toBe('12-10'); expect(dayHm(T)).toBe('Thu 10 Dec 00:30'); expect(offsetLabel()).toBe('UTC+2');
  });
  it('follows daylight saving where the place has it (New York is UTC-5 in winter, UTC-4 in summer)', () => {
    use('America/New_York'); expect(mdHm(T)).toBe('12-09 17:30'); expect(mdHm(Date.UTC(2026, 6, 9, 22, 30))).toBe('07-09 18:30');
  });
  it('labels a chart tick with the time, or the date at local midnight', () => {
    use('Africa/Kigali'); expect(axis(T)).toBe('00:30'); expect(axis(Date.UTC(2026, 11, 9, 22, 0))).toBe('10 Dec'); expect(axis(Date.UTC(2026, 11, 9, 10, 15))).toBe('12:15');
  });
});
