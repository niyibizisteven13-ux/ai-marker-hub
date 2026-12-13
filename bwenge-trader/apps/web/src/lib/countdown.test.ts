import { describe, expect, it } from 'vitest';
import { countdownText, msToClose } from './countdown.js';

const T = Date.UTC(2026, 11, 13, 10, 0);
describe('candle countdown', () => {
  it('a 5-minute candle counts from 05:00 down to 00:00', () => {
    expect(countdownText(msToClose(T, 'M5', T)!)).toBe('05:00'); expect(countdownText(msToClose(T, 'M5', T + 1000)!)).toBe('04:59'); expect(countdownText(msToClose(T, 'M5', T + 272_400)!)).toBe('00:28'); expect(countdownText(msToClose(T, 'M5', T + 299_000)!)).toBe('00:01'); expect(countdownText(msToClose(T, 'M5', T + 300_000)!)).toBe('00:00');
  });
  it('follows the timeframe: 15 minutes, an hour and more, four hours, a day', () => {
    expect(countdownText(msToClose(T, 'M15', T + 60_000)!)).toBe('14:00'); expect(countdownText(msToClose(T, 'H1', T + 60_000)!)).toBe('59:00'); expect(countdownText(msToClose(T, 'H4', T)!)).toBe('4:00:00'); expect(countdownText(msToClose(T, 'H4', T + 3_723_000)!)).toBe('2:57:57'); expect(countdownText(msToClose(T, 'D1', T + 1000)!)).toBe('23:59:59');
  });
  it('shows nothing when that candle is not the one forming now (closed market, replay, stale data)', () => {
    expect(msToClose(T, 'M5', T + 300_001)).toBeNull(); expect(msToClose(T, 'M5', T - 1)).toBeNull(); expect(msToClose(T - 86_400_000, 'M15', T)).toBeNull();
  });
});
