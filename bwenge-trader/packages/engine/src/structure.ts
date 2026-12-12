import type { Candle, Trend } from './types.js';

export interface Swing { index: number; time: number; price: number; type: 'high' | 'low'; /** Index of the candle on which this swing becomes known (index + right). */ confirmedIndex: number }
export type SwingLabel = 'HH' | 'LH' | 'HL' | 'LL';
export interface LabelledSwing extends Swing { label: SwingLabel | null }
export interface StructureBreak { kind: 'BOS' | 'CHoCH'; direction: 'up' | 'down'; level: number; swingIndex: number; swingTime: number; breakIndex: number; breakTime: number }

/**
 * Fractal swings: a high that is above the `left` candles before it and at least as high as the `right` candles after it
 * (mirror for lows). A swing is only reported once its `right` confirming candles exist, so it never appears early.
 */
export function findSwings(c: Candle[], left = 3, right = 3): Swing[] {
  const out: Swing[] = [];
  for (let i = left; i < c.length - right; i++) {
    const x = c[i]!; let hi = true, lo = true;
    for (let k = 1; k <= left; k++) { if (!(x.high > c[i - k]!.high)) hi = false; if (!(x.low < c[i - k]!.low)) lo = false; }
    for (let k = 1; k <= right; k++) { if (!(x.high >= c[i + k]!.high)) hi = false; if (!(x.low <= c[i + k]!.low)) lo = false; }
    if (hi) out.push({ index: i, time: x.time, price: x.high, type: 'high', confirmedIndex: i + right });
    if (lo) out.push({ index: i, time: x.time, price: x.low, type: 'low', confirmedIndex: i + right });
  }
  return out.sort((a, b) => a.index - b.index || (a.type === 'high' ? -1 : 1));
}

/** Keeps swings alternating high, low, high…: when two of the same type follow each other, the more extreme survives. */
export function alternate(swings: Swing[]): Swing[] {
  const out: Swing[] = [];
  for (const s of swings) {
    const last = out[out.length - 1];
    if (!last || last.type !== s.type) { out.push(s); continue; }
    if ((s.type === 'high' && s.price >= last.price) || (s.type === 'low' && s.price <= last.price)) out[out.length - 1] = s;
  }
  return out;
}

/** HH / LH for swing highs and HL / LL for swing lows, each compared with the previous swing of the same type. */
export function labelSwings(swings: Swing[]): LabelledSwing[] {
  let ph: Swing | null = null, pl: Swing | null = null;
  return swings.map((s) => {
    let label: SwingLabel | null = null;
    if (s.type === 'high') { if (ph) label = s.price > ph.price ? 'HH' : s.price < ph.price ? 'LH' : null; ph = s; }
    else { if (pl) label = s.price > pl.price ? 'HL' : s.price < pl.price ? 'LL' : null; pl = s; }
    return { ...s, label };
  });
}

/**
 * Walks the candles once and reports every break of structure. A close beyond the latest unbroken swing high or low
 * breaks it. A break WITH the prevailing trend is a BOS; a break AGAINST it is a CHoCH (change of character) and flips the trend.
 * Only swings already confirmed at the time of the break are used, so nothing looks ahead.
 */
export function structureBreaks(c: Candle[], swings: Swing[]): { breaks: StructureBreak[]; trend: Trend } {
  const breaks: StructureBreak[] = []; let trend: Trend = 'range';
  let hi: Swing | null = null, lo: Swing | null = null; let next = 0;
  const sorted = [...swings].sort((a, b) => a.confirmedIndex - b.confirmedIndex || a.index - b.index);
  for (let i = 0; i < c.length; i++) {
    while (next < sorted.length && sorted[next]!.confirmedIndex <= i) { const s = sorted[next++]!; if (s.type === 'high') { if (!hi || s.index > hi.index) hi = s; } else if (!lo || s.index > lo.index) lo = s; }
    const close = c[i]!.close;
    if (hi && close > hi.price) { breaks.push({ kind: trend === 'down' ? 'CHoCH' : 'BOS', direction: 'up', level: hi.price, swingIndex: hi.index, swingTime: hi.time, breakIndex: i, breakTime: c[i]!.time }); trend = 'up'; hi = null; }
    else if (lo && close < lo.price) { breaks.push({ kind: trend === 'up' ? 'CHoCH' : 'BOS', direction: 'down', level: lo.price, swingIndex: lo.index, swingTime: lo.time, breakIndex: i, breakTime: c[i]!.time }); trend = 'down'; lo = null; }
  }
  return { breaks, trend };
}

/** Trend from the last two swing highs and last two swing lows: HH+HL is up, LH+LL is down, anything else is a range. */
export function trendFromSwings(swings: Swing[]): Trend {
  const highs = swings.filter((s) => s.type === 'high').slice(-2), lows = swings.filter((s) => s.type === 'low').slice(-2);
  if (highs.length < 2 || lows.length < 2) return 'range';
  const hh = highs[1]!.price > highs[0]!.price, lh = highs[1]!.price < highs[0]!.price, hl = lows[1]!.price > lows[0]!.price, ll = lows[1]!.price < lows[0]!.price;
  if (hh && hl) return 'up'; if (lh && ll) return 'down'; return 'range';
}

/** Structure trend of a timeframe: the swing trend, confirmed by the latest break of structure when they agree or the swings are a range. */
export function trendOf(c: Candle[], left = 3, right = 3): Trend {
  const swings = alternate(findSwings(c, left, right)); const fromSwings = trendFromSwings(swings);
  const { trend: fromBreaks } = structureBreaks(c, swings);
  if (fromSwings !== 'range') return fromSwings;
  return fromBreaks;
}
