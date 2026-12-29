import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findEntries, JUDGE_SEES, judgeEntry, judgeFacts, type Candle, type JudgeModel } from '@bwenge/engine';
import { dice, grow, JUDGE, oneByOne, passed, train, type Case, type Grow, type Lesson } from './judgeLab.js';

const DAY = 86_400_000, small: Grow = { trees: 60, depth: 3, rate: 0.1, leaf: 40, calm: 20, weeks: 0.7, facts: 1 };
const lessons = (n: number, seed: number, real: boolean): Lesson[] => { const r = dice(seed); return Array.from({ length: n }, (_, k) => { const x = [r(), r(), r(), 5]; return { x, t: k * DAY, y: (real && x[0]! > 0.6 && x[1]! < 0.5 ? 1 : 0) + (r() - 0.5) * 2 }; }); };
const model = (l: Lesson[]): JudgeModel => ({ ...grow(l, small), take: 0 }), link = (m: JudgeModel, l: Lesson[]) => { const p = l.map((v) => judgeEntry(m, v.x)), a = p.reduce((s, v) => s + v, 0) / p.length, b = l.reduce((s, v) => s + v.y, 0) / l.length; let u = 0, v = 0, w = 0; l.forEach((z, k) => { u += (p[k]! - a) * (z.y - b); v += (p[k]! - a) ** 2; w += (z.y - b) ** 2; }); return u / Math.sqrt(v * w || 1); };
describe('the trees', () => {
  it('learn a real rule and hold it on lessons they never saw', () => { const m = model(lessons(3000, 1, true)); expect(link(m, lessons(2000, 2, true))).toBeGreaterThan(0.45); expect(judgeEntry(m, [0.9, 0.2, 0.5, 5])).toBeGreaterThan(0.7); expect(judgeEntry(m, [0.2, 0.2, 0.5, 5])).toBeLessThan(0.3); });
  it('find nothing where there is nothing', () => { expect(Math.abs(link(model(lessons(3000, 1, false)), lessons(2000, 2, false)))).toBeLessThan(0.08); });
  it('come out the same every time', () => { const l = lessons(800, 4, true); expect(grow(l, small)).toEqual(grow(l, small)); });
});
describe('the judge', () => {
  const r = dice(9); let p = 100; const c: Candle[] = Array.from({ length: 3000 }, (_, k) => { const open = p; p = Math.max(20, p + (r() - 0.5) * 2); return { time: Date.UTC(2023, 0, 1) + k * 3_600_000, open, close: p, high: Math.max(open, p) + r() * 0.5, low: Math.min(open, p) - r() * 0.5, volume: 10 + r() * 10 }; });
  const o = { hours: 1, group: 'crypto' as const, cost: () => 0.02 }, all = judgeFacts(c, findEntries(c), o);
  it('sees one number for each fact, and never a candle that comes later', () => { expect(all.length).toBeGreaterThan(300); for (const s of all) { expect(s.x).toHaveLength(JUDGE_SEES.length); expect(s.x.every(Number.isFinite)).toBe(true); } for (const end of [900, 1777, 2400]) { const now = c.slice(0, end); expect(judgeFacts(now, findEntries(now), o)).toEqual(all.filter((s) => s.entry.i < end)); } });
  const one = (t: number, id = 'BTCUSD', out = t + 10, p = 0.2, r = 1): Case => ({ t, out, id, p, r, raw: r, end: 'time', tf: 'H1', kind: 'jump', side: 'long', x: [t] });
  it('holds one trade at a time in each market and picks the best of a moment', () => { expect(oneByOne([one(0), one(0, 'BTCUSD', 20, 0.5), one(5), one(5, 'ETHUSD'), one(20), one(40, 'BTCUSD', 50, 0.05)], 0.1).map((v) => [v.t, v.id, v.p])).toEqual([[0, 'BTCUSD', 0.5], [5, 'ETHUSD', 0.2], [20, 'BTCUSD', 0.2]]); });
  it('learns only from trades that were over before the exam starts', () => { const cut = Date.UTC(2025, 0, 1), x = Array.from({ length: 400 }, (_, k) => ({ ...one(cut - (k + 1) * DAY / 2), r: k < 18 ? 1000 : 0 })); expect(train(x, cut, small).base).toBe(0); });
  it('passes only with enough trades and a gain larger than the doubt', () => { const w = (n: number, r: (k: number) => number) => Array.from({ length: n }, (_, k) => one(k * 7 * DAY, 'BTCUSD', 0, 1, r(k))); expect(passed(w(400, (k) => (k % 2 ? 1.5 : -1)))).toBe(true); expect(passed(w(400, (k) => (k % 2 ? 1.1 : -1)))).toBe(false); expect(passed(w(50, () => 1))).toBe(false); });
  it('has its trained file', () => { const m = JSON.parse(readFileSync(new URL('../brain/judge.json', import.meta.url), 'utf8')) as JudgeModel; expect([m.trees.length, m.take]).toEqual([JUDGE.grow.trees, JUDGE.take]); const v = all.map((s) => judgeEntry(m, s.x)); expect(v.every((x) => Number.isFinite(x) && Math.abs(x) < 2)).toBe(true); expect(new Set(v).size).toBeGreaterThan(50); });
});
