import { analyze, lastClosedIndex, mergeConfig, TF_MS, sessionsAt, type Candle, type Signal, type Timeframe } from '@bwenge/engine';
import type { Account, BacktestOptions, BacktestResult, Costs, ExitRules, Trade } from './types.js';
import { computeMetrics, groupBy } from './metrics.js';

export { lastClosedIndex };
export const DEFAULT_COSTS: Costs = { spread: 0.3, slippage: 0.1, commissionPerLot: 0 };
export const DEFAULT_ACCOUNT: Account = { startEquity: 10_000, riskPercent: 1, contractSize: 100, lotStep: 0.01, minLot: 0.01, maxLot: 100 };
export const DEFAULT_EXIT: ExitRules = { target: 'tp1', partialPct: 0.5, maxBarsOpen: 96 };

/** A result is one or more LEGS: a fraction of the position closed at a price. A plain trade has one leg; a managed trade has two. */
interface Leg { frac: number; price: number }
interface Outcome { exitIndex: number; legs: Leg[]; kind: Trade['outcome'] }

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
    const tp1 = s.takeProfits[0]!, tp2 = s.takeProfits[1] ?? tp1; const target = exit.target === 'tp2' ? tp2 : tp1;
    if ((long && (fill >= target || fill <= s.stopLoss)) || (!long && (fill <= target || fill >= s.stopLoss))) { gapped++; k++; continue; }
    const riskPrice = Math.abs(fill - s.stopLoss);
    const res = exit.target === 'managed' && tp2 !== tp1 ? simulateManaged(entry, fillIx, long, fill, s.stopLoss, tp1, tp2, exit.partialPct, costs, exit.maxBarsOpen) : simulate(entry, fillIx, long, s.stopLoss, target, costs, exit.maxBarsOpen);
    const gain = res.legs.reduce((a, l) => a + l.frac * (l.price - fill) * sign, 0); const lastPrice = res.legs[res.legs.length - 1]!.price;
    const r = gain / riskPrice;
    const rawLots = (equity * (acct.riskPercent / 100)) / (riskPrice * acct.contractSize);
    let lots = Math.floor(rawLots / acct.lotStep + 1e-9) * acct.lotStep; const clamped = lots < acct.minLot || lots > acct.maxLot; lots = Math.min(acct.maxLot, Math.max(acct.minLot, Math.round(lots * 1e6) / 1e6));
    const pnl = gain * acct.contractSize * lots - costs.commissionPerLot * lots; equity += res.kind === 'open_at_end' ? 0 : pnl;
    const sess = sessionsAt(entry[k]!.time + eMs, cfg.sessions); const sessName = sess.includes('london') && sess.includes('newyork') ? 'london_ny_overlap' : (sess[0] ?? 'off_hours');
    trades.push({ signalId: s.id, direction: s.direction, tags: [...s.tags], confidence: s.confidence, session: sessName, signalTime: s.time, entryTime: fillBar.time, exitTime: entry[res.exitIndex]!.time + (res.kind === 'timeout' ? eMs : 0), entryPrice: round(fill), exitPrice: round(lastPrice), stopLoss: s.stopLoss, target: exit.target === 'managed' ? tp2 : target, outcome: res.kind, r: round(r, 3), lots, pnl: round(pnl), equityAfter: round(equity), barsHeld: res.exitIndex - fillIx + 1, riskPrice: round(riskPrice), lotsClamped: clamped });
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
/**
 * Managed trade. Until the first target the rules are the plain ones (stop first if a candle touches both). When the first target is hit,
 * `partialPct` of the position is closed there and the stop for the rest moves to the entry price. The rest runs to the second target, or is
 * stopped at entry (with slippage). A candle that reaches the first target and also falls back to entry counts as stopped at entry (pessimistic).
 */
function simulateManaged(c: Candle[], fillIx: number, long: boolean, fill: number, stop: number, tp1: number, tp2: number, partialPct: number, costs: Costs, maxBars: number): Outcome {
  const sign = long ? 1 : -1; let partial = false;
  for (let j = fillIx; j < c.length; j++) {
    const b = c[j]!; const lo = long ? b.low : b.high + costs.spread, hi = long ? b.high : b.low + costs.spread;
    const hitStop = long ? lo <= stop : lo >= stop, hit1 = long ? hi >= tp1 : hi <= tp1, hit2 = long ? hi >= tp2 : hi <= tp2;
    if (!partial) {
      if (hitStop) return { exitIndex: j, legs: [{ frac: 1, price: long ? stop - costs.slippage : stop + costs.slippage }], kind: 'sl' };
      if (hit1) partial = true; else { if (j - fillIx + 1 >= maxBars) return { exitIndex: j, legs: [{ frac: 1, price: long ? b.close : b.close + costs.spread }], kind: 'timeout' }; continue; }
    }
    const first: Leg = { frac: partialPct, price: tp1 }, rest = 1 - partialPct;
    const hitBe = long ? lo <= fill : lo >= fill;
    if (hitBe) return { exitIndex: j, legs: [first, { frac: rest, price: fill - sign * costs.slippage }], kind: 'be' };
    if (hit2) return { exitIndex: j, legs: [first, { frac: rest, price: tp2 }], kind: 'tp' };
    if (j - fillIx + 1 >= maxBars) return { exitIndex: j, legs: [first, { frac: rest, price: long ? b.close : b.close + costs.spread }], kind: 'timeout' };
    // The first target was taken on an earlier candle: from the next candle on only the runner is left.
    for (let k = j + 1; k < c.length; k++) {
      const x = c[k]!; const l2 = long ? x.low : x.high + costs.spread, h2 = long ? x.high : x.low + costs.spread;
      if (long ? l2 <= fill : l2 >= fill) return { exitIndex: k, legs: [first, { frac: rest, price: fill - sign * costs.slippage }], kind: 'be' };
      if (long ? h2 >= tp2 : h2 <= tp2) return { exitIndex: k, legs: [first, { frac: rest, price: tp2 }], kind: 'tp' };
      if (k - fillIx + 1 >= maxBars) return { exitIndex: k, legs: [first, { frac: rest, price: long ? x.close : x.close + costs.spread }], kind: 'timeout' };
    }
    const last = c.length - 1; return { exitIndex: last, legs: [first, { frac: rest, price: long ? c[last]!.close : c[last]!.close + costs.spread }], kind: 'open_at_end' };
  }
  const last = c.length - 1; return { exitIndex: last, legs: [{ frac: 1, price: long ? c[last]!.close : c[last]!.close + costs.spread }], kind: 'open_at_end' };
}

function simulate(c: Candle[], fillIx: number, long: boolean, stop: number, target: number, costs: Costs, maxBars: number): Outcome {
  for (let j = fillIx; j < c.length; j++) {
    const b = c[j]!;
    const hitStop = long ? b.low <= stop : b.high + costs.spread >= stop, hitTarget = long ? b.high >= target : b.low + costs.spread <= target;
    if (hitStop) return { exitIndex: j, legs: [{ frac: 1, price: long ? stop - costs.slippage : stop + costs.slippage }], kind: 'sl' };
    if (hitTarget) return { exitIndex: j, legs: [{ frac: 1, price: target }], kind: 'tp' };
    if (j - fillIx + 1 >= maxBars) return { exitIndex: j, legs: [{ frac: 1, price: long ? b.close : b.close + costs.spread }], kind: 'timeout' };
  }
  const last = c.length - 1; return { exitIndex: last, legs: [{ frac: 1, price: long ? c[last]!.close : c[last]!.close + costs.spread }], kind: 'open_at_end' };
}

export type { Signal };
