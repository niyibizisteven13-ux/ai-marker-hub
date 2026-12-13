import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildAllTimeframes, generateSyntheticGold } from '@bwenge/data';
import { FEATURE_DIM } from '@bwenge/engine';
import { computeBacktest } from './backtester.js';
import { Memory, type MemRecord } from './memory.js';
import type { Signal } from '@bwenge/engine';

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
    expect(all).toHaveLength(11); expect(won).toHaveLength(6); expect(all[0]).toContain('H1 trend'); expect(all[0]!.split(',')).toHaveLength(13 + FEATURE_DIM); expect(all[0]).toContain('reason'); expect(won.slice(1).every((l) => l.split(',')[8] === '1')).toBe(true); rmSync(d, { recursive: true, force: true });
  });
  describe('every possible buy and sell', () => {
    const m15 = buildAllTimeframes(generateSyntheticGold({ days: 60, seed: 9 }), 'M5').M15!;
    it('stores a buy AND a sell for each sampled candle, with the reason and what happened next, and charges costs', async () => {
      const d = dir(), m = new Memory(join(d, 'b.json')), n = await m.rebuildBars(m15, { step: 8 }); expect(n).toBeGreaterThan(100); const all = m.all();
      expect(all.filter((r) => r.direction === 'long').length).toBe(all.filter((r) => r.direction === 'short').length); expect(all.every((r) => r.source === 'bar' && r.vec.length === FEATURE_DIM && /Buy|Sell/.test(r.reason!) && /Then: /.test(r.reason!))).toBe(true);
      expect(new Set(all.map((r) => r.outcome))).toEqual(new Set(['target', 'stop', 'timeout'])); const tgt = all.find((r) => r.outcome === 'target')!, stp = all.find((r) => r.outcome === 'stop')!; expect(tgt.r).toBeLessThan(1.5); expect(tgt.r).toBeGreaterThan(1.3); expect(stp.r).toBeLessThan(-1);
      const mid = all.find((r) => r.direction === 'long')!, twin = all.find((r) => r.time === mid.time && r.direction === 'short')!; expect(twin.stop).toBeGreaterThan(twin.entry); expect(mid.stop).toBeLessThan(mid.entry); expect(m.info().bySource).toEqual({ bar: n }); rmSync(d, { recursive: true, force: true });
    });
    it('charges each market its own spread: a wider-spread market (bitcoin) scores the same moves lower', async () => {
      const d = dir(), gold = new Memory(join(d, 'g.json'), 0.3), btc = new Memory(join(d, 'b.json'), 12); await gold.rebuildBars(m15, { step: 16 }); await btc.rebuildBars(m15, { step: 16 });
      const g = gold.all(), b = btc.all(); expect(b.length).toBe(g.length); const same = g.find((x) => x.outcome === 'target')!, twin = b.find((x) => x.id === same.id)!; expect(twin.r).toBeLessThan(same.r - 0.3); expect(b.filter((x) => x.won).length).toBeLessThan(g.filter((x) => x.won).length); rmSync(d, { recursive: true, force: true });
    });
    it('never looks ahead: cutting the candles after a moment leaves every earlier vector exactly the same', async () => {
      const d = dir(), full = new Memory(join(d, 'f.json')), cut = new Memory(join(d, 'c.json')); await full.rebuildBars(m15, { step: 8 }); const cutAt = m15[Math.floor(m15.length * 0.7)]!.time; await cut.rebuildBars(m15.filter((c) => c.time < cutAt), { step: 8 });
      const a = full.all(), b = cut.all(); expect(b.length).toBeGreaterThan(50); for (const r of b) { const same = a.find((x) => x.id === r.id)!; expect(same.vec).toEqual(r.vec); } rmSync(d, { recursive: true, force: true });
    });
    it('tops up with only the newer candles and keeps what it had', async () => {
      const d = dir(), m = new Memory(join(d, 't.json')), half = m15.slice(0, Math.floor(m15.length * 0.6)); const n1 = await m.rebuildBars(half, { step: 8 }); const last = m.latest(); const n2 = await m.rebuildBars(m15, { step: 8, since: last, keep: true });
      expect(n2).toBeGreaterThan(n1); expect(new Set(m.all().map((r) => r.id)).size).toBe(n2); rmSync(d, { recursive: true, force: true });
    });
    it('adds a finished live signal once, with its reason, and ignores one that is still open', async () => {
      const d = dir(), m = new Memory(join(d, 'l.json')), sets = buildAllTimeframes(m15, 'M15'), t = m15[m15.length - 40]!.time;
      const sig = (status: Signal['status']): Signal => ({ id: 'abc', symbol: 'XAUUSD', timeframe: 'M15', time: t, direction: 'long', entryPrice: 2400, stopLoss: 2394, takeProfits: [2412], riskReward: 2, confidence: 70, reasons: ['Demand zone retest', 'Pin bar'], tags: [], invalidationLevel: 2392, expiresAt: t + 1e7, status });
      expect(m.addLive(sets, sig('triggered'))).toBe(false); expect(m.addLive(sets, sig('hit_tp'))).toBe(true); expect(m.addLive(sets, sig('hit_tp'))).toBe(false);
      const r = m.all()[0]!; expect(r).toMatchObject({ source: 'live', outcome: 'target', won: true }); expect(r.reason).toContain('Demand zone retest'); expect(r.r).toBeGreaterThan(1.9); expect(new Memory(join(d, 'l.json')).size()).toBe(1);
      const loss = new Memory(join(d, 'l2.json')); loss.addLive(sets, sig('hit_sl')); expect(loss.all()[0]!.r).toBeLessThan(-1); rmSync(d, { recursive: true, force: true });
    });
  });
});
