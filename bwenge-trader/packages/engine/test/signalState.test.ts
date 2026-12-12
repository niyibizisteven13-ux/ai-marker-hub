import { describe, expect, it } from 'vitest';
import { advanceSignal, freezeSignal, hashId, resultR } from '../src/signalState.js';
import type { Candle, Signal } from '../src/types.js';

const T = 1_000_000;
const sig = (over: Partial<Signal> = {}): Signal => freezeSignal({ id: 'x', symbol: 'XAUUSD', timeframe: 'M15', time: T, direction: 'long', entryPrice: 100, stopLoss: 98, takeProfits: [104, 106], riskReward: 2, confidence: 70, reasons: ['r'], tags: ['demand'], invalidationLevel: 99, expiresAt: T + 8 * 900_000, status: 'pending', ...over });
const c = (n: number, o: number, h: number, l: number, cl: number): Candle => ({ time: T + n * 900_000, open: o, high: h, low: l, close: cl });

describe('signal status machine', () => {
  it('is frozen and advancing returns a new copy without touching the original', () => {
    const s = sig(); const n = advanceSignal(s, c(0, 100, 101, 99.5, 100.5));
    expect(Object.isFrozen(s)).toBe(true); expect(Object.isFrozen(n)).toBe(true); expect(s.status).toBe('pending'); expect(n.status).toBe('triggered');
    const { status: _a, ...a } = s, { status: _b, ...b } = n; expect(b).toEqual(a);
    expect(() => { (s as any).entryPrice = 1; }).toThrow();
  });
  it('pending stays pending until price trades through the entry', () => {
    expect(advanceSignal(sig(), c(0, 103, 104, 102, 103.5)).status).toBe('pending');
  });
  it('triggered then hits the target', () => {
    const t = advanceSignal(sig(), c(0, 100, 101, 99.5, 100.5)); expect(advanceSignal(t, c(1, 100.5, 104.5, 100, 104)).status).toBe('hit_tp');
  });
  it('triggered then hits the stop', () => {
    const t = advanceSignal(sig(), c(0, 100, 101, 99.5, 100.5)); const e = advanceSignal(t, c(1, 100, 100.5, 97.5, 98));
    expect(e.status).toBe('hit_sl'); expect(resultR(e)).toBe(-1);
  });
  it('a candle touching both stop and target counts as the stop (pessimistic)', () => {
    const t = advanceSignal(sig(), c(0, 100, 101, 99.5, 100.5)); expect(advanceSignal(t, c(1, 100.5, 105, 97, 100)).status).toBe('hit_sl');
  });
  it('the trigger candle itself can end the trade, stop first', () => {
    expect(advanceSignal(sig(), c(0, 100, 105, 97, 100)).status).toBe('hit_sl');
    expect(advanceSignal(sig(), c(0, 100, 105, 99.5, 104.5)).status).toBe('hit_tp');
  });
  it('pending expires after its time and when closed beyond the invalidation level', () => {
    expect(advanceSignal(sig(), c(8, 103, 104, 102, 103)).status).toBe('expired');
    expect(advanceSignal(sig(), c(0, 103, 103.5, 98.6, 98.8)).status).toBe('expired');
  });
  it('final statuses never change and candles before the signal are ignored', () => {
    const done = advanceSignal(advanceSignal(sig(), c(0, 100, 101, 99.5, 100.5)), c(1, 100.5, 105, 100, 104)); expect(done.status).toBe('hit_tp');
    expect(advanceSignal(done, c(2, 104, 104, 90, 90))).toBe(done);
    expect(advanceSignal(sig(), c(-1, 100, 105, 90, 100)).status).toBe('pending');
  });
  it('works for shorts', () => {
    const s = sig({ direction: 'short', entryPrice: 100, stopLoss: 102, takeProfits: [96, 94], invalidationLevel: 101 });
    const t = advanceSignal(s, c(0, 100, 100.5, 99.5, 99.8)); expect(t.status).toBe('triggered'); expect(advanceSignal(t, c(1, 99, 99.5, 95.5, 96)).status).toBe('hit_tp');
  });
  it('hashId is stable', () => { expect(hashId('abc')).toBe(hashId('abc')); expect(hashId('abc')).not.toBe(hashId('abd')); });
});
