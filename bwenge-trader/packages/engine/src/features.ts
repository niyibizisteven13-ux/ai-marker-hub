import type { SessionName } from './levels.js';
import type { TechRead, TfRead } from './technical.js';

/**
 * A market situation as a list of numbers, so situations can be compared: for each of D1, H4, H1 and M15 the trend, the average stack, RSI, trend strength,
 * MACD and volatility; then where price sits in its range, how big the candles are, how far the nearest support and resistance are (in ATR), and the trading session.
 * Every number is scaled to roughly -1..1, and a timeframe that is missing counts as neutral (zeros).
 */
export const FEATURE_TFS = ['D1', 'H4', 'H1', 'M15'] as const;
const PER_TF = ['trend', 'average stack', 'RSI', 'trend strength', 'MACD', 'volatility'] as const;
export const FEATURE_NAMES: string[] = [...FEATURE_TFS.flatMap((tf) => PER_TF.map((n) => `${tf} ${n}`)), 'H1 range position', 'H1 candle size', 'distance to support', 'distance to resistance', 'Asia session', 'London session', 'New York session'];
export const FEATURE_DIM = FEATURE_NAMES.length;
const clamp = (v: number, lo = -1, hi = 1) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : 0));
const sign = (t: 'up' | 'down' | 'range') => (t === 'up' ? 1 : t === 'down' ? -1 : 0);

function tfPart(r: TfRead | undefined): number[] {
  if (!r) return [0, 0, 0, 0, 0, 0];
  return [sign(r.trend), r.emaStack === 'bull' ? 1 : r.emaStack === 'bear' ? -1 : 0, clamp((r.rsi - 50) / 30), clamp(((r.adx ?? 15) / 50) * 2 - 1), (r.macdHist > 0 ? 1 : r.macdHist < 0 ? -1 : 0) * (r.macdRising === r.macdHist > 0 ? 1 : 0.5), clamp(r.volRatio - 1)];
}
/** The numbers for one moment. `sessions` are the trading sessions open then. Pure and deterministic. */
export function featureVector(t: TechRead, sessions: SessionName[]): number[] {
  const by = new Map(t.tfs.map((r) => [r.tf, r] as const)), h1 = by.get('H1') ?? t.tfs[Math.floor(t.tfs.length / 2)], atr = h1?.atr || 1;
  const sup = t.levels.filter((l) => l.kind === 'support').map((l) => t.price - l.price), res = t.levels.filter((l) => l.kind === 'resistance').map((l) => l.price - t.price);
  const dist = (a: number[]) => (a.length ? clamp(Math.min(...a) / atr / 5, 0, 1) : 1);
  return [...FEATURE_TFS.flatMap((tf) => tfPart(by.get(tf))), clamp((h1?.rangePos ?? 0.5) * 2 - 1), clamp(((h1?.atrPct ?? 0.3) / 0.6) - 1), dist(sup), dist(res), sessions.includes('asia') ? 1 : 0, sessions.includes('london') ? 1 : 0, sessions.includes('newyork') ? 1 : 0];
}
/** Similarity of two situations, from -1 (opposite) to 1 (the same picture). */
export function similarity(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0; for (let i = 0; i < a.length && i < b.length; i++) { dot += a[i]! * b[i]!; na += a[i]! * a[i]!; nb += b[i]! * b[i]!; }
  return na > 0 && nb > 0 ? dot / Math.sqrt(na * nb) : 0;
}
