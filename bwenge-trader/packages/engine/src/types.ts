export type Timeframe = 'M1' | 'M2' | 'M3' | 'M5' | 'M10' | 'M15' | 'M30' | 'M45' | 'H1' | 'H2' | 'H3' | 'H4' | 'H6' | 'H12' | 'D1' | 'W1';
export const TF_MS: Record<Timeframe, number> = { M1: 60_000, M2: 120_000, M3: 180_000, M5: 300_000, M10: 600_000, M15: 900_000, M30: 1_800_000, M45: 2_700_000, H1: 3_600_000, H2: 7_200_000, H3: 10_800_000, H4: 14_400_000, H6: 21_600_000, H12: 43_200_000, D1: 86_400_000, W1: 604_800_000 };
/** When the candle holding this moment opened (UTC; weeks open on Monday). */
export const bucketOf = (t: number, ms: number) => { const o = ms === 604_800_000 ? 345_600_000 : 0; return Math.floor((t - o) / ms) * ms + o; };
/** Timeframes no data vendor serves: built here by combining the candles of a smaller one (3 minutes from 1, 10 from 5, 30 from 15). */
export const DERIVED_FROM: Partial<Record<Timeframe, Timeframe>> = { M2: 'M1', M3: 'M1', M10: 'M5', M30: 'M15', M45: 'M15', H2: 'H1', H3: 'H1', H6: 'H1', H12: 'H4', W1: 'D1' };

/** One candle. `time` is the OPEN time in milliseconds since the Unix epoch (UTC). */
export interface Candle { time: number; open: number; high: number; low: number; close: number; volume?: number }
export type CandleSet = Partial<Record<Timeframe, Candle[]>>;

export type Direction = 'long' | 'short';
export type Trend = 'up' | 'down' | 'range';
export type SignalStatus = 'pending' | 'triggered' | 'hit_tp' | 'hit_sl' | 'expired';

/**
 * A trading signal. Everything except `status` is fixed at the moment it is created and never changes (no repainting);
 * the object is frozen. Only `advanceSignal` may produce a copy with a new status.
 */
export interface Signal {
  readonly id: string;
  readonly symbol: string;
  readonly timeframe: Timeframe;
  /** Close time of the candle that confirmed the setup (when the signal was created). */
  readonly time: number;
  readonly direction: Direction;
  readonly entryPrice: number;
  readonly stopLoss: number;
  readonly takeProfits: readonly number[];
  /** Reward to risk of the first take profit. */
  readonly riskReward: number;
  /** 0 to 100. A transparent points score, not a probability of winning. */
  readonly confidence: number;
  readonly reasons: readonly string[];
  /** Machine-readable ingredients of the setup (for example `demand`, `pin_bar`, `sweep`), used to measure which detectors earn their keep. */
  readonly tags: readonly string[];
  /** A close beyond this price cancels the idea (before the stop is hit). */
  readonly invalidationLevel: number;
  readonly expiresAt: number;
  readonly status: SignalStatus;
  /** Decimals in this market's prices (2 when left out). */
  readonly digits?: number;
}

export type ZoneKind = 'demand' | 'supply' | 'orderBlock' | 'fvg';
export type Drawing =
  | { type: 'zone'; id: string; kind: ZoneKind; side: 'bull' | 'bear'; timeframe: Timeframe; from: number; to: number | null; high: number; low: number; label: string; strength?: number; fresh?: boolean }
  | { type: 'line'; id: string; kind: 'support' | 'resistance' | 'liquidity' | 'prevDay' | 'prevWeek' | 'session' | 'entry' | 'stop' | 'target' | 'invalidation' | 'bos' | 'choch'; timeframe: Timeframe; price: number; from: number; to: number | null; label: string; swept?: boolean }
  | { type: 'label'; id: string; kind: 'structure'; timeframe: Timeframe; time: number; price: number; text: string }
  /** A sloped line between two points on the chart (times in ms). `extend` runs it on to the right edge. */
  | { type: 'trend'; id: string; timeframe: Timeframe; t1: number; p1: number; t2: number; p2: number; extend: boolean; label: string }
  /** A Fibonacci retracement of the move from (t1, p1) to (t2, p2). */
  | { type: 'fib'; id: string; timeframe: Timeframe; t1: number; p1: number; t2: number; p2: number; label: string }
  /** A vertical marker at one moment. */
  | { type: 'vline'; id: string; timeframe: Timeframe; time: number; label: string }
  /** A short text note at a price and moment. */
  | { type: 'note'; id: string; timeframe: Timeframe; time: number; price: number; text: string };

export interface SwiftCfg { bodyLen: number; bandMult: number; tolMult: number; pivotLen: number; atrLen: number; slAtrMult: number; tp1RR: number; tp2RR: number; stopMode: 'band_atr' | 'atr' }
export interface EngineConfig {
  /** Which signal sources run: the zone-based (smart money) rules and/or the Swift trend strategy. */
  strategies: { smc: boolean; swift: boolean }; swiftConfig: SwiftCfg;
  symbol: string;
  /** Decimals in this market's prices (2 when left out). */
  digits?: number;
  /** Timeframe signals are generated on. */
  entryTimeframe: Timeframe;
  /** Higher timeframe whose trend must agree with the signal. */
  biasTimeframe: Timeframe;
  /** Candles kept per timeframe when analysing (older ones are ignored). */
  lookback: number;
  swing: { left: number; right: number };
  atrPeriod: number;
  zone: { impulseAtr: number; baseMaxCandles: number; baseBodyAtr: number; maxTouches: number };
  fvgMinAtr: number;
  equalLevelAtr: number;
  levelClusterAtr: number;
  sessions: Record<'asia' | 'london' | 'newyork', { startHour: number; endHour: number }>;
  /** UTC hours during which signals are allowed. Empty list = always. */
  allowedSessions: Array<'asia' | 'london' | 'newyork'>;
  risk: { slAtrBuffer: number; minRR: number; minRiskAtr: number; maxRiskAtr: number; minConfidence: number; maxSpreadPrice: number; maxSpreadRiskFraction: number; validBars: number };
  news: { windowBeforeMin: number; windowAfterMin: number };
  detectors: Record<'structure' | 'zones' | 'orderBlocks' | 'fvg' | 'liquidity' | 'levels' | 'patterns', boolean>;
}

export interface NewsEvent { time: number; title: string; impact: 'high' | 'medium' | 'low' }

export const DEFAULT_CONFIG: EngineConfig = {
  strategies: { smc: true, swift: true }, swiftConfig: { bodyLen: 50, bandMult: 2.2, tolMult: 1.2, pivotLen: 7, atrLen: 14, slAtrMult: 1.5, tp1RR: 1.5, tp2RR: 3, stopMode: 'band_atr' },
  symbol: 'XAUUSD', entryTimeframe: 'M15', biasTimeframe: 'H1', lookback: 400,
  swing: { left: 3, right: 3 }, atrPeriod: 14,
  zone: { impulseAtr: 1.5, baseMaxCandles: 3, baseBodyAtr: 0.6, maxTouches: 2 },
  fvgMinAtr: 0.15, equalLevelAtr: 0.15, levelClusterAtr: 0.35,
  sessions: { asia: { startHour: 0, endHour: 7 }, london: { startHour: 7, endHour: 16 }, newyork: { startHour: 12, endHour: 21 } },
  allowedSessions: ['london', 'newyork'],
  risk: { slAtrBuffer: 0.3, minRR: 2, minRiskAtr: 0.3, maxRiskAtr: 3.5, minConfidence: 55, maxSpreadPrice: 0.6, maxSpreadRiskFraction: 0.15, validBars: 8 },
  news: { windowBeforeMin: 30, windowAfterMin: 30 },
  detectors: { structure: true, zones: true, orderBlocks: true, fvg: true, liquidity: true, levels: true, patterns: true },
};

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends Array<unknown> ? T[K] : T[K] extends object ? DeepPartial<T[K]> : T[K] };
export function mergeConfig(over: DeepPartial<EngineConfig> = {}): EngineConfig {
  const out: any = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  const walk = (dst: any, src: any) => { for (const k of Object.keys(src ?? {})) { const v = src[k]; if (v && typeof v === 'object' && !Array.isArray(v) && dst[k] && typeof dst[k] === 'object') walk(dst[k], v); else if (v !== undefined) dst[k] = v; } };
  walk(out, over); return out as EngineConfig;
}
