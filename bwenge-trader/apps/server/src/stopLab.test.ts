import { describe, expect, it } from 'vitest'; import { pack, replay, score } from './stopLab.js'; import { SLOW } from './breakout.js';
const FIVE = 300_000, start = Date.UTC(2025, 0, 6), rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
const walk = Array.from({ length: 40_000 }).reduce<{ time: number; open: number; high: number; low: number; close: number; volume: number }[]>((a, _, i) => { const open = a.at(-1)?.close ?? 60_000, close = open + (rnd() - 0.5) * 120; a.push({ time: start + i * FIVE, open, high: Math.max(open, close) + rnd() * 30, low: Math.min(open, close) - rnd() * 30, close, volume: 1 }); return a; }, []);
describe('the replay of buy stops and sell stops', () => {
  it('packs small candles into big ones', () => { const h = pack(walk.slice(0, 48), 4 * 3_600_000); expect(h).toHaveLength(1); expect(h[0]).toMatchObject({ open: walk[0]!.open, close: walk[47]!.close, high: Math.max(...walk.slice(0, 48).map((x) => x.high)) }); });
  it('one trade at a time, never better than the target or much worse than the stop, and the costs are counted', () => {
    const t = replay('BTCUSD', walk, { name: 'x', cfg: { tf: 'H1', minutes: 480, maxSpread: { XAUUSD: 99, BTCUSD: 999 } } }); expect(t.length).toBeGreaterThan(5); expect(t.every((x) => x.r <= 2 && x.r > -2 && x.costR > 0)).toBe(true); expect(t.every((x, i) => !i || x.at > t[i - 1]!.at)).toBe(true); expect(score(t)).toMatchObject({ n: t.length });
  });
  it('reads no candle from the future: cutting the end off changes no earlier trade', () => {
    const rule = { name: 'slow', cfg: { ...SLOW, maxSpread: { XAUUSD: 99, BTCUSD: 999 } } }, all = replay('BTCUSD', walk, rule), cut = replay('BTCUSD', walk.slice(0, 30_000), rule); expect(all.slice(0, cut.length)).toEqual(cut);
  });
});
