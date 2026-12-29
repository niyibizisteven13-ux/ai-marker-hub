import { describe, expect, it } from 'vitest';
import { CHANNEL, channelOf, channelPlan, channelStop } from '../src/channel.js';

const DAY = 86_400_000, days = (n: number, f = (i: number) => 100 + i) => Array.from({ length: n }, (_, i) => ({ time: i * DAY, open: f(i), close: f(i), high: f(i) + 2, low: f(i) - 2 }));
describe('the break of twenty days', () => {
  it('needs twenty days, and takes the edges from them', () => { expect(channelOf(days(19))).toBeNull(); expect(channelOf(days(25))).toEqual({ high: 126, low: 103, day: 4, under: 113, over: 126 }); });
  it('puts the stop two average days away and mirrors a sell', () => { const l = channelOf(days(25))!; expect(channelPlan(l, 'long')).toEqual({ direction: 'long', entry: 126, stop: 118, target: 126 + 8 * CHANNEL.pays }); expect(channelPlan(l, 'short')).toEqual({ direction: 'short', entry: 103, stop: 111, target: 103 - 8 * CHANNEL.pays }); });
  it('keeps the target of a wide sell above nothing', () => { const p = channelPlan({ high: 120, low: 100, day: 10, under: 105, over: 115 }, 'short'); expect(p.target).toBe(1); expect(p.stop).toBe(120); });
  it('only ever moves a stop towards the profit', () => { const l = channelOf(days(25))!; expect(channelStop(l, 'long', 100)).toBe(113); expect(channelStop(l, 'long', 120)).toBe(120); expect(channelStop(l, 'short', 140)).toBe(126); expect(channelStop(l, 'short', 110)).toBe(110); });
});
