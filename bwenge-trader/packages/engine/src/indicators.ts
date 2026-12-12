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

/** MACD (default 12, 26, 9): the line, its signal and the histogram. NaN until enough candles exist. */
export function macd(closes: number[], fast = 12, slow = 26, signal = 9): { macd: number[]; signal: number[]; hist: number[] } {
  const f = ema(closes, fast), s = ema(closes, slow), line = closes.map((_, i) => (Number.isNaN(f[i]!) || Number.isNaN(s[i]!) ? NaN : f[i]! - s[i]!));
  const valid = line.findIndex((v) => !Number.isNaN(v)); const sig = new Array<number>(closes.length).fill(NaN);
  if (valid >= 0) { const e = ema(line.slice(valid), signal); e.forEach((v, i) => { sig[valid + i] = v; }); }
  return { macd: line, signal: sig, hist: line.map((v, i) => (Number.isNaN(v) || Number.isNaN(sig[i]!) ? NaN : v - sig[i]!)) };
}

/** Average directional index (trend strength, 0 to 100, not direction), Wilder smoothing. Above about 25 is trending, below about 18 is a range. */
export function adx(c: Candle[], period = 14): number[] {
  const out = new Array<number>(c.length).fill(NaN); if (c.length < period * 2 + 1) return out;
  const tr: number[] = [0], pdm: number[] = [0], ndm: number[] = [0];
  for (let i = 1; i < c.length; i++) { const x = c[i]!, p = c[i - 1]!, up = x.high - p.high, dn = p.low - x.low; tr.push(Math.max(x.high - x.low, Math.abs(x.high - p.close), Math.abs(x.low - p.close))); pdm.push(up > dn && up > 0 ? up : 0); ndm.push(dn > up && dn > 0 ? dn : 0); }
  let sTr = 0, sP = 0, sN = 0; for (let i = 1; i <= period; i++) { sTr += tr[i]!; sP += pdm[i]!; sN += ndm[i]!; }
  const dx: number[] = new Array<number>(c.length).fill(NaN);
  for (let i = period; i < c.length; i++) {
    if (i > period) { sTr = sTr - sTr / period + tr[i]!; sP = sP - sP / period + pdm[i]!; sN = sN - sN / period + ndm[i]!; }
    const pdi = sTr ? (100 * sP) / sTr : 0, ndi = sTr ? (100 * sN) / sTr : 0, sum = pdi + ndi; dx[i] = sum ? (100 * Math.abs(pdi - ndi)) / sum : 0;
  }
  let a = 0; for (let i = period; i < period * 2; i++) a += dx[i]!; a /= period; out[period * 2 - 1] = a;
  for (let i = period * 2; i < c.length; i++) { a = (a * (period - 1) + dx[i]!) / period; out[i] = a; }
  return out;
}
