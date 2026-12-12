import { describe, expect, it } from 'vitest';
import { analyze, TF_MS, type Candle, type CandleSet } from '@bwenge/engine';
import { buildAllTimeframes } from '@bwenge/data';
import { runBacktest } from '../src/backtest.js';
import { generateSyntheticGold } from '@bwenge/data';
import { longScenario, shortScenario } from '../../engine/test/scenario.js';

const M = TF_MS.M15;
/** The long scenario signals on candle 100 (entry 2308.6, stop 2304.34, first target 2317.3). `after` are the candles that follow. */
function longRun(after: Array<[number, number, number, number]>, extra: Parameters<typeof runBacktest>[0] extends infer O ? Partial<O> : never = {}) {
  const sc = longScenario(); const t = sc.m15[100]!.time;
  const m15: Candle[] = [...sc.m15, ...after.map(([o, h, l, c], i) => ({ time: t + (i + 1) * M, open: o, high: h, low: l, close: c }))];
  return runBacktest({ candles: { M15: m15, H1: sc.h1 }, warmup: 60, from: t, costs: { spread: 0.3, slippage: 0.1 }, ...extra });
}
const FILL = 2308.7 + 0.3 + 0.1; // next open + spread + slippage
const RISK = FILL - 2304.34;

describe('backtester: one hand-checked trade', () => {
  const sig = analyze({ candles: longScenario().candles }).signals[0]!;
  it('the scenario signal is what the arithmetic below assumes', () => { expect(sig.entryPrice).toBe(2308.6); expect(sig.stopLoss).toBe(2304.34); expect(sig.takeProfits[0]).toBe(2317.3); });
  it('a winner: fills at the next open plus costs, exits at the target, R is after costs', () => {
    const r = longRun([[2308.7, 2309, 2308.2, 2308.9], [2309, 2318, 2308.8, 2317.5]]);
    expect(r.trades).toHaveLength(1); const t = r.trades[0]!;
    expect(t.outcome).toBe('tp'); expect(t.entryPrice).toBeCloseTo(FILL, 2); expect(t.exitPrice).toBe(2317.3); expect(t.barsHeld).toBe(2);
    expect(t.r).toBeCloseTo((2317.3 - FILL) / RISK, 2); expect(t.r).toBeLessThan(sig.riskReward); // costs make it less than the quoted 2R
    expect(t.lots).toBe(0.21); expect(t.pnl).toBeCloseTo((2317.3 - FILL) * 100 * 0.21, 1); expect(r.metrics.endEquity).toBeCloseTo(10_000 + t.pnl, 1);
  });
  it('a loser: the stop suffers slippage, R is a little worse than -1', () => {
    const r = longRun([[2308.7, 2309, 2304.0, 2304.5]]); const t = r.trades[0]!;
    expect(t.outcome).toBe('sl'); expect(t.exitPrice).toBeCloseTo(2304.34 - 0.1, 2); expect(t.r).toBeLessThan(-1); expect(t.r).toBeCloseTo((2304.24 - FILL) / RISK, 2); expect(r.metrics.netPnl).toBeLessThan(0);
  });
  it('a candle touching both stop and target counts as the stop', () => {
    expect(longRun([[2308.7, 2320, 2304.0, 2310]]).trades[0]!.outcome).toBe('sl');
  });
  it('skips (and counts) a trade that opens already past the target or the stop', () => {
    const up = longRun([[2320, 2321, 2319, 2320]]); expect(up.trades).toHaveLength(0); expect(up.skipped.gappedPastLevels).toBe(1);
    expect(longRun([[2300, 2301, 2299, 2300]]).skipped.gappedPastLevels).toBe(1);
  });
  it('closes a stale trade at the market after maxBarsOpen', () => {
    const quiet: Array<[number, number, number, number]> = Array.from({ length: 6 }, () => [2309, 2310, 2308.5, 2309.5]);
    const t = longRun(quiet, { exit: { maxBarsOpen: 3 } }).trades[0]!; expect(t.outcome).toBe('timeout'); expect(t.barsHeld).toBe(3); expect(t.exitPrice).toBe(2309.5);
  });
  it('a trade still open when the data ends is reported, not counted', () => {
    const r = longRun([[2308.7, 2309, 2308.2, 2308.9]]); expect(r.openAtEnd).toBe(1); expect(r.metrics.trades).toBe(0); expect(r.metrics.warning).toMatch(/No trades/);
  });
  it('higher costs lower the result of the same trade', () => {
    const after: Array<[number, number, number, number]> = [[2308.7, 2309, 2308.2, 2308.9], [2309, 2318, 2308.8, 2317.5]];
    expect(longRun(after, { costs: { spread: 0, slippage: 0 } }).trades[0]!.r).toBeGreaterThan(longRun(after, { costs: { spread: 0.5, slippage: 0.2 } }).trades[0]!.r);
  });
  it('can close on the second target instead', () => {
    const after: Array<[number, number, number, number]> = [[2308.7, 2309, 2308.2, 2308.9], [2309, 2318, 2308.8, 2317.5], [2317.5, 2324, 2317, 2323]];
    expect(longRun(after, { exit: { target: 'tp2' } }).trades[0]!.exitPrice).toBe(sig.takeProfits[1]);
  });
  it('shorts mirror: sell at the bid minus slippage, buy back at the ask', () => {
    const sc = shortScenario(); const t0 = sc.m15[100]!.time; const s = analyze({ candles: sc.candles }).signals[0]!;
    const m15: Candle[] = [...sc.m15, { time: t0 + M, open: 2291.3, high: 2291.6, low: 2290.9, close: 2291.1 }, { time: t0 + 2 * M, open: 2291, high: 2291.4, low: s.takeProfits[0]! - 1, close: s.takeProfits[0]! - 0.5 }];
    const r = runBacktest({ candles: { M15: m15, H1: sc.h1 }, warmup: 60, from: t0 }); const t = r.trades[0]!;
    expect(t.direction).toBe('short'); expect(t.outcome).toBe('tp'); expect(t.entryPrice).toBeCloseTo(2291.3 - 0.1, 2); expect(t.r).toBeGreaterThan(1.5);
  });
});

describe('backtester: managed trades (half off at the first target, stop to entry, rest to the second)', () => {
  const managed = { exit: { target: 'managed' as const } };
  const leg1 = (2317.3 - FILL) / RISK, leg2 = (2322.5 - FILL) / RISK;
  it('takes half at the first target and the rest at the second: the two results blend', () => {
    const r = longRun([[2308.7, 2309, 2308.2, 2308.9], [2312, 2318, 2310, 2317.5], [2317.5, 2323, 2317, 2322]], managed); const t = r.trades[0]!;
    expect(t.outcome).toBe('tp'); expect(t.r).toBeCloseTo(0.5 * leg1 + 0.5 * leg2, 2); expect(t.exitPrice).toBe(2322.5); expect(t.r).toBeGreaterThan(leg1);
  });
  it('after the first target a fall back to entry costs nothing but the slippage: the trade ends a small win', () => {
    const r = longRun([[2308.7, 2309, 2308.2, 2308.9], [2312, 2318, 2310, 2317.5], [2317, 2317.2, 2309, 2310]], managed); const t = r.trades[0]!;
    expect(t.outcome).toBe('be'); expect(t.r).toBeCloseTo(0.5 * leg1 + 0.5 * (-0.1 / RISK), 2); expect(t.r).toBeGreaterThan(0.5); expect(t.r).toBeLessThan(leg1);
  });
  it('a stop before the first target is a full loss, exactly as in a plain trade', () => {
    const t = longRun([[2308.7, 2309, 2304.0, 2304.5]], managed).trades[0]!; expect(t.outcome).toBe('sl'); expect(t.r).toBeCloseTo(((2304.34 - 0.1) - FILL) / RISK, 2);
  });
  it('a candle that reaches the first target and also falls back to entry counts as stopped at entry (pessimistic)', () => {
    const t = longRun([[2308.7, 2318, 2308.5, 2310]], managed).trades[0]!; expect(t.outcome).toBe('be');
  });
  it('dollar result uses the same blend', () => {
    const t = longRun([[2308.7, 2309, 2308.2, 2308.9], [2312, 2318, 2310, 2317.5], [2317.5, 2323, 2317, 2322]], managed).trades[0]!; expect(t.pnl).toBeCloseTo((0.5 * (2317.3 - FILL) + 0.5 * (2322.5 - FILL)) * 100 * t.lots, 0);
  });
});

describe('backtester: honesty properties', () => {
  const base = generateSyntheticGold({ days: 45, seed: 3 }); const all = buildAllTimeframes(base, 'M5');
  const cut = (set: CandleSet, time: number): CandleSet => Object.fromEntries(Object.entries(set).map(([tf, c]) => [tf, c!.filter((x) => x.time + TF_MS[tf as keyof typeof TF_MS] <= time)]));
  it('is deterministic', () => {
    const a = runBacktest({ candles: all }), b = runBacktest({ candles: all }); expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
  it('has no lookahead: trades that closed before a cut-off are the same whether or not the future exists', () => {
    const t = base[Math.floor(base.length * 0.6)]!.time; const full = runBacktest({ candles: all }), part = runBacktest({ candles: cut(all, t) });
    const closed = part.trades.filter((x) => x.outcome !== 'open_at_end'); expect(closed.length).toBeGreaterThan(3);
    expect(JSON.stringify(closed)).toBe(JSON.stringify(full.trades.slice(0, closed.length)));
  });
  it('trades never overlap, always start after their signal, and respect the costs-adjusted risk', () => {
    const r = runBacktest({ candles: all }); expect(r.trades.length).toBeGreaterThan(5);
    for (let i = 0; i < r.trades.length; i++) { const t = r.trades[i]!; expect(t.entryTime).toBeGreaterThanOrEqual(t.signalTime); expect(t.exitTime).toBeGreaterThanOrEqual(t.entryTime); expect(t.riskPrice).toBeGreaterThan(0); if (i) expect(t.entryTime).toBeGreaterThanOrEqual(r.trades[i - 1]!.exitTime - M); }
  });
  it('groups results by detector tag and direction', () => {
    const r = runBacktest({ candles: all }); expect(Object.keys(r.byDirection).sort()).toEqual(['long', 'short']); expect(Object.keys(r.byDetector).length).toBeGreaterThan(3);
    expect(r.byDirection.long!.trades + r.byDirection.short!.trades).toBe(r.metrics.trades);
  });
});
