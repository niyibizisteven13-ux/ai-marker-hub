import type { Candle, Direction } from './types.js';
import { adx as adxOf, atr as atrOf, ema, rsi as rsiOf } from './indicators.js';
import { findSwings, structureBreaks, type StructureBreak, type Swing } from './structure.js';
import { findFvgs, findOrderBlocks } from './smc.js';
import { findZones } from './zones.js';
import { isEngulfing, isPinBar } from './patterns.js';
import { PatternScan } from './chartPatterns.js';

/**
 * Finds the well-known places to enter a trade. It only says "here is one", never "take it": how each kind did on years of real prices is measured in entryLab.ts.
 * An entry on candle `i` uses that candle and the ones before it, all closed. Later candles can never change it.
 */
export const ENTRY_KINDS = {
  pullback: 'With the trend, after a dip', retest: 'Back to a level it broke', breakout: 'Through the last high or low', session: 'Out of the night range', squeeze: 'Buy stop and sell stop around a quiet range',
  turn: 'First break against the trend', sweep: 'False break that snaps back', double: 'Double or triple top or bottom', shape: 'Out of a chart pattern', divergence: 'New extreme, weaker push',
  zone: 'First return to supply or demand', block: 'First return to an order block', gap: 'First return to a price gap', edge: 'Edge of a sideways range', daily: "Turned at yesterday's high or low", jump: 'After a big jump, once it rests',
} as const;
export type EntryKind = keyof typeof ENTRY_KINDS;
export interface Entry {
  i: number; /** Open time of the candle it was seen on. */ time: number; kind: EntryKind; side: Direction;
  /** `now`: at the market once the candle has closed. `stop`: an order waiting at `price`. */ how: 'now' | 'stop'; price: number; stop: number; target: number; atr: number;
  /** A waiting order: how many candles it may wait, and the price that cancels it. */ wait?: number; cancel?: number;
}
export const ENTRY_RULES = { warmUp: 220, target: 2, minStop: 1, maxStop: 3, again: 4, areaAge: 200, swingAge: 120, retestAge: 30, quiet: 8, sideways: 40 } as const;
const R = ENTRY_RULES, DAY = 86_400_000, HOUR = 3_600_000;
interface Area { kind: 'zone' | 'block' | 'gap'; long: boolean; high: number; low: number; born: number }

export function findEntries(c: Candle[]): Entry[] {
  const n = c.length, out: Entry[] = []; if (n <= R.warmUp) return out;
  const closes = c.map((x) => x.close), atr = atrOf(c, 14), adx = adxOf(c, 14), rsi = rsiOf(closes, 14), e20 = ema(closes, 20), e50 = ema(closes, 50), e200 = ema(closes, 200), step = Math.min(...c.slice(1, 50).map((x, k) => x.time - c[k]!.time));
  const swings = findSwings(c), breaks = new Map<number, StructureBreak>(structureBreaks(c, swings).breaks.map((b) => [b.breakIndex, b])), scan = new PatternScan(), last = new Map<string, number>();
  let next = 0, areas: Area[] = [], broken: Array<{ long: boolean; level: number; at: number }> = [], open: Swing[] = [], before: { high?: Swing; low?: Swing } = {}, jump: { at: number; long: boolean; high: number; low: number } | null = null, quiet = false;
  let day = -1, today = { high: -Infinity, low: Infinity }, yesterday: { high: number; low: number } | null = null, night = { high: -Infinity, low: Infinity, bars: 0, done: false };
  for (let i = 0; i < n; i++) {
    const x = c[i]!, p = c[i - 1], a = atr[i]!, ready = i >= R.warmUp && a > 0, up = x.close > x.open, d = Math.floor(x.time / DAY), hour = Math.floor((x.time % DAY) / HOUR), shapes = scan.push(x, Number.isFinite(a) ? a : undefined);
    /** The stop goes behind `level`, never closer than one ATR and never further than three. */
    const far = (long: boolean, price: number, level: number) => Math.min(R.maxStop * a, Math.max(R.minStop * a, (long ? price - level : level - price) + 0.2 * a));
    const add = (kind: EntryKind, long: boolean, level: number, stopAt?: { price: number; cancel: number }) => {
      if (!ready) return; const key = kind + long, was = last.get(key); last.set(key, i); if (was !== undefined && i - was < R.again) return;
      const price = stopAt?.price ?? x.close, risk = far(long, price, level), s = long ? 1 : -1;
      out.push({ i, time: x.time, kind, side: long ? 'long' : 'short', how: stopAt ? 'stop' : 'now', price, stop: price - s * risk, target: price + s * risk * R.target, atr: a, ...(stopAt ? { wait: R.quiet, cancel: stopAt.cancel } : {}) });
    };
    if (d !== day) { if (day >= 0 && Number.isFinite(today.high)) yesterday = today; day = d; today = { high: -Infinity, low: Infinity }; night = { high: -Infinity, low: Infinity, bars: 0, done: false }; }

    if (p && ready) {
      const wasUp = e50[i]! > e200[i]! && e50[i]! > e50[i - 10]!, wasDown = e50[i]! < e200[i]! && e50[i]! < e50[i - 10]!;
      if (wasUp && p.low <= e20[i - 1]! && x.close > e20[i]! && up && x.close > p.high) add('pullback', true, Math.min(p.low, x.low));
      if (wasDown && p.high >= e20[i - 1]! && x.close < e20[i]! && !up && x.close < p.low) add('pullback', false, Math.max(p.high, x.high));

      if (yesterday) {
        const bar = isPinBar(x, 0.6 * a) ?? isEngulfing(p, x), low = Math.min(x.low, p.low), high = Math.max(x.high, p.high);
        if (bar === 'bull' && [yesterday.high, yesterday.low].some((v) => Math.abs(low - v) < 0.3 * a && x.close > v)) add('daily', true, low);
        if (bar === 'bear' && [yesterday.high, yesterday.low].some((v) => Math.abs(high - v) < 0.3 * a && x.close < v)) add('daily', false, high);
      }

      // The night in London time terms: midnight to 07:00 UTC, left once in the hours after it. Only on candles of an hour or less.
      if (step <= HOUR && hour >= 7 && hour < 12 && !night.done && night.bars >= 5 * (HOUR / step)) { if (x.close > night.high) { night.done = true; add('session', true, (night.high + night.low) / 2); } else if (x.close < night.low) { night.done = true; add('session', false, (night.high + night.low) / 2); } }

      const box = c.slice(i - R.quiet + 1, i + 1), top = Math.max(...box.map((v) => v.high)), floor = Math.min(...box.map((v) => v.low)), calm = top - floor <= 2 * a;
      if (calm && !quiet) { const over = top + 0.1 * a, under = floor - 0.1 * a; add('squeeze', true, floor, { price: over, cancel: under }); add('squeeze', false, top, { price: under, cancel: over }); } quiet = calm;

      if (adx[i]! < 20) {
        let hi = -Infinity, lo = Infinity; for (let k = i - R.sideways; k < i; k++) { hi = Math.max(hi, c[k]!.high); lo = Math.min(lo, c[k]!.low); }
        const tall = hi - lo; if (tall > 3 * a && tall < 10 * a) { if (x.low < lo + 0.15 * tall && x.low >= lo - 0.2 * a && up) add('edge', true, lo); if (x.high > hi - 0.15 * tall && x.high <= hi + 0.2 * a && !up) add('edge', false, hi); }
      }

      // A candle far larger than usual is how big news looks on a chart. The entry is its middle, defended, or its end, passed, once two candles have rested.
      if (jump && i - jump.at >= 2) { const j = jump; if (i - j.at > 12) jump = null; else if (j.long ? x.close > j.high : x.close < j.low) { add('jump', j.long, (j.high + j.low) / 2); jump = null; } else if (j.long ? x.close < j.low : x.close > j.high) { add('jump', !j.long, (j.high + j.low) / 2); jump = null; } }
      if (x.high - x.low > 3 * atr[i - 1]!) jump = { at: i, long: up, high: x.high, low: x.low };

      for (const g of areas) if (g.long ? x.low <= g.high && x.close > g.high && up : x.high >= g.low && x.close < g.low && !up) add(g.kind, g.long, g.long ? g.low : g.high);
      for (const b of broken) if (i - b.at >= 2 && (b.long ? x.low <= b.level + 0.2 * a && x.close > b.level && up : x.high >= b.level - 0.2 * a && x.close < b.level && !up)) { add('retest', b.long, b.long ? Math.min(x.low, b.level) : Math.max(x.high, b.level)); b.at = -Infinity; }
      for (const s of open) if (s.type === 'low' ? x.low < s.price && x.close > s.price : x.high > s.price && x.close < s.price) add('sweep', s.type === 'low', s.type === 'low' ? x.low : x.high);
    }
    // An area is used once: any touch ends it.
    areas = areas.filter((g) => i - g.born < R.areaAge && !(g.long ? x.low <= g.high : x.high >= g.low)); broken = broken.filter((b) => i - b.at < R.retestAge && (b.long ? x.close > b.level - 0.5 * a : x.close < b.level + 0.5 * a)); open = open.filter((s) => i - s.index < R.swingAge && !(s.type === 'low' ? x.low < s.price : x.high > s.price));

    const b = breaks.get(i);
    if (b) {
      const long = b.direction === 'up', back = c.slice(Math.max(0, i - 5), i + 1), level = long ? Math.min(...back.map((v) => v.low)) : Math.max(...back.map((v) => v.high)); add(b.kind === 'BOS' ? 'breakout' : 'turn', long, level); broken.push({ long, level: b.level, at: i });
      const from = b.swingIndex, ob = findOrderBlocks(c.slice(from, i + 1), [{ ...b, swingIndex: 0, breakIndex: i - from }])[0]; if (ob) areas.push({ kind: 'block', long, high: ob.high, low: ob.low, born: i });
    }
    if (i > 20 && Math.abs(x.close - x.open) >= 1.5 * atr[i - 1]!) { const from = i - 16, z = findZones(c.slice(from, i + 1), atr.slice(from, i + 1), { impulseAtr: 1.5, baseMaxCandles: 3, baseBodyAtr: 0.6 }).find((v) => v.impulseIndex === 16); if (z) areas.push({ kind: 'zone', long: z.kind === 'demand', high: z.high, low: z.low, born: i }); }
    if (i > 20) { const g = findFvgs(c.slice(i - 2, i + 1), 0.3 * a)[0]; if (g) areas.push({ kind: 'gap', long: g.side === 'bull', high: g.high, low: g.low, born: i }); }
    for (const s of shapes) if (s.stage === 'broke') { const long = s.side === 'long', turns = s.points.map((v) => v.price); add(/double|triple/.test(s.name) ? 'double' : 'shape', long, long ? Math.min(turns.at(-1)!, x.close) : Math.max(turns.at(-1)!, x.close)); }
    while (next < swings.length && swings[next]!.confirmedIndex <= i) {
      const s = swings[next++]!, was = before[s.type]; before[s.type] = s; open.push(s);
      if (was && s.index - was.index <= 60) { if (s.type === 'low' && s.price < was.price && rsi[s.index]! > rsi[was.index]! + 3 && rsi[was.index]! < 35) add('divergence', true, s.price); if (s.type === 'high' && s.price > was.price && rsi[s.index]! < rsi[was.index]! - 3 && rsi[was.index]! > 65) add('divergence', false, s.price); }
    }
    today.high = Math.max(today.high, x.high); today.low = Math.min(today.low, x.low); if (hour < 7) { night.high = Math.max(night.high, x.high); night.low = Math.min(night.low, x.low); night.bars++; }
  }
  return out;
}
