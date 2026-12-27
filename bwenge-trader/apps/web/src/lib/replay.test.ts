import { describe, expect, it } from 'vitest';
import { formingCandle, place, snapshot, track, type Bar, type ReplayTrade } from './replay.js';

const up: Bar = [100, 10, 14, 8, 13], down: Bar = [100, 10, 14, 8, 9];
describe('candle forming', () => {
  it('starts as a dot at the open and ends as the real candle', () => {
    expect(formingCandle(up, 0)).toEqual({ time: 100, open: 10, high: 10, low: 10, close: 10 }); expect(formingCandle(up, 1)).toEqual({ time: 100, open: 10, high: 14, low: 8, close: 13 });
  });
  it('an up candle dips to its low first, a down candle rises to its high first', () => {
    const u = formingCandle(up, 0.2), d = formingCandle(down, 0.2); expect(u.low).toBeLessThan(10); expect(u.high).toBe(10); expect(d.high).toBeGreaterThan(10); expect(d.low).toBe(10);
  });
  it('never shows a high below the low, and the wicks only grow', () => {
    let hi = 0, lo = 99; for (let k = 0; k <= 1.0001; k += 0.05) { const c = formingCandle(up, k); expect(c.high).toBeGreaterThanOrEqual(c.low); expect(c.high).toBeGreaterThanOrEqual(hi); expect(c.low).toBeLessThanOrEqual(lo); hi = c.high; lo = c.low; expect(c.close).toBeLessThanOrEqual(c.high); expect(c.close).toBeGreaterThanOrEqual(c.low); }
  });
});
describe('replay state', () => {
  const bars: Bar[] = Array.from({ length: 20 }, (_, i) => [i * 900, 100, 101, 99, 100]);
  const T = (inI: number, outI: number, r: number, eq: number): ReplayTrade => ({ in: inI * 900, out: outI * 900, dir: 1, entry: 100, exit: 100 + r, stop: 99, target: 102, r, eq, outcome: r > 0 ? 'tp' : 'sl', swift: false });
  const placed = place([T(10, 12, -1, 9900), T(2, 4, 1.5, 10150), T(30, 31, 1, 1)], bars);
  it('orders trades, places them on the candles and drops the ones outside the window', () => { expect(placed.map((p) => p.inPos)).toEqual([2, 10]); expect(placed[0]!.outPos).toBe(4.5); });
  it('counts only what has finished, and shows the open trade with its floating result', () => {
    const a = snapshot(placed, 3, 100.5, 10000); expect(a.closed.length).toBe(0); expect(a.open).toBe(placed[0]); expect(a.floatingR).toBeCloseTo(0.5); expect(a.equity).toBe(10000);
    const b = snapshot(placed, 5, 100, 10000); expect(b.closed.length).toBe(1); expect(b.wins).toBe(1); expect(b.sumR).toBe(1.5); expect(b.equity).toBe(10150); expect(b.open).toBeNull();
    const c = snapshot(placed, 19, 100, 10000); expect(c.closed.length).toBe(2); expect(c.wins).toBe(1); expect(c.sumR).toBeCloseTo(0.5); expect(c.equity).toBe(9900);
  });
  it('going back in time gives the earlier picture again', () => { expect(snapshot(placed, 19, 100, 1).closed.length).toBe(2); expect(snapshot(placed, 1, 100, 10000).closed.length).toBe(0); });
  it('the line under the chart starts at the balance and steps where each trade closes', () => {
    const t = track(placed, 0, 100, 10000); expect(t.pts.length).toBe(placed.length + 1); expect(t.pts[0]).toEqual({ pos: 0, y: t.base }); expect(t.pts[1]!.pos).toBe(placed[0]!.outPos); expect(t.pts[1]!.y).toBeLessThan(t.base); for (const p of t.pts) { expect(p.y).toBeGreaterThanOrEqual(4); expect(p.y).toBeLessThanOrEqual(30); }
    expect(track([], 0, 10, 10000).pts).toEqual([{ pos: 0, y: 30 }]);
  });
});
