import type { Candle } from './types.js';
import { adx as adxOf, atr as atrOf, ema, rsi as rsiOf } from './indicators.js';
import { ENTRY_KINDS, type Entry, type EntryKind } from './entries.js';

/**
 * The judge: what the chart looked like when an entry was found, and what such entries came to on average. Trained and tested in judgeLab.ts.
 * Everything with a direction is seen from the side of the trade, so a buy in a rise and a sell in a fall look the same to it.
 */
const KINDS = Object.keys(ENTRY_KINDS) as EntryKind[];
export const JUDGE_SEES = [...KINDS, 'risk', 'near', 'mid', 'far', 'slope', 'adx', 'adxTurn', 'rsi', 'wild', 'day', 'week', 'place', 'straight', 'body', 'wick', 'volume', 'friends', 'against', 'hour', 'weekday', 'weekend', 'cost', 'hours4', 'forex', 'gold'] as const;
export interface Tree { /** For each split: which fact, and the value it must stay under to go left. Full trees, so child nodes of k are 2k+1 and 2k+2. */ f: number[]; at: number[]; leaf: number[] }
export interface JudgeModel { base: number; rate: number; trees: Tree[]; /** Take an entry from this score up. */ take: number }
export interface Seen { entry: Entry; x: number[] }

export function judgeFacts(c: Candle[], entries: Entry[], o: { hours: number; group: 'crypto' | 'forex' | 'gold'; cost: (price: number) => number }): Seen[] {
  const closes = c.map((x) => x.close), atr = atrOf(c, 14), slow = atrOf(c, 100), adx = adxOf(c, 14), rsi = rsiOf(closes, 14), e20 = ema(closes, 20), e50 = ema(closes, 50), e200 = ema(closes, 200), dayBars = Math.max(1, Math.round(24 / o.hours));
  const recent: Entry[] = []; let j = 0;
  return entries.map((e) => {
    const i = e.i, x = c[i]!, a = atr[i]!, s = e.side === 'long' ? 1 : -1, back = (n: number) => closes[Math.max(0, i - n)]!; while (j < entries.length && entries[j]!.i <= i) recent.push(entries[j++]!); while (recent.length && recent[0]!.i < i - 3) recent.shift();
    let hi = -Infinity, lo = Infinity, walked = 0, vol = 0; for (let k = Math.max(1, i - 99); k <= i; k++) { hi = Math.max(hi, c[k]!.high); lo = Math.min(lo, c[k]!.low); if (k > i - 24) walked += Math.abs(closes[k]! - closes[k - 1]!); if (k > i - 21 && k < i) vol += c[k]!.volume ?? 0; }
    const place = (x.close - lo) / (hi - lo || 1), d = new Date(e.time), kinds = (side: boolean) => new Set(recent.filter((v) => (v.side === e.side) === side && v.kind !== e.kind).map((v) => v.kind)).size, wick = s > 0 ? Math.min(x.open, x.close) - x.low : x.high - Math.max(x.open, x.close);
    return { entry: e, x: [...KINDS.map((k) => +(k === e.kind)), Math.abs(e.price - e.stop) / a, (s * (x.close - e20[i]!)) / a, (s * (e20[i]! - e50[i]!)) / a, (s * (x.close - e200[i]!)) / a, (s * (e200[i]! - (Number.isFinite(e200[i - 20]) ? e200[i - 20]! : e200[i]!))) / a, adx[i]!, adx[i]! - adx[i - 5]!, s > 0 ? rsi[i]! : 100 - rsi[i]!, a / (slow[i]! || a),
      (s * (x.close - back(dayBars))) / a, (s * (x.close - back(7 * dayBars))) / a, s > 0 ? place : 1 - place, walked ? (s * (x.close - back(24))) / walked : 0, (s * (x.close - x.open)) / a, wick / a, vol > 0 ? (20 * (x.volume ?? 0)) / vol : 1, kinds(true), kinds(false), d.getUTCHours(), d.getUTCDay(), +[0, 6].includes(d.getUTCDay()), (2 * o.cost(e.price)) / Math.abs(e.price - e.stop), +(o.hours >= 4), +(o.group === 'forex'), +(o.group === 'gold')] };
  });
}
/** What such an entry came to on average, in units of its risk, after costs. */
export function judgeEntry(m: JudgeModel, x: number[]): number { let v = m.base; for (const t of m.trees) { let k = 0; while (k < t.f.length) k = x[t.f[k]!]! < t.at[k]! ? 2 * k + 1 : 2 * k + 2; v += m.rate * t.leaf[k - t.f.length]!; } return v; }
