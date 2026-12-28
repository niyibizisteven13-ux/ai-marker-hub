import { describe, expect, it } from 'vitest';
import type { Candle } from '../src/types.js';
import { CHART_PATTERNS, PatternScan, chartPatterns, type ChartPattern, type ChartPatternName } from '../src/chartPatterns.js';

/** A price path through the given heights, `n` candles a leg. It starts quiet, then makes the turn the first leg comes from. */
const path = (shape: number[], n = 14, own?: number[]): Candle[] => {
  const to = shape[1]! > shape[0]! ? 1 : -1, heights = [shape[0]! + 12 * to, ...shape], legs = own && [n, ...own];
  const p: number[] = Array.from({ length: 30 }, (_, i) => heights[0]! + (i % 2 ? 0.4 : -0.4)); for (let k = 1; k < heights.length; k++) { const m = legs?.[k - 1] ?? n; for (let j = 1; j <= m; j++) p.push(heights[k - 1]! + ((heights[k]! - heights[k - 1]!) * j) / m); }
  return p.map((close, i) => { const open = i ? p[i - 1]! : close; return { time: i * 900_000, open, close, high: Math.max(open, close) + 0.15, low: Math.min(open, close) - 0.15, volume: 1 } as Candle; });
};
const mirror = (c: Candle[]): Candle[] => c.map((x) => ({ ...x, open: 400 - x.open, close: 400 - x.close, high: 400 - x.low, low: 400 - x.high }));
const read = (c: Candle[]) => { const s = new PatternScan(), all: ChartPattern[] = []; for (const x of c) all.push(...s.push(x)); return all; };
const broke = (c: Candle[]) => read(c).filter((p) => p.stage === 'broke').map((p) => p.name);

// The bullish half of the sheet, as heights. The bearish half is the same, upside down.
const SHEET: Array<[ChartPatternName, ChartPatternName, Candle[]]> = [
  ['sym_triangle_bull', 'sym_triangle_bear', path([80, 120, 90, 112, 98, 122], 14, [24, 14, 14, 14, 14])],
  ['asc_triangle', 'desc_triangle', path([80, 120, 92, 120, 104, 130])],
  ['inv_head_shoulders', 'head_shoulders', path([140, 100, 120, 80, 120, 100, 135])],
  ['cup_handle', 'inv_cup_handle', path([90, 130, 112, 102, 98, 97, 98, 102, 112, 130, 121, 140], 10, [16, 8, 10, 12, 12, 12, 12, 10, 8, 10, 12])],
  ['falling_wedge', 'rising_wedge', path([110, 130, 98, 114, 92, 116])],
  ['rectangle_bull', 'rectangle_bear', path([80, 120, 95, 120, 95, 135])],
  ['flag_bull', 'flag_bear', path([60, 130, 120, 126, 116, 135], 8, [20, 7, 6, 7, 8])],
  ['pennant_bull', 'pennant_bear', path([60, 130, 112, 126, 116, 140], 8, [20, 9, 8, 8, 8])],
  ['double_bottom', 'double_top', path([150, 100, 120, 100, 130])],
  ['triple_bottom', 'triple_top', path([150, 100, 120, 100, 120, 100, 130])],
];
describe('the pattern sheet', () => {
  it('has all twenty', () => { expect(SHEET.flatMap(([a, b]) => [a, b]).sort()).toEqual([...CHART_PATTERNS].sort()); });
  for (const [bull, bear, c] of SHEET) {
    it(`reads ${bull} when price closes outside`, () => { expect(broke(c)).toContain(bull); });
    it(`and ${bear} upside down`, () => { expect(broke(mirror(c))).toContain(bear); });
  }
  it('says buy for the bullish ones and sell for the bearish ones', () => { for (const [bull, bear, c] of SHEET) { expect(read(c).find((p) => p.name === bull)!.side).toBe('long'); expect(read(mirror(c)).find((p) => p.name === bear)!.side).toBe('short'); } });
  it('a shape is forming before it breaks, and is gone after', () => { const c = SHEET[1]![2], all = read(c).filter((p) => p.name === 'asc_triangle' && p.points[0]!.price > 119 && p.height > 20); expect(all[0]!.stage).toBe('forming'); expect(all.filter((p) => p.stage === 'broke')).toHaveLength(1); expect(all.at(-1)!.stage).toBe('broke'); });
  it('price falling out of the bottom ends it without a break', () => { expect(broke(path([80, 120, 92, 120, 104, 60]))).not.toContain('asc_triangle'); });
  it('a straight run has none', () => { expect(read(path([100, 200], 80))).toEqual([]); });
  it('never looks ahead: what it says about a candle does not change when more follow', () => { const c = SHEET[0]![2], full: string[] = [], s = new PatternScan(); for (const x of c) full.push(JSON.stringify(s.push(x))); for (const n of [80, 95, 105]) { const t = new PatternScan(); let last = ''; for (const x of c.slice(0, n)) last = JSON.stringify(t.push(x)); expect(last).toBe(full[n - 1]); } });
  it('the last candle on its own', () => { const c = SHEET[8]![2], at = c.findIndex((_, i) => i > 60 && c[i]!.close > 121); expect(chartPatterns(c.slice(0, at + 1)).some((p) => p.name === 'double_bottom')).toBe(true); });
});
