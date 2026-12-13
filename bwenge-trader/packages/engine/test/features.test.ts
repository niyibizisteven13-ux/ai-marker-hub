import { describe, expect, it } from 'vitest';
import { FEATURE_DIM, FEATURE_NAMES, featureVector, similarity, technicalRead, type Candle, type CandleSet, type Timeframe } from '../src/index.js';

const STEP_H: Record<string, number> = { M15: 0.25, H1: 1, H4: 4, D1: 24 }, NOW = Date.UTC(2026, 11, 9, 10);
function candles(tf: string, n: number, driftPerHour: number, wave: number): Candle[] {
  const h = STEP_H[tf]!, out: Candle[] = []; let prev = 0;
  for (let i = 0; i < n; i++) { const back = n - 1 - i, close = 2400 - driftPerHour * h * back + wave * Math.sqrt(h) * Math.sin((2 * Math.PI * i) / 10), open = i === 0 ? close : prev; out.push({ time: NOW - back * h * 3_600_000, open, high: Math.max(open, close) + 0.5 * Math.sqrt(h), low: Math.min(open, close) - 0.5 * Math.sqrt(h), close }); prev = close; } return out;
}
const sets = (drift: number): CandleSet => Object.fromEntries((['M15', 'H1', 'H4', 'D1'] as Timeframe[]).map((tf) => [tf, candles(tf, 320, drift, 3)])) as CandleSet;

describe('market features', () => {
  it('has a fixed length, named parts and values in a small range', () => {
    const v = featureVector(technicalRead(sets(0.1), NOW)!, ['london']); expect(v).toHaveLength(FEATURE_DIM); expect(FEATURE_NAMES).toHaveLength(FEATURE_DIM); expect(v.every((x) => Number.isFinite(x) && x >= -1.0001 && x <= 1.0001)).toBe(true); expect(v[FEATURE_NAMES.indexOf('London session')]).toBe(1); expect(v[FEATURE_NAMES.indexOf('Asia session')]).toBe(0);
  });
  it('is deterministic, and a missing timeframe counts as neutral instead of breaking it', () => {
    const t = technicalRead(sets(0.1), NOW)!; expect(featureVector(t, [])).toEqual(featureVector(t, [])); const partial = technicalRead({ H1: candles('H1', 320, 0.1, 3), M15: candles('M15', 320, 0.1, 3) }, NOW)!; const v = featureVector(partial, []); expect(v).toHaveLength(FEATURE_DIM); expect(v.slice(0, 6)).toEqual([0, 0, 0, 0, 0, 0]);
  });
  it('an uptrend looks like another uptrend, and unlike a downtrend', () => {
    const up1 = featureVector(technicalRead(sets(0.1), NOW)!, ['london']), up2 = featureVector(technicalRead(sets(0.12), NOW)!, ['london']), down = featureVector(technicalRead(sets(-0.1), NOW)!, ['london']);
    expect(similarity(up1, up2)).toBeGreaterThan(0.85); expect(similarity(up1, down)).toBeLessThan(similarity(up1, up2) - 0.3); expect(similarity(up1, up1)).toBeCloseTo(1, 6);
  });
  it('similarity handles empty and zero vectors', () => { expect(similarity([], [])).toBe(0); expect(similarity([0, 0], [1, 1])).toBe(0); expect(similarity([1, 0], [-1, 0])).toBe(-1); });
});
