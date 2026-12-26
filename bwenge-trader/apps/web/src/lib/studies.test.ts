import { describe, expect, it } from 'vitest';
import { bollinger, cci, compute, donchian, makeStudy, parseStudies, STUDIES, stochastic, studyLabel, vwap } from './studies.js';

const H = 3_600_000, T0 = Date.UTC(2026, 11, 7);
const candles = Array.from({ length: 420 }, (_, i) => { const c = 100 + Math.sin(i / 6) * 5 + i * 0.05; return { time: T0 + i * H, open: c - 0.3, high: c + 1, low: c - 1, close: c, volume: 10 + (i % 5) }; });

describe('indicators', () => {
  it('Bollinger bands sit the right number of deviations from the average', () => {
    const b = bollinger([1, 2, 3, 4, 5], 5, 2); expect(b.mid[4]).toBe(3); expect(b.up[4]).toBeCloseTo(3 + 2 * Math.sqrt(2)); expect(b.lo[4]).toBeCloseTo(3 - 2 * Math.sqrt(2)); expect(Number.isNaN(b.mid[3]!)).toBe(true);
  });
  it('VWAP weighs by volume and starts again each UTC day; without volume every candle counts the same', () => {
    const c = [{ time: T0, open: 0, high: 12, low: 6, close: 9, volume: 1 }, { time: T0 + H, open: 0, high: 30, low: 18, close: 24, volume: 3 }, { time: T0 + 24 * H, open: 0, high: 6, low: 3, close: 3, volume: 5 }];
    const v = vwap(c); expect(v[0]).toBe(9); expect(v[1]).toBeCloseTo((9 + 24 * 3) / 4); expect(v[2]).toBe(4);
    expect(vwap(c.map(({ volume: _v, ...x }) => x))[1]).toBeCloseTo((9 + 24) / 2);
  });
  it('stochastic, CCI and Donchian stay in their ranges', () => {
    const s = stochastic(candles, 14, 3, 3); for (const v of [...s.k, ...s.d]) if (Number.isFinite(v)) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(100); }
    expect(Number.isFinite(s.d[18]!)).toBe(true); expect(Number.isNaN(s.d[16]!)).toBe(true);
    const d = donchian(candles, 20); expect(d.up[50]).toBe(Math.max(...candles.slice(31, 51).map((c) => c.high))); expect(d.mid[50]).toBe((d.up[50]! + d.lo[50]!) / 2);
    expect(Math.abs(cci(candles, 20).at(-1)!)).toBeLessThan(400);
  });
  it('every study computes over real-looking candles, with its pane, levels and colours', () => {
    for (const def of STUDIES) {
      const s = makeStudy(def.id), out = compute(s, candles); expect(out.plots.length).toBe(def.plots.length);
      for (const p of out.plots) { expect(p.values.length).toBeGreaterThanOrEqual(candles.length); if (!def.gaps && p.kind !== 'dots' && p.key !== 'lag') expect([def.id, p.values.at(-1)]).not.toEqual([def.id, null]); expect(p.color).toBe(def.plots.find((q) => q.key === p.key)!.color); }
    }
    expect(compute(makeStudy('rsi'), candles).levels).toEqual([70, 50, 30]);
    expect(compute(makeStudy('volume'), candles.map(({ volume: _v, ...x }) => x))).toMatchObject({ plots: [], note: expect.stringContaining('no volume') });
  });
  it('labels studies by their settings, and reads saved ones safely', () => {
    expect(studyLabel(makeStudy('bb'))).toBe('BB 20 2'); expect(studyLabel(makeStudy('vwap'))).toBe('VWAP'); expect(makeStudy('rsi', { length: 9999 }).params.length).toBe(500);
    const back = parseStudies([makeStudy('ema', { length: 9 }), { id: 'nope' }, { id: 'rsi', params: { length: 'x' }, colors: { v: 'red;' } }, 5]);
    expect(back.map((s) => s.id)).toEqual(['ema', 'rsi']); expect(back[0]!.params.length).toBe(9); expect(back[1]!.params.length).toBe(14); expect(back[1]!.colors.v).toBe('#a78bfa');
  });
  it('leaves the volume of the candle still forming blank instead of drawing a zero', () => {
    const c = Array.from({ length: 30 }, (_, i) => ({ time: i * 300_000, open: 100, high: 101, low: 99, close: 100.5, ...(i < 29 ? { volume: 10 + i } : {}) }));
    const v = compute(makeStudy('volume', { length: 5 }), c).plots; expect(v[0]!.values[28]).toBe(38); expect(v[0]!.values[29]).toBeNull(); expect(v[1]!.values[29]).toBeNull();
    const zero = compute(makeStudy('volume'), c.map((x, i) => (i === 29 ? { ...x, volume: 0 } : x))).plots; expect(zero[0]!.values[29]).toBeNull();
  });
});
