import { describe, expect, it } from 'vitest';
import { computeMetrics, groupBy, groupStats, wilson, MIN_RELIABLE_TRADES } from '../src/metrics.js';
import { formatReport } from '../src/report.js';
import type { BacktestResult, Trade } from '../src/types.js';

const trade = (r: number, over: Partial<Trade> = {}): Trade => ({ signalId: 's', direction: 'long', tags: ['demand'], confidence: 70, session: 'london', signalTime: 0, entryTime: 0, exitTime: 1, entryPrice: 100, exitPrice: 101, stopLoss: 99, target: 102, outcome: r > 0 ? 'tp' : 'sl', r, lots: 0.1, pnl: r * 100, equityAfter: 0, barsHeld: 4, riskPrice: 1, lotsClamped: false, ...over });
const series = (rs: number[], start = 10_000) => { let e = start; return rs.map((r) => { e += r * 100; return trade(r, { equityAfter: e }); }); };

describe('metrics', () => {
  it('computes win rate, average R, profit factor, totals and streaks', () => {
    const m = computeMetrics(series([2, -1, -1, 2, -1, 2, 2, -1]), 10_000);
    expect(m).toMatchObject({ trades: 8, wins: 4, losses: 4, winRate: 0.5, totalR: 4, avgR: 0.5, maxConsecutiveLosses: 2, bestR: 2, worstR: -1, avgWinR: 2, avgLossR: -1 });
    expect(m.profitFactor).toBeCloseTo(2); expect(m.netPnl).toBeCloseTo(400); expect(m.returnPct).toBeCloseTo(4);
  });
  it('max drawdown is the biggest peak-to-trough fall of the running R and of the account', () => {
    const m = computeMetrics(series([2, 2, -1, -1, -1, 1, -1]), 10_000); // cum: 2,4,3,2,1,2,1 -> peak 4, trough 1 => 3R
    expect(m.maxDrawdownR).toBe(3); expect(m.maxDrawdownPct).toBeCloseTo(((10_400 - 10_100) / 10_400) * 100, 3);
  });
  it('profit factor is null with no losing trades; empty input is safe', () => {
    expect(computeMetrics(series([1, 2]), 10_000).profitFactor).toBeNull(); const e = computeMetrics([], 10_000); expect(e.trades).toBe(0); expect(e.winRate).toBe(0); expect(e.warning).toMatch(/No trades/);
  });
  it('flags fewer than 30 trades as unreliable and 30 as enough', () => {
    expect(MIN_RELIABLE_TRADES).toBe(30);
    const few = computeMetrics(series(Array(29).fill(1)), 10_000); expect(few.reliable).toBe(false); expect(few.warning).toMatch(/unreliable/);
    const enough = computeMetrics(series(Array(30).fill(1)), 10_000); expect(enough.reliable).toBe(true); expect(enough.warning).toBeNull();
  });
  it('trades still open at the end are not counted', () => {
    const m = computeMetrics([...series([1, -1]), trade(5, { outcome: 'open_at_end' })], 10_000); expect(m.trades).toBe(2);
  });
  it('wilson interval is wide for few trades and narrow for many', () => {
    const [a, b] = wilson(6, 10), [c, d] = wilson(600, 1000); expect(b - a).toBeGreaterThan(d - c); expect(a).toBeLessThan(0.6); expect(b).toBeGreaterThan(0.6); expect(wilson(0, 0)).toEqual([0, 0]);
  });
  it('groupBy counts a trade under every tag it carries', () => {
    const g = groupBy([trade(1, { tags: ['demand', 'pin_bar'] }), trade(-1, { tags: ['demand'] })], (t) => t.tags);
    expect(g.demand).toMatchObject({ trades: 2, wins: 1 }); expect(g.pin_bar).toMatchObject({ trades: 1, wins: 1 }); expect(groupStats([]).winRate).toBe(0);
  });
  it('the report leads with the warning when the sample is small', () => {
    const trades = series([1, -1, 1]); const m = computeMetrics(trades, 10_000);
    const r = { symbol: 'XAUUSD', entryTimeframe: 'M15', biasTimeframe: 'H1', from: 0, to: 86_400_000, candlesTested: 10, trades, metrics: m, byDirection: groupBy(trades, (t) => [t.direction]), bySession: {}, byDetector: {}, skipped: { gappedPastLevels: 0 }, openAtEnd: 0, assumptions: { costs: { spread: 0.3, slippage: 0.1, commissionPerLot: 0 }, account: { startEquity: 10_000, riskPercent: 1, contractSize: 100, lotStep: 0.01, minLot: 0.01, maxLot: 100 }, exit: { target: 'tp1', maxBarsOpen: 96 }, notes: ['n'] } } as BacktestResult;
    const text = formatReport(r); expect(text.split('\n')[2]).toMatch(/unreliable/); expect(text).toMatch(/not financial advice/);
  });
});
