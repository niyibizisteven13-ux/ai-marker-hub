import { analyze, mergeConfig, TF_MS, sessionsAt, type Candle, type Signal, type Timeframe } from '@bwenge/engine';
import type { Account, BacktestOptions, BacktestResult, Costs, ExitRules, Trade } from './types.js';
import { computeMetrics, groupBy } from './metrics.js';

export const DEFAULT_COSTS: Costs = { spread: 0.3, slippage: 0.1, commissionPerLot: 0 };
export const DEFAULT_ACCOUNT: Account = { startEquity: 10_000, riskPercent: 1, contractSize: 100, lotStep: 0.01, minLot: 0.01, maxLot: 100 };
export const DEFAULT_EXIT: ExitRules = { target: 'tp1', maxBarsOpen: 96 };

/** Index of the last candle whose period had fully closed at `time`, or -1. Binary search: candles are sorted by open time. */
export function lastClosedIndex(c: Candle[], tf: Timeframe, time: number): number {
  const ms = TF_MS[tf]; let lo = 0, hi = c.length - 1, ans = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (c[mid]!.time + ms <= time) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
  return ans;
}

interface Outcome { exitIndex: number; exitPrice: number; kind: Trade['outcome'] }

/**
 * Replays history candle by candle. At each entry-timeframe close the engine sees ONLY what had closed by then (higher timeframes are
 * cut to the same moment), so there is no lookahead. A signal is acted on at the OPEN of the next candle. Candle prices are bid prices:
 *  - long: pays the ask (bid + spread) plus slippage on entry, exits on the bid;
 *  - short: sells at the bid minus slippage, and buys back at the ask (bid + spread);
 *  - the stop is a market order and suffers slippage; the target is a limit and does not;
 *  - a candle that touches both the stop and the target counts as the STOP (the pessimistic order);
 *  - if the next candle opens already beyond the stop or the target, the trade is skipped (counted) rather than taken at an impossible price.
 * One trade at a time. Results are in R (risk units) after costs, and in dollars with fixed-fractional position sizing.
 */
export function runBacktest(opts: BacktestOptions): BacktestResult {
  const cfg = mergeConfig(opts.engine), costs = { ...DEFAULT_COSTS, ...opts.costs }, acct = { ...DEFAULT_ACCOUNT, ...opts.account }, exit = { ...DEFAULT_EXIT, ...opts.exit };
  const entry = opts.candles[cfg.entryTimeframe]; if (!entry || entry.length < 10) throw new Error(`No ${cfg.entryTimeframe} candles to test.`);
  const warmup = opts.warmup ?? 120; const eMs = TF_MS[cfg.entryTimeframe];
  const from = opts.from ?? entry[0]!.time, to = opts.to ?? entry[entry.length - 1]!.time + eMs;
  const trades: Trade[] = []; let equity = acct.startEquity, gapped = 0, tested = 0;
  const first = Math.max(warmup, entry.findIndex((c) => c.time >= from)), tfs = Object.keys(opts.candles) as Timeframe[];

  let k = first;
  while (k < entry.length - 1) {
    if (entry[k]!.time >= to) break; tested++;
    if (opts.onProgress && k % 200 === 0) opts.onProgress(k, entry.length);
    const now = entry[k]!.time + eMs; const set: Partial<Record<Timeframe, Candle[]>> = {};
    for (const tf of tfs) { const c = opts.candles[tf]!; const i = lastClosedIndex(c, tf, now); if (i >= 0) set[tf] = c.slice(Math.max(0, i + 1 - cfg.lookback), i + 1); }
    const sigs = analyze({ candles: set, config: opts.engine, news: opts.news, spread: costs.spread }).signals;
    if (!sigs.length) { k++; continue; }
    const s = [...sigs].sort((a, b) => b.confidence - a.confidence)[0]!;
    const fillIx = k + 1, fillBar = entry[fillIx]!, long = s.direction === 'long', sign = long ? 1 : -1;
    const fill = long ? fillBar.open + costs.spread + costs.slippage : fillBar.open - costs.slippage;
    const target = exit.target === 'tp2' ? (s.takeProfits[1] ?? s.takeProfits[0]!) : s.takeProfits[0]!;
    if ((long && (fill >= target || fill <= s.stopLoss)) || (!long && (fill <= target || fill >= s.stopLoss))) { gapped++; k++; continue; }
    const riskPrice = Math.abs(fill - s.stopLoss);
    const res = simulate(entry, fillIx, long, s.stopLoss, target, costs, exit.maxBarsOpen);
    const r = ((res.exitPrice - fill) * sign) / riskPrice;
    const rawLots = (equity * (acct.riskPercent / 100)) / (riskPrice * acct.contractSize);
    let lots = Math.floor(rawLots / acct.lotStep + 1e-9) * acct.lotStep; const clamped = lots < acct.minLot || lots > acct.maxLot; lots = Math.min(acct.maxLot, Math.max(acct.minLot, Math.round(lots * 1e6) / 1e6));
    const pnl = (res.exitPrice - fill) * sign * acct.contractSize * lots - costs.commissionPerLot * lots; equity += res.kind === 'open_at_end' ? 0 : pnl;
    const sess = sessionsAt(entry[k]!.time + eMs, cfg.sessions); const sessName = sess.includes('london') && sess.includes('newyork') ? 'london_ny_overlap' : (sess[0] ?? 'off_hours');
    trades.push({ signalId: s.id, direction: s.direction, tags: [...s.tags], confidence: s.confidence, session: sessName, signalTime: s.time, entryTime: fillBar.time, exitTime: entry[res.exitIndex]!.time + (res.kind === 'timeout' ? eMs : 0), entryPrice: round(fill), exitPrice: round(res.exitPrice), stopLoss: s.stopLoss, target, outcome: res.kind, r: round(r, 3), lots, pnl: round(pnl), equityAfter: round(equity), barsHeld: res.exitIndex - fillIx + 1, riskPrice: round(riskPrice), lotsClamped: clamped });
    k = Math.max(res.exitIndex, k + 1);
  }
  const closed = trades.filter((t) => t.outcome !== 'open_at_end');
  return {
    symbol: cfg.symbol, entryTimeframe: cfg.entryTimeframe, biasTimeframe: cfg.biasTimeframe, from: entry[first]?.time ?? from, to: entry[Math.min(k, entry.length - 1)]!.time + eMs, candlesTested: tested,
    trades, metrics: computeMetrics(trades, acct.startEquity),
    byDirection: groupBy(trades, (t) => [t.direction]), bySession: groupBy(trades, (t) => [t.session]), byDetector: groupBy(trades, (t) => t.tags),
    skipped: { gappedPastLevels: gapped }, openAtEnd: trades.length - closed.length,
    assumptions: { costs, account: acct, exit, notes: [
      'Candle prices are treated as bid prices; longs pay the spread on entry, shorts pay it on exit.',
      'The stop suffers slippage; the target is a limit order and does not.',
      'If one candle touches both the stop and the target, the stop is assumed to have been hit first.',
      'The engine sees only candles that had closed at each decision (no lookahead); orders fill at the next candle open.',
      'One trade at a time. Results use fixed-fractional position sizing on the running balance.',
    ] },
  };
}

const round = (n: number, d = 2) => { const f = 10 ** d; return Math.round(n * f) / f; };

/** Walks candles from the fill candle, applying the pessimistic same-candle rule. */
function simulate(c: Candle[], fillIx: number, long: boolean, stop: number, target: number, costs: Costs, maxBars: number): Outcome {
  for (let j = fillIx; j < c.length; j++) {
    const b = c[j]!;
    const hitStop = long ? b.low <= stop : b.high + costs.spread >= stop, hitTarget = long ? b.high >= target : b.low + costs.spread <= target;
    if (hitStop) return { exitIndex: j, exitPrice: long ? stop - costs.slippage : stop + costs.slippage, kind: 'sl' };
    if (hitTarget) return { exitIndex: j, exitPrice: target, kind: 'tp' };
    if (j - fillIx + 1 >= maxBars) return { exitIndex: j, exitPrice: long ? b.close : b.close + costs.spread, kind: 'timeout' };
  }
  const last = c.length - 1; return { exitIndex: last, exitPrice: long ? c[last]!.close : c[last]!.close + costs.spread, kind: 'open_at_end' };
}

export type { Signal };
