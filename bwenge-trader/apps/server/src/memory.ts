import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { buildAllTimeframes } from '@bwenge/data';
import { DEFAULT_CONFIG, FEATURE_NAMES, featureVector, lastClosedIndex, sessionsAt, similarity, technicalRead, type Candle, type CandleSet, type Timeframe } from '@bwenge/engine';
import type { BtReplayTrade } from './backtester.js';

/** One past signal: what the market looked like when it appeared (as numbers) and how it ended. */
export interface MemRecord { id: string; time: number; direction: 'long' | 'short'; strategy: 'zones' | 'swift'; session: string; outcome: string; /** Result in R after costs. */ r: number; won: boolean; entry: number; stop: number; target: number; vec: number[] }
export interface Recall {
  direction: 'long' | 'short'; n: number; wins: number; winRate: number; avgR: number; meanSim: number; baseWinRate: number; baseAvgR: number; pool: number; reliable: boolean;
  examples: Array<{ time: number; strategy: string; session: string; outcome: string; r: number; sim: number }>; text: string;
}
export interface Evaluation { verdict: 'helps' | 'no_edge' | 'too_few'; trainSize: number; testSize: number; topHalfAvgR: number; bottomHalfAvgR: number; correlation: number; text: string }
const r2 = (n: number) => Math.round(n * 100) / 100, sgn = (n: number) => (n >= 0 ? '+' : '');
const day = (t: number) => new Date(t).toISOString().slice(0, 10);

function topK(pool: MemRecord[], vec: number[], dir: 'long' | 'short', k: number, skipId?: string) {
  return pool.filter((m) => m.direction === dir && m.id !== skipId).map((m) => ({ m, sim: similarity(vec, m.vec) })).sort((a, b) => b.sim - a.sim).slice(0, k);
}
const stats = (xs: MemRecord[]) => ({ winRate: xs.length ? xs.filter((x) => x.won).length / xs.length : 0, avgR: xs.length ? xs.reduce((a, x) => a + x.r, 0) / xs.length : 0 });

/**
 * The agent's memory of how similar situations ended. Every past signal of the last year of real history (the winners AND the losers) is stored with the numbers
 * that describe the market when it appeared. Asked about the situation now, it finds the most similar past ones and reports how they ended, next to the base rate.
 * It is evidence about the past, not a forecast, and a check against newer data says honestly whether it has helped.
 */
export class Memory {
  private records: MemRecord[] = []; private builtAt = 0; private building = false;
  constructor(private file: string) {
    try { if (existsSync(file)) { const j = JSON.parse(readFileSync(file, 'utf8')) as { builtAt?: number; records?: MemRecord[] }; if (Array.isArray(j.records)) { this.records = j.records.filter((r) => Array.isArray(r.vec) && r.vec.length === FEATURE_NAMES.length); this.builtAt = j.builtAt ?? 0; } } } catch { this.records = []; }
  }
  size() { return this.records.length; } info() { return { size: this.records.length, builtAt: this.builtAt, wins: this.records.filter((r) => r.won).length, building: this.building }; } all() { return [...this.records]; }
  private save() { try { mkdirSync(dirname(this.file), { recursive: true }); const tmp = `${this.file}.tmp`; writeFileSync(tmp, JSON.stringify({ builtAt: this.builtAt, records: this.records })); renameSync(tmp, this.file); } catch { /* memory only */ } }
  /** Replaces the memory with the trades of a backtest: for each one, the market as it was when the signal appeared (only candles that had closed). */
  async rebuild(m15: Candle[], trades: BtReplayTrade[], now = Date.now()): Promise<number> {
    if (this.building) return this.records.length; this.building = true;
    try {
      const sets = buildAllTimeframes(m15, 'M15') as CandleSet, tfs: Timeframe[] = ['D1', 'H4', 'H1', 'M15'], out: MemRecord[] = []; let i = 0;
      for (const t of trades) {
        if (++i % 15 === 0) await new Promise<void>((ok) => setImmediate(ok));
        const time = t.in * 1000, slice: CandleSet = {}; let enough = true;
        for (const tf of tfs) { const c = sets[tf]; if (!c) { enough = false; break; } const idx = lastClosedIndex(c, tf, time); if (idx < 59) { if (tf === 'M15' || tf === 'H1') enough = false; continue; } slice[tf] = c.slice(Math.max(0, idx - 299), idx + 1); }
        if (!enough) continue; const read = technicalRead(slice, time); if (!read) continue;
        out.push({ id: `${t.in}-${t.dir}`, time, direction: t.dir === 1 ? 'long' : 'short', strategy: t.swift ? 'swift' : 'zones', session: sessionsAt(time, DEFAULT_CONFIG.sessions).join('+') || 'off', outcome: t.outcome, r: t.r, won: t.r > 0, entry: t.entry, stop: t.stop, target: t.target, vec: featureVector(read, sessionsAt(time, DEFAULT_CONFIG.sessions)).map((v) => Math.round(v * 1000) / 1000) });
      }
      this.records = out; this.builtAt = now; this.save(); return out.length;
    } finally { this.building = false; }
  }
  /** The most similar past setups in the same direction, and how they ended. `pool` and `skipId` are for testing the memory on data it has not seen. */
  recall(vec: number[], direction: 'long' | 'short', k = 15, pool: MemRecord[] = this.records, skipId?: string): Recall {
    const same = pool.filter((m) => m.direction === direction), top = topK(pool, vec, direction, k, skipId), nb = top.map((x) => x.m), s = stats(nb), base = stats(same);
    const meanSim = top.length ? top.reduce((a, x) => a + x.sim, 0) / top.length : 0, reliable = nb.length >= 10 && meanSim >= 0.75;
    const examples = top.slice(0, 3).map((x) => ({ time: x.m.time, strategy: x.m.strategy, session: x.m.session, outcome: x.m.outcome, r: r2(x.m.r), sim: r2(x.sim) }));
    const label = direction === 'long' ? 'Buy' : 'Sell';
    const text = nb.length === 0 ? `${label}: no past setups to compare yet.` : `${label}: the ${nb.length} most similar past setups (similarity ${r2(meanSim)}): ${nb.filter((x) => x.won).length} won (${Math.round(s.winRate * 100)}%), average ${sgn(s.avgR)}${r2(s.avgR)}R. For comparison all ${same.length} ${direction === 'long' ? 'buy' : 'sell'} setups: ${Math.round(base.winRate * 100)}% won, average ${sgn(base.avgR)}${r2(base.avgR)}R. ${reliable ? 'Enough close matches to take notice.' : 'Weak evidence: few or loose matches.'} Examples: ${examples.map((e) => `${day(e.time)} ${e.strategy} ${e.session} ${e.outcome} ${sgn(e.r)}${e.r}R (sim ${e.sim})`).join('; ')}. This is how similar setups ended, not a forecast.`;
    return { direction, n: nb.length, wins: nb.filter((x) => x.won).length, winRate: r2(s.winRate), avgR: r2(s.avgR), meanSim: r2(meanSim), baseWinRate: r2(base.winRate), baseAvgR: r2(base.avgR), pool: same.length, reliable, examples, text };
  }
  /** Does the memory help? Uses only the oldest 70% to rate the newest 30%, then compares what the better-rated and the worse-rated setups really did. */
  evaluate(k = 15): Evaluation {
    const sorted = [...this.records].sort((a, b) => a.time - b.time), cut = Math.floor(sorted.length * 0.7), train = sorted.slice(0, cut), test = sorted.slice(cut);
    if (test.length < 30 || train.length < 60) return { verdict: 'too_few', trainSize: train.length, testSize: test.length, topHalfAvgR: 0, bottomHalfAvgR: 0, correlation: 0, text: `Only ${test.length} setups to test on. Too few to say whether the memory helps.` };
    const scored = test.map((t) => { const nb = topK(train, t.vec, t.direction, k); return { score: nb.reduce((a, x) => a + x.m.r, 0) / Math.max(1, nb.length), r: t.r }; }).sort((a, b) => a.score - b.score), half = Math.floor(scored.length / 2);
    const avg = (xs: Array<{ r: number }>) => xs.reduce((a, x) => a + x.r, 0) / Math.max(1, xs.length), bottom = avg(scored.slice(0, half)), top = avg(scored.slice(half));
    const ms = scored.reduce((a, x) => a + x.score, 0) / scored.length, mr = scored.reduce((a, x) => a + x.r, 0) / scored.length; let sxy = 0, sxx = 0, syy = 0; for (const x of scored) { sxy += (x.score - ms) * (x.r - mr); sxx += (x.score - ms) ** 2; syy += (x.r - mr) ** 2; }
    const corr = sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0, helps = top - bottom >= 0.15 && corr > 0.05;
    return { verdict: helps ? 'helps' : 'no_edge', trainSize: train.length, testSize: test.length, topHalfAvgR: r2(top), bottomHalfAvgR: r2(bottom), correlation: r2(corr), text: helps ? `On ${test.length} newer setups it never saw, the ones it rated better averaged ${sgn(top)}${r2(top)}R and the ones it rated worse ${sgn(bottom)}${r2(bottom)}R. It helps, modestly.` : `On ${test.length} newer setups it never saw, the ones it rated better averaged ${sgn(top)}${r2(top)}R and the worse ones ${sgn(bottom)}${r2(bottom)}R. That is not a clear difference: treat the memory as context, not as a filter.` };
  }
  /** Every stored signal with its outcome and the numbers that describe the market at the time, as CSV (optionally only the winners). */
  csv(onlyWon = false): string {
    const head = ['id', 'time_utc', 'direction', 'strategy', 'session', 'outcome', 'r', 'won', 'entry', 'stop', 'target', ...FEATURE_NAMES.map((n) => n.replace(/[,"]/g, ' '))];
    const rows = this.records.filter((r) => !onlyWon || r.won).sort((a, b) => a.time - b.time).map((r) => [r.id, new Date(r.time).toISOString(), r.direction, r.strategy, r.session, r.outcome, r.r, r.won ? 1 : 0, r.entry, r.stop, r.target, ...r.vec].join(','));
    return [head.join(','), ...rows].join('\n') + '\n';
  }
}
