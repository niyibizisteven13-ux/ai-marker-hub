import { describe, expect, it } from 'vitest';
import { checkMarks, marksToDrawings, planToSignal, validatePlan, type AiPlan } from './aiplan.js';

const ctx = { price: 2400, atr: 4, open: true };
const long: AiPlan = { direction: 'long', entry: 2399, stop: 2394, targets: [2408, 2414], reason: 'Demand zone holds.' };
describe('AI position plan: the risk manager', () => {
  it('accepts a sound plan and computes the numbers itself', () => {
    const r = validatePlan(long, ctx); expect(r.ok).toBe(true); if (r.ok) { expect(r.plan.rr).toBe(1.8); expect(r.plan.rr2).toBe(3); expect(r.plan.risk).toBe(5); }
  });
  it('refuses when the market is closed', () => { const r = validatePlan(long, { ...ctx, open: false }); expect(r.ok).toBe(false); if (!r.ok) expect(r.error).toMatch(/closed/); });
  it('checks the order of stop, entry and targets for both directions', () => {
    expect(validatePlan({ ...long, stop: 2402 }, ctx).ok).toBe(false); expect(validatePlan({ ...long, targets: [2395] }, ctx).ok).toBe(false); expect(validatePlan({ ...long, targets: [2414, 2408] }, ctx).ok).toBe(false);
    expect(validatePlan({ direction: 'short', entry: 2401, stop: 2406, targets: [2392], reason: '' }, ctx).ok).toBe(true); expect(validatePlan({ direction: 'short', entry: 2401, stop: 2396, targets: [2392], reason: '' }, ctx).ok).toBe(false);
  });
  it('rejects an entry far from the market, a stop that is too tight or too wide, and a poor reward', () => {
    expect(validatePlan({ ...long, entry: 2420, stop: 2415, targets: [2430] }, ctx).ok).toBe(false);
    expect(validatePlan({ ...long, stop: 2398 }, ctx)).toMatchObject({ ok: false }); expect(validatePlan({ ...long, stop: 2380 }, ctx)).toMatchObject({ ok: false });
    const poor = validatePlan({ ...long, targets: [2402] }, ctx); expect(poor.ok).toBe(false); if (!poor.ok) expect(poor.error).toMatch(/1\.5R/);
  });
  it('waits when big news is close', () => { const r = validatePlan(long, { ...ctx, blocked: 'US CPI in 12 minutes. Wait until the news has passed.' }); expect(r.ok).toBe(false); if (!r.ok) expect(r.error).toMatch(/CPI/); });
  it('rejects nonsense numbers and missing targets', () => { expect(validatePlan({ ...long, entry: Number.NaN }, ctx).ok).toBe(false); expect(validatePlan({ ...long, targets: [] }, ctx).ok).toBe(false); expect(validatePlan({ ...long, entry: -1 }, ctx).ok).toBe(false); });
});
describe('AI marks', () => {
  it('keeps marks near the price, drops far or silly ones, and caps the count', () => {
    const r = checkMarks([{ kind: 'level', price: 2410, label: 'Resistance' }, { kind: 'level', price: 3000, label: 'far' }, { kind: 'zone', low: 2390, high: 2394, label: 'Demand' }, { kind: 'zone', low: 2394, high: 2390, label: 'flipped' }, { kind: 'zone', low: 2300, high: 2420, label: 'huge' }], 2400, 4);
    expect(r.marks).toHaveLength(2); expect(r.dropped).toHaveLength(3);
    expect(checkMarks(Array.from({ length: 14 }, (_, i) => ({ kind: 'level' as const, price: 2400 + i * 0.5, label: `L${i}` })), 2400, 4).marks).toHaveLength(12);
  });
  it('turns marks into drawings the chart already knows: support under the price, resistance above, bull zone under, bear zone above', () => {
    const d = marksToDrawings([{ kind: 'level', price: 2390, label: 'Floor' }, { kind: 'level', price: 2410, label: 'Cap' }, { kind: 'zone', low: 2380, high: 2385, label: 'Demand' }, { kind: 'zone', low: 2415, high: 2420, label: 'Supply' }], 2400, 1_000_000, 'M15', 900_000);
    expect(d.map((x) => (x.type === 'line' ? x.kind : (x as { side: string }).side))).toEqual(['support', 'resistance', 'bull', 'bear']); expect(d[0]!.id).toBe('ai-l0'); expect((d[0] as { label: string }).label).toBe('AI Floor');
  });
});
describe('plan as a signal', () => {
  it('is drawn like an engine signal but tagged as AI and pending', () => {
    const v = validatePlan(long, ctx); if (!v.ok) throw new Error('x'); const s = planToSignal(v.plan, 5_000_000, 'M15', 900_000); expect(s.symbol).toBe('XAUUSD'); expect(planToSignal(v.plan, 5_000_000, 'M15', 900_000, 'BTCUSD').symbol).toBe('BTCUSD');
    expect(s.tags).toContain('ai'); expect(s.status).toBe('pending'); expect(s.takeProfits).toEqual([2408, 2414]); expect(s.riskReward).toBe(1.8); expect(s.expiresAt).toBeGreaterThan(s.time); expect(s.id.startsWith('ai-')).toBe(true);
  });
});

import { validateOrder } from './aiplan.js';
describe('market order check', () => {
  const c = { price: 2400, atr: 4, open: true, minRR: 0 };
  it('accepts a buy and a sell, sets a 2R target when none is given, and rounds lots', () => {
    const b = validateOrder({ direction: 'long', stop: 2395 }, c); expect(b.ok).toBe(true); if (b.ok) { expect(b.order.target).toBe(2410); expect(b.order.rr).toBe(2); expect(b.order.entry).toBe(2400); }
    const s = validateOrder({ direction: 'short', stop: 2406, target: 2390, lots: 0.123 }, c); expect(s.ok).toBe(true); if (s.ok) { expect(s.order.lots).toBe(0.12); expect(s.order.rr).toBeCloseTo(1.67, 1); }
  });
  it('refuses a closed market, a stop on the wrong side or too close or too far, a target on the wrong side and silly lots', () => {
    expect(validateOrder({ direction: 'long', stop: 2395 }, { ...c, open: false }).ok).toBe(false); expect(validateOrder({ direction: 'long', stop: 2405 }, c)).toMatchObject({ ok: false }); expect(validateOrder({ direction: 'long', stop: 2399.5 }, c)).toMatchObject({ ok: false });
    expect(validateOrder({ direction: 'long', stop: 2370 }, c)).toMatchObject({ ok: false }); expect(validateOrder({ direction: 'long', stop: 2395, target: 2390 }, c)).toMatchObject({ ok: false }); expect(validateOrder({ direction: 'long', stop: 2395, lots: 50 }, c)).toMatchObject({ ok: false }); expect(validateOrder({ direction: 'long', stop: Number.NaN }, c).ok).toBe(false);
  });
  it('can demand a minimum reward to risk (for AI proposals)', () => { const r = validateOrder({ direction: 'long', stop: 2395, target: 2402 }, { ...c, minRR: 1.5 }); expect(r.ok).toBe(false); if (!r.ok) expect(r.error).toMatch(/1\.5R/); expect(validateOrder({ direction: 'long', stop: 2395, target: 2410 }, { ...c, minRR: 1.5 }).ok).toBe(true); });
});

describe('more kinds of AI drawing', () => {
  const NOW = Date.UTC(2026, 11, 13, 10, 7), M15 = 900_000, T0 = Math.floor(NOW / M15) * M15;
  it('keeps good trend lines, Fibonacci, markers and notes (positions as candles ago) and rounds them', () => {
    const r = checkMarks([
      { kind: 'trend', fromBars: 40.4, fromPrice: 2390.123, toBars: 3, toPrice: 2402.456, label: '  Rising   floor ' },
      { kind: 'fib', fromBars: 60, fromPrice: 2380, toBars: 5, toPrice: 2410, label: 'Fib' },
      { kind: 'vline', bars: 12, label: 'London open' }, { kind: 'note', bars: 2, price: 2405, text: 'Wait for a close above' },
    ], 2400, 4); expect(r.dropped).toEqual([]); expect(r.marks).toHaveLength(4); expect(r.marks[0]).toEqual({ kind: 'trend', fromBars: 40, fromPrice: 2390.12, toBars: 3, toPrice: 2402.46, extend: true, label: 'Rising floor' });
  });
  it('drops the silly ones with a reason: too old, too far, a flat Fibonacci, an empty note', () => {
    const r = checkMarks([
      { kind: 'trend', fromBars: 900, fromPrice: 2400, toBars: 3, toPrice: 2402, label: 'old' }, { kind: 'trend', fromBars: 10, fromPrice: 9000, toBars: 3, toPrice: 2402, label: 'far' },
      { kind: 'fib', fromBars: 20, fromPrice: 2400, toBars: 5, toPrice: 2400.2, label: 'flat' }, { kind: 'vline', bars: -3, label: 'x' }, { kind: 'note', bars: 1, price: 2400, text: '   ' },
    ], 2400, 4); expect(r.marks).toEqual([]); expect(r.dropped).toHaveLength(5);
  });
  it('turns them into drawings with real times from "candles ago", unique ids per answer, all painted as the AI\'s', () => {
    const d = marksToDrawings([{ kind: 'trend', fromBars: 40, fromPrice: 2390, toBars: 3, toPrice: 2402, extend: false, label: 'Floor' }, { kind: 'fib', fromBars: 60, fromPrice: 2380, toBars: 5, toPrice: 2410, label: 'Fib' }, { kind: 'vline', bars: 12, label: 'Open' }, { kind: 'note', bars: 2, price: 2405, text: 'Wait' }], 2400, NOW, 'M15', M15, 'k9');
    expect(d.map((x) => x.id)).toEqual(['ai-k9t0', 'ai-k9f1', 'ai-k9v2', 'ai-k9n3']); expect(d[0]).toMatchObject({ type: 'trend', t1: T0 - 40 * M15, t2: T0 - 3 * M15, extend: false }); expect(d[2]).toMatchObject({ type: 'vline', time: T0 - 12 * M15 }); expect(d[3]).toMatchObject({ type: 'note', time: T0 - 2 * M15, price: 2405 });
  });
});

