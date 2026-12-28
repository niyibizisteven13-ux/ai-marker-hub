import { atr as atrOf, rsi as rsiOf } from './indicators.js';
import { findSweeps } from './smc.js';
import { findSwings, structureBreaks, type StructureBreak, type Swing } from './structure.js';
import { TF_MS, type Candle, type Timeframe, type Trend } from './types.js';

/**
 * What state is the market in, and is its direction changing? Read over several timeframes at once: the big ones give the context, the small ones
 * show a change first, and one small candle never turns the whole picture. A change goes through five stages: the old trend, its weakening, a break
 * against it, a confirmation, and the bigger chart agreeing. Only closed candles are used and nothing looks ahead, so the test on old prices
 * (apps/server/src/regimeLab.ts) runs this very code.
 */
export type RegimeTf = 'D1' | 'H4' | 'H1' | 'M15';
export const REGIME_TFS: RegimeTf[] = ['D1', 'H4', 'H1', 'M15'];
export interface Series { ms: number; c: Candle[]; atr: number[]; rsi: number[]; swings: Swing[]; breaks: StructureBreak[]; sweeps: Array<{ side: 'highs' | 'lows'; price: number; index: number }> }
export type Prepared = Partial<Record<RegimeTf, Series>>;
export type Regime = 'bullish' | 'bearish' | 'transition' | 'ranging';
export interface Shift {
  dir: 'up' | 'down'; /** The level that broke, and when that candle closed. */ level: number; at: number;
  /** The old trend was losing strength: its last push was short, or without momentum. */ weak: boolean; /** The break came with a strong candle. */ strong: boolean; /** Stops on the other side were taken just before. */ swept: boolean;
  /** `held`: price came back to the level and it held. `ran`: it went on without coming back. */ confirmed: 'held' | 'ran' | null; /** The one hour chart turned the same way. */ agrees: boolean; /** Of the five stages. */ stage: 3 | 4 | 5;
}
export interface MarketState { regime: Regime; trends: Partial<Record<RegimeTf, Trend>>; shift: Shift | null; /** How straight the last days were: 1 is a line, 0 is noise. */ straight: number; /** The levels that would change the picture. */ above: number | null; below: number | null }

export const prepareTf = (c: Candle[], tf: Timeframe): Series => { const swings = findSwings(c); return { ms: TF_MS[tf], c, atr: atrOf(c, 14), rsi: rsiOf(c.map((x) => x.close), 14), swings, breaks: structureBreaks(c, swings).breaks, sweeps: findSweeps(c, swings, [], 200) }; };
export const prepare = (sets: Partial<Record<Timeframe, Candle[]>>): Prepared => Object.fromEntries(REGIME_TFS.flatMap((tf) => ((sets[tf]?.length ?? 0) >= 30 ? [[tf, prepareTf(sets[tf]!, tf)]] : [])));

/** The last item for which `key` is not above `max`, by halves: the lists are in order of time. */
const upTo = <T>(list: T[], key: (x: T) => number, max: number): number => { let lo = 0, hi = list.length - 1, i = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (key(list[m]!) <= max) { i = m; lo = m + 1; } else hi = m - 1; } return i; };
/** The last candle that is closed at this time. */
export const closedIndex = (s: Series, t: number) => upTo(s.c, (x) => x.time + s.ms, t);
/** The newest swings of one kind that were known then, newest first. */
const known = (s: Series, i: number, type: 'high' | 'low', n: number) => { const out: Swing[] = []; for (let k = upTo(s.swings, (x) => x.index, i); k >= 0 && out.length < n; k--) { const w = s.swings[k]!; if (w.type === type && w.confirmedIndex <= i) out.push(w); } return out; };
const lastBreak = (s: Series, i: number) => s.breaks[upTo(s.breaks, (x) => x.breakIndex, i)] ?? null;
/** Up or down after the last break of structure; a range when the swings since then say the opposite. */
export function trendAt(s: Series, i: number): Trend {
  const b = lastBreak(s, i); if (!b) return 'range'; const [h1, h0] = known(s, i, 'high', 2), [l1, l0] = known(s, i, 'low', 2); if (!h1 || !h0 || !l1 || !l0 || Math.min(h1.index, l1.index) <= b.swingIndex || Math.max(h1.index, l1.index) <= b.breakIndex) return b.direction; // swings from before the break say nothing about it
  const hh = h1.price > h0.price, hl = l1.price > l0.price; return b.direction === 'up' ? (!hh && !hl ? 'range' : 'up') : hh && hl ? 'range' : 'down';
}
/** Net way divided by all the way walked. */
export const straightness = (c: Candle[], i: number, n: number) => { if (i < n) return 0; let walked = 0; for (let k = i - n + 1; k <= i; k++) walked += Math.abs(c[k]!.close - c[k - 1]!.close); return walked > 0 ? Math.abs(c[i]!.close - c[i - n]!.close) / walked : 0; };
/** Is the trend that goes `dir` getting tired: the last push past the one before was small, or it came with less momentum? */
export function tired(s: Series, i: number, dir: 'up' | 'down'): boolean {
  const [b, a] = known(s, i, dir === 'up' ? 'high' : 'low', 2), r = s.atr[i]; if (!a || !b || !r) return false; const push = dir === 'up' ? b.price - a.price : a.price - b.price, ra = s.rsi[a.index], rb = s.rsi[b.index];
  return push < 0.5 * r || (Number.isFinite(ra) && Number.isFinite(rb) && (dir === 'up' ? rb! < ra! - 3 : rb! > ra! + 3));
}
/** What happened after a level broke: did price come back and hold, run on, or fall back through it (null: the break failed)? */
export function afterBreak(s: Series, b: StructureBreak, i: number): { confirmed: 'held' | 'ran' | null; at: number } | null {
  const up = b.direction === 'up', k = up ? 1 : -1, r = s.atr[b.breakIndex] ?? 0; let back = false; for (let j = b.breakIndex + 1; j <= i; j++) {
    const x = s.c[j]!; if (k * (x.close - b.level) < -0.5 * r) return null; if (k * ((up ? x.low : x.high) - b.level) <= 0.25 * r) back = true;
    if (back && k * (x.close - b.level) >= 0.5 * r && k * (x.close - x.open) > 0) return { confirmed: 'held', at: j }; if (!back && k * (x.close - b.level) >= 2 * r) return { confirmed: 'ran', at: j };
  } return { confirmed: null, at: i };
}
/** The state of the market at a moment. */
export function stateAt(p: Prepared, t: number): MarketState | null {
  const h4 = p.H4, m15 = p.M15; if (!h4 || !m15) return null; const i4 = closedIndex(h4, t), im = closedIndex(m15, t); if (i4 < 20 || im < 20) return null;
  const trends: MarketState['trends'] = {}; for (const tf of REGIME_TFS) { const s = p[tf]; if (s) { const i = closedIndex(s, t); if (i >= 10) trends[tf] = trendAt(s, i); } }
  const main = trends.H4!, straight = straightness(h4.c, i4, 24), hi = known(h4, i4, 'high', 1)[0]?.price ?? null, lo = known(h4, i4, 'low', 1)[0]?.price ?? null; let shift: Shift | null = null;
  if (main !== 'range') {
    // The newest break against the four hour trend that still holds, not older than two days.
    const against = main === 'up' ? 'down' : 'up'; for (let k = upTo(m15.breaks, (x) => x.breakIndex, im); k >= 0 && im - m15.breaks[k]!.breakIndex <= 192; k--) {
      const b = m15.breaks[k]!; if (b.direction !== against) break; if (b.kind !== 'CHoCH') continue; const after = afterBreak(m15, b, im); if (!after) break; shift = shiftOf(p, b, after.confirmed, against, t); break;
    }
  }
  const regime: Regime = main === 'range' ? 'ranging' : shift && shift.stage >= 4 ? 'transition' : main === 'up' ? 'bullish' : 'bearish';
  return { regime, trends, shift, straight, above: hi, below: lo };
}
export function shiftOf(p: Prepared, b: StructureBreak, confirmed: Shift['confirmed'], dir: 'up' | 'down', t: number): Shift {
  const m15 = p.M15!, h1 = p.H1, x = m15.c[b.breakIndex]!, r = m15.atr[b.breakIndex] ?? 0, born = x.time + m15.ms, old = dir === 'up' ? 'down' : 'up', weak = !!h1 && tired(h1, closedIndex(h1, born), old), agrees = !!h1 && trendAt(h1, closedIndex(h1, t)) === dir;
  const k = upTo(m15.sweeps, (s) => s.index, b.breakIndex); let swept = false; for (let n = k; n >= 0 && b.breakIndex - m15.sweeps[n]!.index <= 32; n--) if (m15.sweeps[n]!.side === (dir === 'up' ? 'lows' : 'highs')) { swept = true; break; }
  return { dir, level: b.level, at: born, weak, strong: Math.abs(x.close - x.open) >= r, swept, confirmed, agrees, stage: agrees && confirmed ? 5 : confirmed ? 4 : 3 };
}
