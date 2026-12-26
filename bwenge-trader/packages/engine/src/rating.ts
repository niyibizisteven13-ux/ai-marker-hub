import { atr, macd } from './indicators.js';
import { change, dmi, EMA, highest, HMA, lowest, map2, rangePos, roll, RSI, SMA, src, sub, VWMA } from './ta.js';
import type { Candle } from './types.js';

export type RatingWord = 'strong buy' | 'buy' | 'neutral' | 'sell' | 'strong sell';
export interface Rating { /** −1 to 1. */ all: number; ma: number; osc: number; word: RatingWord; rsi: number; adx: number; atrPct: number; relVol: number | null; votes: { buy: number; neutral: number; sell: number } }
export const ratingWord = (x: number): RatingWord => (x > 0.5 ? 'strong buy' : x > 0.1 ? 'buy' : x < -0.5 ? 'strong sell' : x < -0.1 ? 'sell' : 'neutral');

/**
 * What the common indicators say about the last closed candle: 14 averages and 10 oscillators, one vote each, the two groups weighing the same.
 * It describes the chart as it is. It is not one of the platform's signals and says nothing about how a trade would have done.
 */
export function rating(c: Candle[]): Rating | null {
  const n = c.length; if (n < 60) return null; const v = src.close(c), h = src.high(c), l = src.low(c), p = v[n - 1]!, at = (x: number[], back = 0) => x[n - 1 - back] ?? NaN, vote = (buy: boolean, sell: boolean) => (buy ? 1 : sell ? -1 : 0);
  const above = (x: number) => (Number.isFinite(x) ? [vote(p > x, p < x)] : []), ma = [10, 20, 30, 50, 100, 200].flatMap((k) => (n >= k ? [...above(at(SMA(v, k))), ...above(at(EMA(v, k)))] : []));
  ma.push(...above(at(HMA(v, 9))), ...above(at(VWMA(v, src.volume(c), 20))));
  const rsi = RSI(v, 14), r = at(rsi), k = SMA(rangePos(c, 14), 3), d = SMA(k, 3), t = src.hlc3(c), m = SMA(t, 20), dev = roll(t, 20, (w) => { const a = w.reduce((x, y) => x + y, 0) / 20; return w.reduce((x, y) => x + Math.abs(y - a), 0) / 20; }), cci = t.map((x, i) => (dev[i] ? (x - m[i]!) / (0.015 * dev[i]!) : 0)), dm = dmi(c, 14, 14), adx = at(dm.adx), ao = sub(SMA(src.hl2(c), 5), SMA(src.hl2(c), 34)), mom = change(v, 10), mc = macd(v), wr = rangePos(c, 14).map((x) => x - 100), hh = highest(rsi, 14), ll = lowest(rsi, 14), srk = SMA(rsi.map((x, i) => (hh[i] === ll[i] ? 50 : (100 * (x - ll[i]!)) / (hh[i]! - ll[i]!))), 3), srd = SMA(srk, 3), e13 = EMA(v, 13), bull = map2(h, e13, (a, b) => a - b), bear = map2(l, e13, (a, b) => a - b), up = at(EMA(v, 50)) < p;
  const osc = [
    vote(r < 30 && r > at(rsi, 1), r > 70 && r < at(rsi, 1)), vote(at(k) < 20 && at(d) < 20 && at(k) > at(d), at(k) > 80 && at(d) > 80 && at(k) < at(d)), vote(at(cci) < -100 && at(cci) > at(cci, 1), at(cci) > 100 && at(cci) < at(cci, 1)),
    vote(adx > 20 && at(dm.plus) > at(dm.minus), adx > 20 && at(dm.plus) < at(dm.minus)), vote(at(ao) > 0 && at(ao) > at(ao, 1), at(ao) < 0 && at(ao) < at(ao, 1)), vote(at(mom) > at(mom, 1), at(mom) < at(mom, 1)), vote(at(mc.macd) > at(mc.signal), at(mc.macd) < at(mc.signal)),
    vote(at(wr) < -80 && at(wr) > at(wr, 1), at(wr) > -20 && at(wr) < at(wr, 1)), vote(at(srk) < 20 && at(srk) > at(srd) && !up, at(srk) > 80 && at(srk) < at(srd) && up), vote(up && at(bear) < 0 && at(bear) > at(bear, 1), !up && at(bull) > 0 && at(bull) < at(bull, 1)),
  ];
  const mean = (x: number[]) => (x.length ? x.reduce((a, b) => a + b, 0) / x.length : 0), a = mean(ma), o = mean(osc), all = (a + o) / 2, votes = [...ma, ...osc], vol = src.volume(c), av = vol.slice(-21, -1).reduce((x, y) => x + y, 0) / 20;
  return { all, ma: a, osc: o, word: ratingWord(all), rsi: r, adx, atrPct: (100 * at(atr(c, 14))) / p, relVol: av > 0 ? at(vol) / av : null, votes: { buy: votes.filter((x) => x > 0).length, neutral: votes.filter((x) => x === 0).length, sell: votes.filter((x) => x < 0).length } };
}
