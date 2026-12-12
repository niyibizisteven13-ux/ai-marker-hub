import { describe, expect, it } from 'vitest';
import { newsBlock, recurringNfp, spreadProblem } from '../src/filters.js';

describe('filters', () => {
  const ev = { time: Date.UTC(2026, 2, 6, 13, 30), title: 'NFP', impact: 'high' as const };
  it('blocks inside the news window, not outside, and ignores low impact', () => {
    expect(newsBlock(ev.time - 29 * 60_000, [ev], 30, 30)).toBe(ev);
    expect(newsBlock(ev.time + 30 * 60_000, [ev], 30, 30)).toBe(ev);
    expect(newsBlock(ev.time - 31 * 60_000, [ev], 30, 30)).toBeNull();
    expect(newsBlock(ev.time + 31 * 60_000, [ev], 30, 30)).toBeNull();
    expect(newsBlock(ev.time, [{ ...ev, impact: 'low' }], 30, 30)).toBeNull();
  });
  it('flags an abnormal spread, either absolute or relative to the risk, and passes an unknown one', () => {
    expect(spreadProblem(1.2, 5, 0.6, 0.15)).toMatch(/above/); expect(spreadProblem(0.5, 2, 0.6, 0.15)).toMatch(/risk/);
    expect(spreadProblem(0.3, 5, 0.6, 0.15)).toBeNull(); expect(spreadProblem(undefined, 5, 0.6, 0.15)).toBeNull();
  });
  it('lists the first-Friday jobs report at 13:30 UTC', () => {
    const e = recurringNfp(Date.UTC(2026, 0, 1), Date.UTC(2026, 5, 30)); expect(e).toHaveLength(6);
    for (const x of e) { const d = new Date(x.time); expect(d.getUTCDay()).toBe(5); expect(d.getUTCDate()).toBeLessThanOrEqual(7); expect(d.getUTCHours()).toBe(13); expect(d.getUTCMinutes()).toBe(30); }
  });
});
