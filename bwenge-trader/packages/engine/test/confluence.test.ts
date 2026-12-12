import { describe, expect, it } from 'vitest';
import { agrees, biasOf, confluence } from '../src/confluence.js';
import { fromPivots, mirror } from './helpers.js';

const T0 = Date.UTC(2026, 2, 10);
describe('multi-timeframe confluence', () => {
  const up = fromPivots([[0, 100], [8, 110], [14, 104], [24, 122], [30, 114], [42, 134], [48, 126], [60, 146], [64, 140], [70, 150]], T0, 'H1', 0.3);
  it('bias follows structure', () => { expect(biasOf(up)).toBe('up'); expect(biasOf(mirror(up, 125))).toBe('down'); });
  it('a flat range with no EMA edge is a range, and too little data is a range', () => {
    expect(biasOf(fromPivots([[0, 100], [5, 102], [10, 100], [15, 102], [20, 100], [25, 102], [30, 100]], T0, 'H1', 0.3))).toBe('range'); expect(biasOf(up.slice(0, 5))).toBe('range');
  });
  it('confluence reports each timeframe and takes the bias from the chosen one', () => {
    const r = confluence({ H1: up, H4: mirror(up, 125), M15: up }, 'H1'); expect(r.trends).toMatchObject({ H1: 'up', H4: 'down', M15: 'up' }); expect(r.bias).toBe('up');
    expect(confluence({ M15: up }, 'H1').bias).toBe('range');
  });
  it('agreement is directional', () => { expect(agrees('up', 'long')).toBe(true); expect(agrees('up', 'short')).toBe(false); expect(agrees('range', 'long')).toBe(false); expect(agrees('down', 'short')).toBe(true); });
});
