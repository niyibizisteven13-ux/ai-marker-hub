import { buildAllTimeframes } from '@bwenge/data';
import { TF_MS, type Candle } from '@bwenge/engine';
import { computeMetrics, groupStats, runBacktest, type GroupStats, type Trade } from '@bwenge/backtest';

export const DAY_OPTIONS = [30, 90, 180, 365, 730, 1825] as const;
export interface BtParams { days: (typeof DAY_OPTIONS)[number]; strategies: 'both' | 'smc' | 'swift'; exit: 'tp1' | 'tp2' | 'managed'; /** The candles it trades on; 15 minutes when left out. */ tf?: BtTf }
export const BT_TFS = ['M5', 'M15', 'H1', 'H4'] as const; export type BtTf = (typeof BT_TFS)[number];
const BIAS = { M5: 'H1', M15: 'H1', H1: 'H4', H4: 'D1' } as const;
export interface BtCompactTrade { time: number; dir: 'buy' | 'sell'; entry: number; exit: number; outcome: string; r: number; strategy: 'swift' | 'zones' }
/** Everything the live replay needs to redraw one trade. Times are in seconds. */
export interface BtReplayTrade { in: number; out: number; dir: 1 | -1; entry: number; exit: number; stop: number; target: number; r: number; eq: number; outcome: string; swift: boolean }
export interface BtSummary {
  /** All trades of the run, for the live replay. */
  replay: BtReplayTrade[];
  params: BtParams; from: number; to: number; candles: number; ranMs: number;
  metrics: { trades: number; wins: number; winRate: number; ci: [number, number]; avgR: number; avgWinR: number; avgLossR: number; profitFactor: number | null; maxDrawdownR: number; maxDrawdownPct: number; returnPct: number; maxLosingStreak: number; reliable: boolean; warning: string | null };
  /** strategy|session|direction -> stats, for the edge table. */
  byBucket: Record<string, GroupStats>;
  byStrategy: Record<'zones' | 'swift', GroupStats>; bySession: Record<string, GroupStats>; byDirection: Record<string, GroupStats>;
  /** Equity after each trade, as % of the starting account (at most 140 points). */
  equity: number[];
  split: { cut: number; before: GroupStats; after: GroupStats; verdict: 'too_few' | 'holds' | 'fails' | 'mixed'; text: string };
  trades: BtCompactTrade[]; notes: string[];
}

export const normalizeParams = (b: unknown): BtParams | null => {
  const o = (b ?? {}) as Record<string, unknown>; const days = DAY_OPTIONS.find((d) => d === Number(o.days));
  const strategies = o.strategies === 'smc' || o.strategies === 'swift' || o.strategies === 'both' ? o.strategies : null, exit = o.exit === 'tp1' || o.exit === 'tp2' || o.exit === 'managed' ? o.exit : null;
  const tf = o.tf === undefined ? 'M15' : BT_TFS.find((t) => t === o.tf);
  return days && strategies && exit && tf ? { days, strategies, exit, ...(tf === 'M15' ? {} : { tf }) } : null;
};
const strat = (t: Trade): 'swift' | 'zones' => (t.tags.includes('swift') ? 'swift' : 'zones');
const MIN = 30;

/** Honest read of "did it still work on the newest 30% of the period?" Never a promise. */
export function verdict(total: number, before: GroupStats, after: GroupStats): BtSummary['split'] {
  const cut = 0; if (total < MIN || before.trades < 10 || after.trades < 10) return { cut, before, after, verdict: 'too_few', text: `Only ${total} trades. Test a longer period.` };
  if (before.avgR > 0 && after.avgR > 0) return { cut, before, after, verdict: 'holds', text: 'Positive on older and newest data. A good sign, not a promise.' };
  if (after.avgR <= 0 && before.avgR > 0) return { cut, before, after, verdict: 'fails', text: 'Won on older data, lost on the newest. Unproven.' };
  if (before.avgR <= 0 && after.avgR <= 0) return { cut, before, after, verdict: 'fails', text: 'Lost on both parts. Do not rely on it.' };
  return { cut, before, after, verdict: 'mixed', text: 'Lost on older data, won on the newest. Unstable.' };
}

/** Pure, deterministic. The candles it trades on in, a compact report out. Runs inside a worker thread on the server. */
export function computeBacktest(m15: Candle[], p: BtParams, now = Date.now, market: { name: string; spread: number; slippage: number; contract?: number; maxSpread?: number; always?: boolean; digits?: number } = { name: 'gold', spread: 0.3, slippage: 0.1 }): BtSummary {
  const t0 = now(), tf = p.tf ?? 'M15'; if (m15.length < (tf === 'M15' ? 700 : 300)) throw new Error(`Not enough ${market.name} history${tf === 'M15' ? ' yet. Wait for the download to finish' : ` in ${{ M5: '5-minute', H1: '1-hour', H4: '4-hour' }[tf]} candles`}.`);
  const last = m15[m15.length - 1]!.time + TF_MS[tf], from = Math.max(m15[0]!.time, last - p.days * 86_400_000);
  const candles = buildAllTimeframes(m15, tf); const smc = p.strategies !== 'swift', swift = p.strategies !== 'smc';
  const r = runBacktest({ candles, from, engine: { ...(market.digits !== undefined && market.digits !== 2 ? { digits: market.digits } : {}), entryTimeframe: tf, biasTimeframe: BIAS[tf], strategies: { smc, swift }, ...(market.maxSpread ? { risk: { maxSpreadPrice: market.maxSpread } } : {}), ...(market.always ? { allowedSessions: [] } : {}) }, ...(market.contract ? { account: { contractSize: market.contract } } : {}), exit: { target: p.exit, partialPct: 0.5, maxBarsOpen: 96 }, costs: { spread: market.spread, slippage: market.slippage } });
  const m = r.metrics, trades = r.trades; const cut = trades.length ? Math.round(from + (last - from) * 0.7) : from;
  const before = groupStats(trades.filter((t) => t.signalTime < cut)), after = groupStats(trades.filter((t) => t.signalTime >= cut));
  const start = m.startEquity || 10_000; const pct = [0, ...trades.map((t) => Math.round((t.equityAfter / start - 1) * 10_000) / 100)];
  const step = Math.max(1, Math.ceil(pct.length / 140)); const equity = pct.filter((_, i) => i % step === 0 || i === pct.length - 1);
  return {
    params: p, from, to: last, candles: r.candlesTested, ranMs: now() - t0,
    metrics: { trades: m.trades, wins: m.wins, winRate: m.winRate, ci: m.winRateCI, avgR: m.avgR, avgWinR: m.avgWinR, avgLossR: m.avgLossR, profitFactor: m.profitFactor, maxDrawdownR: m.maxDrawdownR, maxDrawdownPct: m.maxDrawdownPct, returnPct: m.returnPct, maxLosingStreak: m.maxConsecutiveLosses, reliable: m.reliable, warning: m.warning },
    byBucket: Object.fromEntries([...new Set(trades.map((t) => `${strat(t)}|${t.session}|${t.direction === 'long' ? 'buy' : 'sell'}`))].map((k) => [k, groupStats(trades.filter((t) => `${strat(t)}|${t.session}|${t.direction === 'long' ? 'buy' : 'sell'}` === k))])),
    byStrategy: { zones: groupStats(trades.filter((t) => strat(t) === 'zones')), swift: groupStats(trades.filter((t) => strat(t) === 'swift')) },
    bySession: r.bySession, byDirection: r.byDirection, equity,
    split: { ...verdict(m.trades, before, after), cut },
    replay: trades.slice(-1500).map((t) => ({ in: Math.round(t.entryTime / 1000), out: Math.round(t.exitTime / 1000), dir: t.direction === 'long' ? 1 : -1, entry: t.entryPrice, exit: t.exitPrice, stop: t.stopLoss, target: t.target, r: Math.round(t.r * 100) / 100, eq: Math.round(t.equityAfter), outcome: t.outcome, swift: strat(t) === 'swift' })),
    trades: trades.slice(-60).reverse().map((t) => ({ time: t.entryTime, dir: t.direction === 'long' ? 'buy' : 'sell', entry: t.entryPrice, exit: t.exitPrice, outcome: t.outcome, r: Math.round(t.r * 100) / 100, strategy: strat(t) })),
    notes: [market.name === 'gold' || market.name === 'bitcoin' ? `Spread $${r.assumptions.costs.spread.toFixed(2)} and slippage $${r.assumptions.costs.slippage.toFixed(2)} per ${market.name === 'gold' ? 'ounce' : 'coin'} are included.` : `Spread ${+market.spread.toFixed(6)} and slippage ${+market.slippage.toFixed(6)} are included.`, 'Each signal is filled at the next candle open, one trade at a time, using only candles that had closed.', ...r.assumptions.notes.slice(0, 2)],
  };
}
