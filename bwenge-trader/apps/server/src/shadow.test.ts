import { describe, expect, it } from 'vitest';
import type { Candle } from '@bwenge/engine';
import { BASE_EXITS, CHAMPION, SEED_CHALLENGERS, advanceShadow, isBase, mutate, openShadow, pickSide, rng } from './shadow.js';
import type { Outlook, Quality } from './predict.js';

const Q = (verdict: Quality['verdict']): Quality => ({ verdict, auc: 0.6, testSize: 500, spread: 0.12, brier: 0.2, baseBrier: 0.24, text: 'x' });
const outlook = (buy: number, sell: number, lean: Outlook['lean'] = 'none', v: Quality['verdict'] = 'weak'): Outlook => ({ buy: { chance: buy, expectedR: 0.1, base: 0.4 }, sell: { chance: sell, expectedR: 0.1, base: 0.4 }, lean, quality: { buy: Q(v), sell: Q(v) } });
const T0 = Date.UTC(2026, 11, 14, 10, 0), M = 900_000;
const bar = (i: number, o: number, h: number, l: number, c: number): Candle => ({ time: T0 + i * M, open: o, high: h, low: l, close: c });
const ctx = { session: 'London', regime: 'trending', bias: 'bullish', align: 'aligned' as const };
const loose = SEED_CHALLENGERS.find((v) => v.id === 'loose')!, control = SEED_CHALLENGERS.find((v) => v.id === 'control')!;

describe('how a variant picks a side', () => {
  it('the champion needs the model\'s own lean; a loose variant takes the side with the bigger edge, if it clears its minimum', () => {
    expect(pickSide(outlook(0.5, 0.3, 'buy', 'useful'), CHAMPION)).toBe('long'); expect(pickSide(outlook(0.5, 0.3, 'sell', 'useful'), CHAMPION)).toBe('short'); expect(pickSide(outlook(0.5, 0.3, 'none', 'weak'), CHAMPION)).toBeNull(); expect(pickSide(null, CHAMPION)).toBeNull();
    expect(pickSide(outlook(0.43, 0.3, 'none', 'weak'), loose)).toBe('long'); expect(pickSide(outlook(0.38, 0.45, 'none', 'weak'), loose)).toBe('short'); expect(pickSide(outlook(0.39, 0.39, 'none', 'weak'), { ...loose, minEdge: 0.02 })).toBeNull();
  });
  it('the control flips a coin and ignores the model entirely', () => { expect(pickSide(null, control, 0.2)).toBe('long'); expect(pickSide(outlook(0.9, 0.1, 'buy', 'useful'), control, 0.8)).toBe('short'); });
});
describe('a virtual trade', () => {
  it('opens at the close with the stop and target set from the ATR, for both sides', () => {
    const l = openShadow(loose, 'XAUUSD', 'long', 2400, 4, T0, ctx)!, s = openShadow({ ...loose, stopAtr: 1, rr: 2 }, 'XAUUSD', 'short', 2400, 4, T0, ctx)!;
    expect(l).toMatchObject({ entry: 2400, stop: 2394, target: 2409, rr: 1.5, base: true }); expect(s).toMatchObject({ entry: 2400, stop: 2404, target: 2392, base: false }); expect(openShadow(loose, 'XAUUSD', 'long', 2400, 0, T0, ctx)).toBeNull();
  });
  it('is closed by the first thing that happens: the target, the stop (also when both are in one candle), or time, with costs charged', () => {
    const open = () => openShadow(loose, 'XAUUSD', 'long', 2400, 4, T0, ctx)!;
    const tp = advanceShadow(open(), bar(1, 2401, 2410, 2399, 2409))!; expect(tp.outcome).toBe('tp'); expect(tp.r).toBeLessThan(1.5); expect(tp.r).toBeGreaterThan(1.3);
    const sl = advanceShadow(open(), bar(1, 2399, 2400, 2393, 2394))!; expect(sl.outcome).toBe('sl'); expect(sl.r).toBeLessThan(-1);
    expect(advanceShadow(open(), bar(1, 2400, 2410, 2393, 2400))!.outcome).toBe('sl');
    const p = open(); for (let i = 1; i < 48; i++) expect(advanceShadow(p, bar(i, 2400, 2402, 2398, 2401))).toBeNull(); const to = advanceShadow(p, bar(48, 2400, 2402, 2398, 2402.4))!; expect(to.outcome).toBe('timeout'); expect(to.bars).toBe(48); expect(to.r).toBeCloseTo(0.33, 1);
    expect(advanceShadow(open(), bar(0, 2400, 2420, 2380, 2400))).toBeNull(); const sell = openShadow(loose, 'XAUUSD', 'short', 2400, 4, T0, ctx)!; expect(advanceShadow(sell, bar(1, 2399, 2400, 2390, 2391))!.outcome).toBe('tp');
  });
  it('knows which variants follow the exits the model was trained on', () => { expect(isBase(CHAMPION)).toBe(true); expect(isBase(loose)).toBe(true); expect(isBase(control)).toBe(false); expect(isBase({ ...loose, stopAtr: 2 })).toBe(false); expect(BASE_EXITS).toEqual({ stopAtr: 1.5, rr: 1.5, maxBars: 48 }); });
});
describe('new challengers', () => {
  it('are nudged copies of a good one, inside sane bounds, repeatable from a seed', () => {
    for (let s = 1; s < 60; s++) { const m = mutate({ ...loose, stopAtr: 0.75, rr: 3 }, rng(s), `m${s}`); expect(m.stopAtr).toBeGreaterThanOrEqual(0.75); expect(m.stopAtr).toBeLessThanOrEqual(3); expect(m.rr).toBeGreaterThanOrEqual(1); expect(m.rr).toBeLessThanOrEqual(3); expect([24, 36, 48, 72, 96]).toContain(m.maxBars); expect(m.control).toBe(false); expect(m.useRules).toBe(false); }
    const a = mutate(loose, rng(7), 'x'), b = mutate(loose, rng(7), 'x'); expect(a).toEqual(b); expect([a.stopAtr !== loose.stopAtr, a.rr !== loose.rr, a.maxBars !== loose.maxBars, a.minEdge !== loose.minEdge, a.requireUseful !== loose.requireUseful].some(Boolean)).toBe(true);
  });
});
