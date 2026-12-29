import { describe, expect, it } from 'vitest';
import { ENTRY_KINDS, ENTRY_RULES, findEntries, type Candle } from '../src/index.js';

/** A walk with quiet spells, trends and jumps, the same one every time. */
function walk(n: number, seed: number, ms = 900_000): Candle[] {
  let s = seed, price = 2000, drift = 0, size = 1; const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }, out: Candle[] = [];
  for (let i = 0; i < n; i++) { if (i % 60 === 0) { drift = (rnd() - 0.5) * 0.9; size = 0.4 + rnd() * 2; } const jump = rnd() < 0.006 ? (rnd() - 0.5) * 30 : 0, open = price, close = open + drift + (rnd() - 0.5) * 4 * size + jump; out.push({ time: 1_700_006_400_000 + i * ms, open, high: Math.max(open, close) + rnd() * size, low: Math.min(open, close) - rnd() * size, close }); price = close; } return out;
}
const c = walk(6000, 5), all = findEntries(c);

describe('the entry finder', () => {
  it('finds every kind, on both sides', () => { for (const k of Object.keys(ENTRY_KINDS)) for (const side of ['long', 'short']) expect(all.some((e) => e.kind === k && e.side === side), `${k} ${side}`).toBe(true); });
  it('never changes an entry because of later candles', () => { for (const end of [400, 1111, 2500, 2501, 2502, 4321]) expect(findEntries(c.slice(0, end))).toEqual(all.filter((e) => e.i < end)); });
  it('always has a stop on the losing side, one to three ATR away, and a target twice as far', () => {
    for (const e of all) { const s = e.side === 'long' ? 1 : -1, risk = (e.price - e.stop) * s; expect(risk).toBeGreaterThan(ENTRY_RULES.minStop * e.atr * 0.999); expect(risk).toBeLessThan(ENTRY_RULES.maxStop * e.atr * 1.001); expect((e.target - e.price) * s).toBeCloseTo(2 * risk, 6); }
  });
  it('enters at the close, and waits with an order only around a quiet range', () => { for (const e of all) { if (e.kind === 'squeeze') expect([e.how, e.side === 'long' ? e.price > c[e.i]!.close : e.price < c[e.i]!.close]).toEqual(['stop', true]); else expect([e.how, e.price]).toEqual(['now', c[e.i]!.close]); } });
  it('says nothing with too few candles or on a flat line', () => { expect(findEntries(c.slice(0, 200))).toEqual([]); expect(findEntries(c.slice(0, 500).map((x) => ({ ...x, open: 5, high: 5, low: 5, close: 5 })))).toEqual([]); });
});
