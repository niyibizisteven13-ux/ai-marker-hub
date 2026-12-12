import type { Candle } from './types.js';
import type { StructureBreak, Swing } from './structure.js';

export interface Fvg { side: 'bull' | 'bear'; high: number; low: number; index: number; from: number; /** 0 = untouched, 1 = partly filled, 2 = fully filled */ filled: 0 | 1 | 2 }

/**
 * Fair value gaps: three candles where the first candle's high is below the third candle's low (bullish gap) or the first's low is above
 * the third's high (bearish gap). It is known when the third candle closes. Gaps smaller than `minSize` are ignored.
 */
export function findFvgs(c: Candle[], minSize: number): Fvg[] {
  const out: Fvg[] = [];
  for (let i = 2; i < c.length; i++) {
    const a = c[i - 2]!, z = c[i]!;
    let side: 'bull' | 'bear' | null = null, low = 0, high = 0;
    if (z.low > a.high) { side = 'bull'; low = a.high; high = z.low; } else if (z.high < a.low) { side = 'bear'; low = z.high; high = a.low; }
    if (!side || high - low < minSize) continue;
    let filled: 0 | 1 | 2 = 0;
    for (let j = i + 1; j < c.length; j++) {
      const x = c[j]!;
      if (side === 'bull') { if (x.low <= low) { filled = 2; break; } if (x.low < high) filled = 1; }
      else { if (x.high >= high) { filled = 2; break; } if (x.high > low) filled = 1; }
    }
    out.push({ side, high, low, index: i, from: c[i - 2]!.time, filled });
  }
  return out;
}

export interface OrderBlock { side: 'bull' | 'bear'; high: number; low: number; index: number; from: number; breakIndex: number; mitigated: boolean; touches: number }

/**
 * Order block: the last opposite-coloured candle in the leg that broke structure. For an upward break it is the last bearish candle
 * of the lowest part of the leg; for a downward break the last bullish candle of the highest part. It is mitigated once a
 * candle closes through its far edge.
 */
export function findOrderBlocks(c: Candle[], breaks: StructureBreak[]): OrderBlock[] {
  const out: OrderBlock[] = [];
  for (const b of breaks) {
    const from = Math.max(0, b.swingIndex), to = b.breakIndex; if (to - from < 1) continue;
    const up = b.direction === 'up'; let best = -1;
    for (let i = from; i < to; i++) {
      const x = c[i]!; const opposite = up ? x.close < x.open : x.close > x.open; if (!opposite) continue;
      if (best < 0 || (up ? x.low <= c[best]!.low : x.high >= c[best]!.high)) best = i;
    }
    if (best < 0) continue;
    const ob = c[best]!; let mitigated = false, touches = 0, inside = false;
    for (let j = to + 1; j < c.length; j++) {
      const x = c[j]!; if (up ? x.close < ob.low : x.close > ob.high) { mitigated = true; break; }
      const overlaps = x.low <= ob.high && x.high >= ob.low; if (overlaps && !inside) touches++; inside = overlaps;
    }
    out.push({ side: up ? 'bull' : 'bear', high: ob.high, low: ob.low, index: best, from: ob.time, breakIndex: to, mitigated, touches });
  }
  return out;
}

export interface LiquidityPool { side: 'highs' | 'lows'; price: number; count: number; indices: number[]; firstTime: number; /** Index of the candle that swept it, or null. */ sweptIndex: number | null }

/**
 * Equal highs / equal lows: two or more swing highs (or lows) within `tolerance` of each other. Stops tend to rest above equal highs and
 * below equal lows. A pool is SWEPT when a later candle trades beyond it but closes back inside.
 */
export function findLiquidityPools(c: Candle[], swings: Swing[], tolerance: number): LiquidityPool[] {
  const pools: LiquidityPool[] = [];
  for (const type of ['high', 'low'] as const) {
    const list = swings.filter((s) => s.type === type).sort((a, b) => a.price - b.price);
    let group: Swing[] = [];
    const flush = () => {
      if (group.length >= 2) {
        const price = type === 'high' ? Math.max(...group.map((s) => s.price)) : Math.min(...group.map((s) => s.price));
        const last = Math.max(...group.map((s) => s.confirmedIndex)); let sweptIndex: number | null = null;
        for (let j = last + 1; j < c.length; j++) { const x = c[j]!; if (type === 'high' ? x.high > price && x.close < price : x.low < price && x.close > price) { sweptIndex = j; break; } if (type === 'high' ? x.close > price : x.close < price) break; }
        pools.push({ side: type === 'high' ? 'highs' : 'lows', price, count: group.length, indices: group.map((s) => s.index).sort((a, b) => a - b), firstTime: Math.min(...group.map((s) => s.time)), sweptIndex });
      }
      group = [];
    };
    for (const s of list) { if (group.length && s.price - group[group.length - 1]!.price > tolerance) flush(); group.push(s); }
    flush();
  }
  return pools.sort((a, b) => a.price - b.price);
}

export interface Sweep { side: 'highs' | 'lows'; price: number; index: number; time: number; kind: 'equal' | 'swing' }

/** Any candle that wicks beyond a confirmed swing (or an equal-level pool) and closes back inside it. Bullish after a low is swept, bearish after a high. */
export function findSweeps(c: Candle[], swings: Swing[], pools: LiquidityPool[], maxAge = 400): Sweep[] {
  const out: Sweep[] = []; const seen = new Set<string>();
  for (const p of pools) if (p.sweptIndex !== null) { out.push({ side: p.side, price: p.price, index: p.sweptIndex, time: c[p.sweptIndex]!.time, kind: 'equal' }); seen.add(`${p.side}:${p.sweptIndex}`); }
  for (const s of swings) {
    for (let j = s.confirmedIndex + 1; j < Math.min(c.length, s.confirmedIndex + 1 + maxAge); j++) {
      const x = c[j]!; const through = s.type === 'high' ? x.high > s.price : x.low < s.price;
      if (!through) continue;
      const back = s.type === 'high' ? x.close < s.price : x.close > s.price;
      const key = `${s.type === 'high' ? 'highs' : 'lows'}:${j}`;
      if (back && !seen.has(key)) { seen.add(key); out.push({ side: s.type === 'high' ? 'highs' : 'lows', price: s.price, index: j, time: x.time, kind: 'swing' }); }
      break;
    }
  }
  return out.sort((a, b) => a.index - b.index);
}
