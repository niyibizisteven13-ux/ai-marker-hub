import { describe, expect, it } from 'vitest';
import { findFvgs, findLiquidityPools, findOrderBlocks, findSweeps } from '../src/smc.js';
import type { Swing } from '../src/structure.js';
import { bars } from './helpers.js';

type Row = [number, number, number, number];
const sw = (index: number, price: number, type: 'high' | 'low'): Swing => ({ index, time: index, price, type, confirmedIndex: index + 3 });

describe('fair value gaps', () => {
  const base: Row[] = [[99, 100, 98, 99.5], [99.5, 103, 99.4, 102.8], [102.8, 104, 102, 103.5]]; // gap 100 to 102
  it('finds a bullish gap between candle 1 high and candle 3 low', () => {
    const g = findFvgs(bars(base), 0.5); expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ side: 'bull', low: 100, high: 102, index: 2, filled: 0 });
  });
  it('finds a bearish gap', () => {
    const g = findFvgs(bars([[104, 105, 102, 102.5], [102.5, 102.6, 99, 99.5], [99.5, 100, 98, 98.5]]), 0.5); expect(g[0]).toMatchObject({ side: 'bear', low: 100, high: 102 });
  });
  it('ignores gaps smaller than the minimum and overlapping candles', () => {
    expect(findFvgs(bars(base), 3)).toHaveLength(0);
    expect(findFvgs(bars([[99, 101, 98, 100], [100, 102, 99, 101], [101, 103, 100, 102]]), 0.1)).toHaveLength(0);
  });
  it('tracks partial and full fill', () => {
    expect(findFvgs(bars([...base, [103.5, 104, 101.2, 103]]), 0.5)[0]!.filled).toBe(1);
    expect(findFvgs(bars([...base, [103.5, 104, 99.5, 100]]), 0.5)[0]!.filled).toBe(2);
  });
});

describe('order blocks', () => {
  const rows: Row[] = [[100, 101, 99.5, 100.8], [100.8, 101, 98.5, 99], [99, 99.2, 96, 96.5], [96.5, 98.5, 96.4, 98.2], [98.2, 101, 98, 100.9], [100.9, 106, 100.5, 105.5]];
  const brk = { kind: 'BOS' as const, direction: 'up' as const, level: 101, swingIndex: 0, swingTime: 0, breakIndex: 5, breakTime: 5 };
  it('picks the lowest bearish candle in the leg that broke structure', () => {
    const o = findOrderBlocks(bars(rows), [brk]); expect(o).toHaveLength(1);
    expect(o[0]).toMatchObject({ side: 'bull', index: 2, high: 99.2, low: 96, mitigated: false, touches: 0 });
  });
  it('is mitigated when a later candle closes through it, and counts revisits', () => {
    expect(findOrderBlocks(bars([...rows, [105.5, 105.6, 95, 95.5]]), [brk])[0]!.mitigated).toBe(true);
    expect(findOrderBlocks(bars([...rows, [105.5, 105.6, 98.5, 100]]), [brk])[0]!.touches).toBe(1);
  });
  it('mirrors for a downward break', () => {
    const down: Row[] = [[100, 100.5, 99, 99.2], [99.2, 101.5, 99, 101], [101, 104, 100.8, 103.5], [103.5, 103.6, 101.5, 101.8], [101.8, 102, 99, 99.1], [99.1, 99.5, 94, 94.5]];
    const o = findOrderBlocks(bars(down), [{ ...brk, direction: 'down' }]); expect(o[0]).toMatchObject({ side: 'bear', index: 2 });
  });
});

describe('liquidity pools and sweeps', () => {
  const rows: Row[] = Array.from({ length: 30 }, (_, i) => [105 + (i % 3) * 0.1, 106 + (i % 2) * 0.2, 104, 105.3] as Row);
  const swings = [sw(5, 110.0, 'high'), sw(12, 110.05, 'high'), sw(20, 100, 'low'), sw(24, 90, 'high')];
  it('groups swing highs within the tolerance into a pool at the highest price', () => {
    const p = findLiquidityPools(bars(rows), swings, 0.1); expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ side: 'highs', count: 2, price: 110.05, sweptIndex: null });
  });
  it('does not pool highs that are too far apart', () => expect(findLiquidityPools(bars(rows), swings, 0.01)).toHaveLength(0));
  it('marks a pool swept when a candle wicks above and closes back below', () => {
    const r = rows.map((x) => [...x] as Row); r[25] = [108, 111.5, 107.5, 109];
    const p = findLiquidityPools(bars(r), swings, 0.1); expect(p[0]!.sweptIndex).toBe(25);
    const s = findSweeps(bars(r), swings, p); expect(s.find((x) => x.kind === 'equal')).toMatchObject({ side: 'highs', index: 25 });
  });
  it('a close above the pool is a break, not a sweep', () => {
    const r = rows.map((x) => [...x] as Row); r[25] = [108, 112, 107.5, 111.5];
    expect(findLiquidityPools(bars(r), swings, 0.1)[0]!.sweptIndex).toBeNull();
  });
  it('finds a sweep of a single swing low (wick below, close back above)', () => {
    const r = rows.map((x) => [...x] as Row); r[26] = [103, 104, 98.5, 102];
    const s = findSweeps(bars(r), swings, []); expect(s.find((x) => x.side === 'lows')).toMatchObject({ index: 26, kind: 'swing', price: 100 });
  });
});
