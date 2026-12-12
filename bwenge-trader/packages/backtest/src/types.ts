import type { CandleSet, DeepPartial, EngineConfig, NewsEvent, Timeframe } from '@bwenge/engine';

/** Trading costs in PRICE units (dollars per ounce for XAUUSD). Candle prices are treated as BID prices. */
export interface Costs { spread: number; slippage: number; commissionPerLot: number }
export interface Account { startEquity: number; riskPercent: number; /** Ounces per lot. */ contractSize: number; lotStep: number; minLot: number; maxLot: number }
/** `tp1` / `tp2`: the whole position closes at that target. `managed`: close `partialPct` at the first target, move the stop to entry, run the rest to the second target. */
export interface ExitRules { target: 'tp1' | 'tp2' | 'managed'; partialPct: number; /** A trade still open after this many entry-timeframe candles is closed at the market. */ maxBarsOpen: number }

export interface BacktestOptions {
  candles: CandleSet;
  engine?: DeepPartial<EngineConfig>;
  news?: NewsEvent[];
  costs?: Partial<Costs>;
  account?: Partial<Account>;
  exit?: Partial<ExitRules>;
  /** First and last candle (open time, ms UTC) to trade. History before `from` is still used as context. */
  from?: number; to?: number;
  /** Candles of context required before the first analysis. */
  warmup?: number;
  onProgress?: (done: number, total: number) => void;
}

/** `be`: the first target was taken, then the rest was stopped at entry. */
export type Outcome = 'tp' | 'sl' | 'be' | 'timeout' | 'open_at_end';
export interface Trade {
  signalId: string; direction: 'long' | 'short'; tags: string[]; confidence: number; session: string;
  signalTime: number; entryTime: number; exitTime: number; entryPrice: number; exitPrice: number; stopLoss: number; target: number;
  outcome: Outcome; /** Result in risk units, after spread and slippage. */ r: number; lots: number; pnl: number; equityAfter: number; barsHeld: number; riskPrice: number; lotsClamped: boolean;
}

export interface GroupStats { trades: number; wins: number; winRate: number; avgR: number; totalR: number; reliable: boolean }
export interface Metrics extends GroupStats {
  losses: number; winRateCI: [number, number]; expectancyR: number; avgWinR: number; avgLossR: number; profitFactor: number | null;
  bestR: number; worstR: number; maxDrawdownR: number; maxDrawdownPct: number; maxConsecutiveLosses: number; avgBarsHeld: number;
  netPnl: number; returnPct: number; startEquity: number; endEquity: number;
  /** Plain-language caution when the sample is too small to trust. */
  warning: string | null;
}
export interface BacktestResult {
  symbol: string; entryTimeframe: Timeframe; biasTimeframe: Timeframe; from: number; to: number; candlesTested: number;
  trades: Trade[]; metrics: Metrics; byDirection: Record<string, GroupStats>; bySession: Record<string, GroupStats>; byDetector: Record<string, GroupStats>;
  skipped: { gappedPastLevels: number }; openAtEnd: number;
  assumptions: { costs: Costs; account: Account; exit: ExitRules; notes: string[] };
}
