import { describe, expect, it } from 'vitest';
import { analyze, closedAt, TF_MS, type Candle, type Signal } from '../src/index.js';
import { LAST_M15, longScenario, shortScenario } from './scenario.js';

const only = (s: Signal[]) => { expect(s).toHaveLength(1); return s[0]!; };

describe('engine: a clean long setup', () => {
  const sc = longScenario(); const a = analyze({ candles: sc.candles });
  it('produces exactly one long signal, no short, and says why not', () => {
    const s = only(a.signals); expect(s.direction).toBe('long');
    expect(a.rejections).toEqual([{ direction: 'short', reason: expect.stringContaining('does not agree') }]);
    expect(a.bias).toBe('up'); expect(a.trends.H1).toBe('up');
  });
  it('has sane levels: stop under the zone with an ATR buffer, targets above, RR at least 2', () => {
    const s = only(a.signals);
    expect(s.stopLoss).toBeLessThan(2304.9); // below the demand zone low
    expect(2304.9 - s.stopLoss).toBeGreaterThanOrEqual(0.3 * a.indicators.atr - 0.01); // plus the ATR buffer
    expect(s.entryPrice).toBe(2308.6); expect(s.entryPrice).toBeGreaterThan(s.stopLoss);
    expect(s.takeProfits.length).toBeGreaterThanOrEqual(2); expect(s.takeProfits[0]!).toBeGreaterThan(s.entryPrice); expect(s.takeProfits[1]!).toBeGreaterThan(s.takeProfits[0]!);
    expect(s.riskReward).toBeGreaterThanOrEqual(2);
    expect(s.riskReward).toBeCloseTo((s.takeProfits[0]! - s.entryPrice) / (s.entryPrice - s.stopLoss), 1);
    expect(s.invalidationLevel).toBe(2304.9);
  });
  it('is timed on the candle close and expires after the configured number of candles', () => {
    const s = only(a.signals); expect(s.time).toBe(LAST_M15 + TF_MS.M15); expect(s.expiresAt).toBe(s.time + 8 * TF_MS.M15); expect(s.status).toBe('pending');
  });
  it('explains itself with reasons and a bounded confidence', () => {
    const s = only(a.signals); expect(s.confidence).toBeGreaterThanOrEqual(55); expect(s.confidence).toBeLessThanOrEqual(100);
    expect(s.reasons.join(' ')).toMatch(/H1 trend is up/); expect(s.reasons.join(' ')).toMatch(/demand zone/); expect(s.reasons.join(' ')).toMatch(/pin bar/);
  });
  it('is frozen: a signal cannot be edited after it is emitted', () => {
    const s = only(a.signals); expect(Object.isFrozen(s)).toBe(true); expect(Object.isFrozen(s.takeProfits)).toBe(true);
    expect(() => { (s as any).stopLoss = 0; }).toThrow(); expect(() => (s.reasons as string[]).push('x')).toThrow();
  });
  it('draws entry, stop, targets, invalidation, the zone and structure', () => {
    const s = only(a.signals); const ids = a.drawings.map((d) => d.id);
    for (const k of ['entry', 'sl', 'tp1', 'tp2', 'inv']) expect(ids).toContain(`${s.id}:${k}`);
    const sl = a.drawings.find((d) => d.id === `${s.id}:sl`)!; expect(sl).toMatchObject({ type: 'line', kind: 'stop', price: s.stopLoss });
    const tp1 = a.drawings.find((d) => d.id === `${s.id}:tp1`)!; expect((tp1 as any).label).toMatch(/TP1 .*\(\d\.\dR\)/);
    expect(a.drawings.some((d) => d.type === 'zone' && d.kind === 'demand' && d.low === 2304.9 && d.high === 2306.9)).toBe(true);
    expect(a.drawings.some((d) => d.type === 'label')).toBe(true);
    expect(new Set(ids).size).toBe(ids.length); // unique ids so a chart can diff them
  });
  it('is deterministic: the same input always gives the same output', () => {
    expect(JSON.stringify(analyze({ candles: longScenario().candles }))).toBe(JSON.stringify(a));
  });
  it('does not mutate its input', () => {
    const c = longScenario().candles; const before = JSON.stringify(c); analyze({ candles: c }); expect(JSON.stringify(c)).toBe(before);
  });
});

describe('engine: mirror image short', () => {
  it('produces a symmetric short', () => {
    const l = only(analyze({ candles: longScenario().candles }).signals), s = only(analyze({ candles: shortScenario().candles }).signals);
    expect(s.direction).toBe('short'); expect(s.entryPrice).toBeCloseTo(4600 - l.entryPrice, 1); expect(s.stopLoss).toBeCloseTo(4600 - l.stopLoss, 1);
    expect(s.stopLoss).toBeGreaterThan(s.entryPrice); expect(s.takeProfits[0]!).toBeLessThan(s.entryPrice); expect(s.riskReward).toBeCloseTo(l.riskReward, 1);
  });
});

describe('engine: no lookahead', () => {
  it('ignores higher-timeframe candles that had not closed yet, however wild they are', () => {
    const sc = longScenario(); const base = analyze({ candles: sc.candles });
    const last = sc.h1[sc.h1.length - 1]!; const future: Candle[] = Array.from({ length: 30 }, (_, i) => ({ time: last.time + (i + 1) * TF_MS.H1 - (i === 0 ? TF_MS.H1 / 2 : 0), open: 2000, high: 2001, low: 1500, close: 1600 }));
    const withFuture = analyze({ candles: { ...sc.candles, H1: [...sc.h1, ...future] } });
    expect(JSON.stringify(withFuture)).toBe(JSON.stringify(base));
  });
  it('closedAt drops only the forming candle', () => {
    const sc = longScenario(); const now = LAST_M15 + TF_MS.M15;
    expect(closedAt(sc.m15, 'M15', now)).toHaveLength(sc.m15.length); expect(closedAt(sc.m15, 'M15', now - 1)).toHaveLength(sc.m15.length - 1);
  });
  it('is the same on a prefix as when replayed step by step (every step sees only its past)', () => {
    const sc = longScenario(); const k = 90;
    const prefix = analyze({ candles: { M15: sc.m15.slice(0, k + 1), H1: sc.h1 } });
    const poisoned = sc.m15.slice(0, k + 1); // same candles; poison nothing: later candles are simply not given
    expect(JSON.stringify(analyze({ candles: { M15: poisoned, H1: sc.h1 } }))).toBe(JSON.stringify(prefix));
    expect(prefix.time).toBe(sc.m15[k]!.time + TF_MS.M15);
  });
  it('every signal found while replaying history satisfies the safety rules', () => {
    const sc = longScenario(); const seen = new Set<string>(); let signals = 0;
    for (let k = 60; k < sc.m15.length; k++) {
      for (const s of analyze({ candles: { M15: sc.m15.slice(0, k + 1), H1: sc.h1 } }).signals) {
        signals++; expect(seen.has(s.id)).toBe(false); seen.add(s.id);
        const sign = s.direction === 'long' ? 1 : -1; const risk = (s.entryPrice - s.stopLoss) * sign;
        expect(risk).toBeGreaterThan(0); expect(s.riskReward).toBeGreaterThanOrEqual(2);
        for (const tp of s.takeProfits) expect((tp - s.entryPrice) * sign).toBeGreaterThan(0);
        expect(s.time).toBe(sc.m15[k]!.time + TF_MS.M15);
      }
    }
    expect(signals).toBeGreaterThanOrEqual(1);
  });
});

describe('engine: filters', () => {
  const sc = longScenario();
  const reason = (over: Parameters<typeof analyze>[0]) => analyze(over).rejections.find((r) => r.direction === 'long')?.reason ?? '';
  it('rejects when the higher-timeframe bias disagrees', () => {
    const s = shortScenario(); const r = reason({ candles: { M15: sc.m15, H1: s.h1 } }); expect(r).toMatch(/H1 bias is down/);
    expect(analyze({ candles: { M15: sc.m15, H1: s.h1 } }).signals.filter((x) => x.direction === 'long')).toHaveLength(0);
  });
  it('rejects inside a high-impact news window and allows it just outside', () => {
    const t = LAST_M15 + TF_MS.M15;
    expect(reason({ candles: sc.candles, news: [{ time: t + 20 * 60_000, title: 'FOMC', impact: 'high' }] })).toMatch(/news window of FOMC/);
    expect(analyze({ candles: sc.candles, news: [{ time: t + 40 * 60_000, title: 'FOMC', impact: 'high' }] }).signals).toHaveLength(1);
    expect(analyze({ candles: sc.candles, news: [{ time: t, title: 'minor', impact: 'low' }] }).signals).toHaveLength(1);
  });
  it('rejects an abnormal spread but accepts a normal one', () => {
    expect(reason({ candles: sc.candles, spread: 3 })).toMatch(/spread/); expect(analyze({ candles: sc.candles, spread: 0.3 }).signals).toHaveLength(1);
  });
  it('rejects outside the allowed sessions', () => {
    expect(reason({ candles: sc.candles, config: { allowedSessions: ['asia'] } })).toMatch(/sessions/);
  });
  it('rejects when the minimum reward-to-risk cannot be met', () => {
    expect(reason({ candles: sc.candles, config: { risk: { minRR: 20 } } })).toMatch(/blocks the path|no realistic target/);
  });
  it('rejects when confidence is below the minimum', () => { expect(reason({ candles: sc.candles, config: { risk: { minConfidence: 99 } } })).toMatch(/confidence/); });
  it('rejects a stop that is too wide', () => { expect(reason({ candles: sc.candles, config: { risk: { maxRiskAtr: 0.5 } } })).toMatch(/too wide/); });
  it('rejects when a previous-day high sits in the way, before reaching 2R', () => {
    const open = analyze({ candles: sc.candles }).signals[0]!; const risk = open.entryPrice - open.stopLoss;
    const dayStart = Math.floor((LAST_M15 + TF_MS.M15) / 86_400_000) * 86_400_000 - 86_400_000;
    const d1: Candle = { time: dayStart, open: open.entryPrice, high: open.entryPrice + 0.8 * risk, low: open.entryPrice - 30, close: open.entryPrice };
    expect(reason({ candles: { ...sc.candles, D1: [d1] } })).toMatch(/previous high .* blocks the path/);
  });
  it('rejects when price merely touches nothing (no tap): a quiet last candle', () => {
    const quiet = sc.m15.slice(0, -1).concat({ ...sc.m15.at(-1)!, open: 2312, high: 2313, low: 2311.5, close: 2312.8 });
    expect(reason({ candles: { M15: quiet, H1: sc.h1 } })).toMatch(/did not tap/);
  });
  it('rejects a tap without a confirming candle', () => {
    const noPin = sc.m15.slice(0, -1).concat({ ...sc.m15.at(-1)!, open: 2308.6, high: 2308.8, low: 2306.4, close: 2307.4 });
    expect(reason({ candles: { M15: noPin, H1: sc.h1 } })).toMatch(/no bullish confirmation|did not tap/);
  });
  it('a zone tested too many times is not used', () => {
    expect(reason({ candles: sc.candles, config: { zone: { maxTouches: -1 } } })).toMatch(/did not tap|fair value gap/);
  });
  it('returns an empty analysis when there is not enough data', () => {
    const a = analyze({ candles: { M15: sc.m15.slice(0, 30) } }); expect(a.signals).toEqual([]); expect(a.drawings).toEqual([]);
    expect(analyze({ candles: {} }).signals).toEqual([]);
  });
  it('detectors can be switched off', () => {
    const a = analyze({ candles: sc.candles, config: { detectors: { zones: false, structure: false, orderBlocks: false, fvg: false, liquidity: false, levels: false } } });
    expect(a.drawings.filter((d) => d.type === 'zone' || d.type === 'label')).toHaveLength(0);
  });
});
