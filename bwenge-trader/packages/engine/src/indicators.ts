import type { Candle } from './types.js';

/** Exponential moving average. Values before the first full period are NaN. Seeded with the simple average. */
export function ema(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  if (values.length < period || period < 1) return out;
  const k = 2 / (period + 1);
  let prev = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) { prev = (values[i]! - prev) * k + prev; out[i] = prev; }
  return out;
}

export function sma(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN); let sum = 0;
  for (let i = 0; i < values.length; i++) { sum += values[i]!; if (i >= period) sum -= values[i - period]!; if (i >= period - 1) out[i] = sum / period; }
  return out;
}

/** Average true range, Wilder smoothing. NaN until `period` true ranges exist (index `period`). */
export function atr(c: Candle[], period = 14): number[] {
  const out = new Array<number>(c.length).fill(NaN);
  if (c.length <= period) return out;
  const tr = (i: number) => { const x = c[i]!, p = c[i - 1]!; return Math.max(x.high - x.low, Math.abs(x.high - p.close), Math.abs(x.low - p.close)); };
  let prev = 0; for (let i = 1; i <= period; i++) prev += tr(i); prev /= period; out[period] = prev;
  for (let i = period + 1; i < c.length; i++) { prev = (prev * (period - 1) + tr(i)) / period; out[i] = prev; }
  return out;
}

/** Relative strength index, Wilder smoothing. NaN until `period` changes exist. */
export function rsi(closes: number[], period = 14): number[] {
  const out = new Array<number>(closes.length).fill(NaN);
  if (closes.length <= period) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) { const d = closes[i]! - closes[i - 1]!; if (d >= 0) gain += d; else loss -= d; }
  gain /= period; loss /= period;
  out[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i]! - closes[i - 1]!; gain = (gain * (period - 1) + Math.max(d, 0)) / period; loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

/** Volume relative to its recent average, or null when the candles carry no volume (many spot gold feeds do not). */
export function volumeRatio(c: Candle[], period = 20): number | null {
  if (c.length < period + 1 || c.some((x) => x.volume === undefined)) return null;
  const avg = c.slice(-period - 1, -1).reduce((a, x) => a + (x.volume ?? 0), 0) / period;
  return avg > 0 ? (c[c.length - 1]!.volume ?? 0) / avg : null;
}
