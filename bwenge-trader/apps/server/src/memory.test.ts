import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildAllTimeframes, generateSyntheticGold } from '@bwenge/data';
import { FEATURE_DIM } from '@bwenge/engine';
import { computeBacktest } from './backtester.js';
import { Memory, type MemRecord } from './memory.js';

const dir = () => mkdtempSync(join(tmpdir(), 'mem-'));
function rec(i: number, over: Partial<MemRecord> = {}): MemRecord {
  const vec = Array.from({ length: FEATURE_DIM }, (_, k) => Math.sin(i * 0.37 + k)); const r = over.r ?? (i % 2 ? 1.5 : -1);
  return { id: `r${i}`, time: 1_700_000_000_000 + i * 3_600_000, direction: 'long', strategy: 'zones', session: 'london', outcome: r > 0 ? 'target' : 'stop', r, won: r > 0, entry: 2400, stop: 2395, target: 2410, vec, ...over };
}
const withMem = (recs: MemRecord[]) => { const d = dir(), m = new Memory(join(d, 'm.json')); (m as any).records = recs; return { m, d }; };

describe('signal memory', () => {
  it('builds from a real backtest: every trade (winners and losers) gets a vector, and it survives a restart', async () => {
    const d = dir(); const m15 = buildAllTimeframes(generateSyntheticGold({ days: 200, seed: 5 }), 'M5').M15!;
    const s = computeBacktest(m15, { days: 180, strategies: 'both', exit: 'managed' }); expect(s.replay.length).toBeGreaterThan(5);
    const m = new Memory(join(d, 'm.json')), n = await m.rebuild(m15, s.replay, 1234); expect(n).toBeGreaterThan(0); expect(n).toBeLessThanOrEqual(s.replay.length);
    const all = m.all(); expect(all.every((r) => r.vec.length === FEATURE_DIM)).toBe(true); expect(all.some((r) => !r.won) && all.some((r) => r.won)).toBe(true);
    const again = new Memory(join(d, 'm.json')); expect(again.size()).toBe(n); expect(again.info().builtAt).toBe(1234); rmSync(d, { recursive: true, force: true });
  });
  it('recalls only the same direction, most similar first, and reports the base rate next to it', () => {
    const recs = [...Array.from({ length: 40 }, (_, i) => rec(i)), rec(100, { direction: 'short', r: 2 })]; const { m, d } = withMem(recs);
    const q = recs[4]!.vec, r = m.recall(q, 'long', 10); expect(r.n).toBe(10); expect(r.pool).toBe(40); expect(r.examples[0]!.sim).toBe(1); expect(r.text).toContain('not a forecast'); expect(r.baseWinRate).toBeCloseTo(0.5, 1);
    expect(m.recall(q, 'short', 10).n).toBe(1); expect(m.recall(q, 'long', 100, recs, 'r4').n).toBe(39);
    expect(new Memory(join(d, 'none.json')).recall(q, 'long').text).toContain('no past setups'); rmSync(d, { recursive: true, force: true });
  });
  it('says it helps only when similar setups really behave alike on newer data, and not for random labels', () => {
    // Clustered: two kinds of market; kind A always wins, kind B always loses.
    const kind = (i: number) => (i % 2 ? 1 : 0), mk = (i: number, label: (i: number) => number) => rec(i, { vec: Array.from({ length: FEATURE_DIM }, (_, k) => (kind(i) ? 1 : -1) * (k % 2 ? 1 : 0.5) + Math.sin(i * 7 + k) * 0.05), r: label(i) });
    const clustered = withMem(Array.from({ length: 300 }, (_, i) => mk(i, (j) => (kind(j) ? 1.5 : -1)))); const good = clustered.m.evaluate(); expect(good.verdict).toBe('helps'); expect(good.topHalfAvgR).toBeGreaterThan(good.bottomHalfAvgR + 1);
    let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
    const random = withMem(Array.from({ length: 300 }, (_, i) => mk(i, () => (rnd() < 0.5 ? 1.5 : -1)))); expect(random.m.evaluate().verdict).toBe('no_edge');
    expect(withMem(Array.from({ length: 20 }, (_, i) => rec(i))).m.evaluate().verdict).toBe('too_few'); for (const x of [clustered, random]) rmSync(x.d, { recursive: true, force: true });
  });
  it('exports every stored signal, or only the winners, with the numbers that describe the market', () => {
    const { m, d } = withMem(Array.from({ length: 10 }, (_, i) => rec(i))); const all = m.csv().trim().split('\n'), won = m.csv(true).trim().split('\n');
    expect(all).toHaveLength(11); expect(won).toHaveLength(6); expect(all[0]).toContain('H1 trend'); expect(all[0]!.split(',')).toHaveLength(11 + FEATURE_DIM); expect(won.slice(1).every((l) => l.split(',')[7] === '1')).toBe(true); rmSync(d, { recursive: true, force: true });
  });
});
