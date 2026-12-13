import { describe, expect, it } from 'vitest';
import { countdownText, msToClose } from './countdown.js';

const T = Date.UTC(2026, 11, 13, 10, 0);
describe('candle countdown', () => {
  it('a 5-minute candle counts from 05:00 down to 00:00', () => {
    expect(countdownText(msToClose(T, 'M5', T)!)).toBe('05:00'); expect(countdownText(msToClose(T, 'M5', T + 1000)!)).toBe('04:59'); expect(countdownText(msToClose(T, 'M5', T + 272_400)!)).toBe('00:28'); expect(countdownText(msToClose(T, 'M5', T + 299_000)!)).toBe('00:01'); expect(countdownText(msToClose(T, 'M5', T + 300_000)!)).toBe('05:00');
  });
  it('follows the timeframe: 15 minutes, an hour and more, four hours, a day', () => {
    expect(countdownText(msToClose(T, 'M15', T + 60_000)!)).toBe('14:00'); expect(countdownText(msToClose(T, 'H1', T + 60_000)!)).toBe('59:00'); expect(countdownText(msToClose(T, 'H4', T)!)).toBe('4:00:00'); expect(countdownText(msToClose(T, 'H4', T + 3_723_000)!)).toBe('2:57:57'); expect(countdownText(msToClose(T, 'D1', T + 1000)!)).toBe('23:59:59');
  });
  it('keeps counting on the candles\' own clock when the vendor is a candle or two behind', () => {
    expect(countdownText(msToClose(T - 300_000, 'M5', T + 60_000)!)).toBe('04:00'); expect(countdownText(msToClose(T - 600_000, 'M5', T + 90_000)!)).toBe('03:30'); expect(countdownText(msToClose(T - 900_000, 'M15', T + 120_000)!)).toBe('13:00'); expect(countdownText(msToClose(T - 3_600_000, 'H1', T + 30_000)!)).toBe('59:30');
  });
  it('shows nothing when the newest candle is old (closed market, replay, stale data) or in the future', () => {
    expect(msToClose(T, 'M5', T - 1)).toBeNull(); expect(msToClose(T - 86_400_000, 'M15', T)).toBeNull(); expect(msToClose(T - 2 * 86_400_000, 'D1', T)).toBeNull(); expect(msToClose(T - 3_600_000, 'M5', T)).toBeNull();
  });
});
