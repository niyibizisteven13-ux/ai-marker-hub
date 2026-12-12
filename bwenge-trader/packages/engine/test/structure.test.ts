import { describe, expect, it } from 'vitest';
import { alternate, findSwings, labelSwings, structureBreaks, trendFromSwings, trendOf } from '../src/structure.js';
import { bars, fromPivots } from './helpers.js';

const T0 = Date.UTC(2026, 2, 10);
describe('market structure', () => {
  const up = fromPivots([[0, 100], [5, 110], [10, 104], [15, 118], [20, 111], [25, 125], [30, 120], [34, 122]], T0, 'M15', 0.2);

  it('finds fractal swings and only reports them once confirmed', () => {
    const s = findSwings(up, 2, 2);
    expect(s.filter((x) => x.type === 'high').map((x) => x.index)).toEqual([5, 15, 25]);
    expect(s.filter((x) => x.type === 'low').map((x) => x.index)).toEqual([10, 20, 30]);
    for (const x of s) expect(x.confirmedIndex).toBe(x.index + 2);
    // a swing at the very end cannot exist yet: nothing within `right` candles of the edge
    expect(findSwings(up.slice(0, 27), 2, 2).some((x) => x.index > 24)).toBe(false);
  });
  it('labels HH / HL and calls the trend up', () => {
    const l = labelSwings(alternate(findSwings(up, 2, 2)));
    expect(l.filter((x) => x.label).map((x) => x.label)).toEqual(['HH', 'HL', 'HH', 'HL']);
    expect(trendFromSwings(l)).toBe('up'); expect(trendOf(up, 2, 2)).toBe('up');
  });
  it('labels LH / LL and calls the trend down', () => {
    const down = fromPivots([[0, 125], [5, 115], [10, 121], [15, 105], [20, 112], [25, 95], [30, 103], [34, 100]], T0, 'M15', 0.2);
    const l = labelSwings(alternate(findSwings(down, 2, 2)));
    expect(trendFromSwings(l)).toBe('down'); expect(l.filter((x) => x.label).map((x) => x.label)).toContain('LL');
  });
  it('mixed swings are a range', () => {
    const r = fromPivots([[0, 100], [5, 110], [10, 102], [15, 108], [20, 100], [25, 109], [30, 104]], T0, 'M15', 0.2);
    expect(trendFromSwings(alternate(findSwings(r, 2, 2)))).toBe('range');
  });
  it('alternate keeps the more extreme of two highs in a row', () => {
    const a = alternate([{ index: 1, time: 0, price: 10, type: 'high', confirmedIndex: 3 }, { index: 4, time: 0, price: 12, type: 'high', confirmedIndex: 6 }, { index: 7, time: 0, price: 5, type: 'low', confirmedIndex: 9 }]);
    expect(a.map((x) => x.price)).toEqual([12, 5]);
  });
  it('reports BOS in the direction of the trend and CHoCH against it', () => {
    const path = fromPivots([[0, 100], [6, 112], [12, 104], [18, 120], [24, 108], [30, 98], [36, 104]], T0, 'M15', 0.2);
    const sw = alternate(findSwings(path, 2, 2)); const { breaks, trend } = structureBreaks(path, sw);
    expect(breaks.map((b) => `${b.kind}:${b.direction}`)).toEqual(['BOS:up', 'CHoCH:down']);
    expect(trend).toBe('down');
    for (const b of breaks) { expect(b.breakIndex).toBeGreaterThan(b.swingIndex); expect(path[b.breakIndex]!.close * (b.direction === 'up' ? 1 : -1)).toBeGreaterThan(b.level * (b.direction === 'up' ? 1 : -1)); }
  });
  it('a break uses only swings confirmed before it (no lookahead)', () => {
    const path = fromPivots([[0, 100], [6, 112], [12, 104], [18, 120], [24, 108]], T0, 'M15', 0.2);
    const sw = alternate(findSwings(path, 2, 2)); const { breaks } = structureBreaks(path, sw);
    const swingConfirm = new Map(sw.map((s) => [s.index, s.confirmedIndex]));
    for (const b of breaks) expect(swingConfirm.get(b.swingIndex)!).toBeLessThanOrEqual(b.breakIndex);
  });
  it('too little data is a range', () => expect(trendOf(bars([[1, 2, 0, 1]]))).toBe('range'));
});
