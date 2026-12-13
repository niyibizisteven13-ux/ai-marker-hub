import { describe, expect, it } from 'vitest';
import { Predictor } from './predict.js';
import type { MemRecord } from './memory.js';

let seed = 11; const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const make = (n: number, signal: boolean): MemRecord[] => Array.from({ length: n * 2 }, (_, i) => {
  const dir = i % 2 ? 'short' as const : 'long' as const, vec = Array.from({ length: 31 }, () => rnd() * 2 - 1), good = signal ? (dir === 'long' ? vec[0]! > 0.2 : vec[1]! < -0.2) : rnd() < 0.4, p = signal ? (good ? 0.75 : 0.25) : 0.4, win = rnd() < p;
  return { id: `r${i}`, time: 1e12 + i * 3.6e6, direction: dir, strategy: 'zones', session: 'london', outcome: win ? 'target' : 'stop', r: win ? 1.5 : -1, won: win, entry: 2400, stop: 2390, target: 2415, vec };
});
describe('outlook model', () => {
  it('learns a real pattern, judged on newer moments it never saw, and leans the right way', () => {
    const p = new Predictor(); p.fit(make(3000, true), 'a'); expect(p.ready()).toBe(true); const hi = Array.from({ length: 31 }, () => 0); hi[0] = 0.9; hi[1] = 0.9; const o = p.predict(hi)!;
    expect(o.quality.buy.verdict).toBe('useful'); expect(o.quality.buy.auc).toBeGreaterThan(0.65); expect(o.buy.chance).toBeGreaterThan(0.55); expect(o.sell.chance).toBeLessThan(o.buy.chance); expect(o.lean).toBe('buy'); expect(o.buy.expectedR).toBeGreaterThan(0.2);
    const lo = hi.map(() => 0); lo[0] = -0.9; lo[1] = -0.9; expect(p.predict(lo)!.lean).toBe('sell');
  });
  it('says it is weak and leans nowhere when the history has no pattern', () => {
    const p = new Predictor(); p.fit(make(3000, false), 'b'); const o = p.predict(Array.from({ length: 31 }, () => 0.3))!; expect(o.quality.buy.verdict).toBe('weak'); expect(o.quality.buy.auc).toBeLessThan(0.56); expect(o.lean).toBe('none'); expect(o.buy.chance).toBeGreaterThan(0.3); expect(o.buy.chance).toBeLessThan(0.5);
  });
  it('is not ready with too little history, and does not refit for the same key', () => {
    const p = new Predictor(); p.fit(make(20, true), 'c'); expect(p.ready()).toBe(false); expect(p.predict(Array(31).fill(0))).toBeNull();
    const q = new Predictor(); q.fit(make(400, true), 'd'); const before = q.predict(Array(31).fill(0.1))!; q.fit(make(400, false), 'd'); expect(q.predict(Array(31).fill(0.1))).toEqual(before);
  });
});
