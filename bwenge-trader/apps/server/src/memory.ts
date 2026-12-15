import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { buildAllTimeframes } from '@bwenge/data';
import { DEFAULT_CONFIG, FEATURE_NAMES, TF_MS, atr as atrOf, featureVector, lastClosedIndex, sessionsAt, similarity, technicalRead, type Candle, type CandleSet, type Signal, type Timeframe } from '@bwenge/engine';
import type { BtReplayTrade } from './backtester.js';

/** One past signal: what the market looked like when it appeared (as numbers) and how it ended. */
export interface MemRecord { /** How much the model should count this row (default 1). The bot's own live results count more than old history. */ weight?: number; /** Where it came from: a rules-engine signal in the backtest, a hypothetical entry on a past candle, or a live signal that has finished. */ source?: 'backtest' | 'bar' | 'live'; /** Why: what the market looked like and what the rules saw. */ reason?: string; id: string; time: number; direction: 'long' | 'short'; strategy: 'zones' | 'swift'; session: string; outcome: string; /** Result in R after costs. */ r: number; won: boolean; entry: number; stop: number; target: number; vec: number[] }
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
  private records: MemRecord[] = []; private builtAt = 0; private building = false; private cache: { key: string; value: Evaluation } | null = null;
  /** `cost` is the market's typical spread in price units (gold 0.3, bitcoin 12), charged to every stored outcome. */
  constructor(private file: string, private cost = 0.3) {
    try { if (existsSync(file)) { const j = JSON.parse(readFileSync(file, 'utf8')) as { builtAt?: number; records?: MemRecord[] }; if (Array.isArray(j.records)) { this.records = j.records.filter((r) => Array.isArray(r.vec) && r.vec.length === FEATURE_NAMES.length); this.builtAt = j.builtAt ?? 0; } } } catch { this.records = []; }
  }
  size() { return this.records.length; } info() { const by: Record<string, number> = {}; for (const r of this.records) by[r.source ?? 'backtest'] = (by[r.source ?? 'backtest'] ?? 0) + 1; return { size: this.records.length, builtAt: this.builtAt, wins: this.records.filter((r) => r.won).length, building: this.building, bySource: by }; } all() { return [...this.records]; }
  private save() { try { mkdirSync(dirname(this.file), { recursive: true }); const tmp = `${this.file}.tmp`; writeFileSync(tmp, JSON.stringify({ builtAt: this.builtAt, records: this.records })); renameSync(tmp, this.file); } catch { /* memory only */ } }
  /** What the market looked like at one moment, from closed candles only: the measured read and its 31 numbers. */
  private stateAt(sets: CandleSet, time: number) {
    const slice: CandleSet = {};
    for (const tf of ['D1', 'H4', 'H1', 'M15'] as Timeframe[]) { const c = sets[tf]; if (!c) { return null; } const idx = lastClosedIndex(c, tf, time); if (idx < 59) { if (tf === 'M15' || tf === 'H1') return null; continue; } slice[tf] = c.slice(Math.max(0, idx - 299), idx + 1); }
    const read = technicalRead(slice, time); if (!read) return null; const sess = sessionsAt(time, DEFAULT_CONFIG.sessions);
    return { read, sess, session: sess.join('+') || 'off', vec: featureVector(read, sess).map((v) => Math.round(v * 1000) / 1000) };
  }
  private why(read: NonNullable<ReturnType<Memory['stateAt']>>['read'], dir: 'long' | 'short', price: number) { return `${dir === 'long' ? 'Buy' : 'Sell'} near ${price.toFixed(2)}: ${read.bias.label} bias (${read.bias.score}, confidence ${read.bias.confidence}), ${read.regime} market. ${read.bias.reasons.slice(0, 3).join('; ')}.`; }
  /** Replaces the memory with the trades of a backtest: for each one, the market as it was when the signal appeared (only candles that had closed). */
  async rebuild(m15: Candle[], trades: BtReplayTrade[], now = Date.now()): Promise<number> {
    if (this.building) return this.records.length; this.building = true;
    try {
      const sets = buildAllTimeframes(m15, 'M15') as CandleSet, out: MemRecord[] = []; let i = 0;
      for (const t of trades) {
        if (++i % 15 === 0) await new Promise<void>((ok) => setImmediate(ok));
        const time = t.in * 1000, st = this.stateAt(sets, time); if (!st) continue; const direction = t.dir === 1 ? 'long' as const : 'short' as const;
        out.push({ id: `${t.in}-${t.dir}`, source: 'backtest', reason: `${t.swift ? 'Swift' : 'Zones'} signal. ${this.why(st.read, direction, t.entry)}`, time, direction, strategy: t.swift ? 'swift' : 'zones', session: st.session, outcome: t.outcome, r: t.r, won: t.r > 0, entry: t.entry, stop: t.stop, target: t.target, vec: st.vec });
      }
      out.push(...this.records.filter((r) => r.source === 'live')); this.records = out; this.builtAt = now; this.cache = null; this.save(); return out.length;
    } finally { this.building = false; }
  }
  /**
   * Every possible buy and sell: on every `step`-th closed candle, a hypothetical buy AND sell with a stop 1.5 ATR away and a target 1.5R away, followed
   * through the next `horizon` candles (a stop touched in the same candle as the target counts as the stop). Costs are charged. Nothing here looks ahead of
   * the moment it describes: the numbers come from closed candles only, the outcome from the candles after. `since` adds only newer candles (a daily top-up).
   */
  async rebuildBars(m15: Candle[], o: { step?: number; horizon?: number; since?: number; keep?: boolean } = {}, now = Date.now()): Promise<number> {
    if (this.building) return this.records.length; this.building = true;
    try {
      const step = o.step ?? 4, horizon = o.horizon ?? 48, since = o.since ?? 0, sets = buildAllTimeframes(m15, 'M15') as CandleSet, c = sets.M15 ?? [], a = atrOf(c, 14), out: MemRecord[] = o.keep ? [...this.records] : []; let n = 0;
      for (let j = 200; j + horizon < c.length; j += step) {
        const closeT = c[j]!.time + TF_MS.M15; if (closeT <= since) continue; if (++n % 12 === 0) await new Promise<void>((ok) => setImmediate(ok));
        if (c[j + horizon]!.time - c[j]!.time > horizon * TF_MS.M15 * 1.5) continue; // the market closed inside the window
        const av = a[j]!; if (!Number.isFinite(av) || av <= 0) continue; const st = this.stateAt(sets, closeT); if (!st) continue; const entry = c[j]!.close, risk = av * 1.5;
        for (const dir of ['long', 'short'] as const) {
          const d = dir === 'long' ? 1 : -1, stop = entry - d * risk, target = entry + d * risk * 1.5; let outcome = 'timeout', r = 0, bars = horizon;
          for (let k = j + 1; k <= j + horizon; k++) { const hitStop = dir === 'long' ? c[k]!.low <= stop : c[k]!.high >= stop, hitTarget = dir === 'long' ? c[k]!.high >= target : c[k]!.low <= target; if (hitStop) { outcome = 'stop'; r = -1; bars = k - j; break; } if (hitTarget) { outcome = 'target'; r = 1.5; bars = k - j; break; } }
          if (outcome === 'timeout') r = Math.max(-1, Math.min(1.5, ((c[j + horizon]!.close - entry) * d) / risk)); r = Math.round((r - this.cost / risk) * 100) / 100;
          out.push({ id: `bar-${closeT}-${dir}`, source: 'bar', reason: `${this.why(st.read, dir, entry)} Then: ${outcome}${outcome === 'timeout' ? '' : ` after ${bars} candles`}.`, time: closeT, direction: dir, strategy: 'zones', session: st.session, outcome, r, won: r > 0, entry: Math.round(entry * 100) / 100, stop: Math.round(stop * 100) / 100, target: Math.round(target * 100) / 100, vec: st.vec });
        }
      }
      this.records = out.sort((x, y) => x.time - y.time); this.builtAt = now; this.cache = null; this.save(); return this.records.length;
    } finally { this.building = false; }
  }
  /** The newest closed candle's time that is in the memory (for a daily top-up). */
  latest() { return this.records.reduce((m, r) => Math.max(m, r.time), 0); }
  has(id: string) { return this.records.some((r) => r.id === id); }
  /** Adds one finished live signal (a win or a loss) with the market as it was when it appeared. Returns false if it was already stored or cannot be described. */
  addLive(sets: CandleSet, sig: Signal, now = Date.now()): boolean {
    const id = `live-${sig.id}`; if (this.has(id) || (sig.status !== 'hit_tp' && sig.status !== 'hit_sl')) return false;
    const st = this.stateAt(sets, sig.time); if (!st) return false; const direction = sig.direction === 'long' ? 'long' as const : 'short' as const, risk = Math.abs(sig.entryPrice - sig.stopLoss) || 1, tp = sig.takeProfits[0] ?? sig.entryPrice, r = sig.status === 'hit_tp' ? Math.round((Math.abs(tp - sig.entryPrice) / risk - this.cost / risk) * 100) / 100 : Math.round((-1 - this.cost / risk) * 100) / 100;
    this.records.push({ id, source: 'live', reason: `Live signal (${sig.reasons.slice(0, 3).join('; ') || 'rules engine'}). ${this.why(st.read, direction, sig.entryPrice)}`, time: sig.time, direction, strategy: sig.tags.includes('swift') ? 'swift' : 'zones', session: st.session, outcome: sig.status === 'hit_tp' ? 'target' : 'stop', r, won: r > 0, entry: sig.entryPrice, stop: sig.stopLoss, target: tp, vec: st.vec });
    this.builtAt = Math.max(this.builtAt, now); this.cache = null; this.save(); return true;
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
    const key = `${this.records.length}:${this.builtAt}:${k}`; if (this.cache?.key === key) return this.cache.value; const value = this.evaluateNow(k); this.cache = { key, value }; return value;
  }
  private evaluateNow(k: number): Evaluation {
    const sorted = [...this.records].sort((a, b) => a.time - b.time), cut = Math.floor(sorted.length * 0.7), train = sorted.slice(0, cut), testAll = sorted.slice(cut), test = testAll.length > 800 ? testAll.filter((_, i) => i % Math.ceil(testAll.length / 800) === 0) : testAll;
    if (test.length < 30 || train.length < 60) return { verdict: 'too_few', trainSize: train.length, testSize: test.length, topHalfAvgR: 0, bottomHalfAvgR: 0, correlation: 0, text: `Only ${test.length} setups to test on. Too few to say whether the memory helps.` };
    const scored = test.map((t) => { const nb = topK(train, t.vec, t.direction, k); return { score: nb.reduce((a, x) => a + x.m.r, 0) / Math.max(1, nb.length), r: t.r }; }).sort((a, b) => a.score - b.score), half = Math.floor(scored.length / 2);
    const avg = (xs: Array<{ r: number }>) => xs.reduce((a, x) => a + x.r, 0) / Math.max(1, xs.length), bottom = avg(scored.slice(0, half)), top = avg(scored.slice(half));
    const ms = scored.reduce((a, x) => a + x.score, 0) / scored.length, mr = scored.reduce((a, x) => a + x.r, 0) / scored.length; let sxy = 0, sxx = 0, syy = 0; for (const x of scored) { sxy += (x.score - ms) * (x.r - mr); sxx += (x.score - ms) ** 2; syy += (x.r - mr) ** 2; }
    const corr = sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0, helps = top - bottom >= 0.15 && corr > 0.05;
    return { verdict: helps ? 'helps' : 'no_edge', trainSize: train.length, testSize: test.length, topHalfAvgR: r2(top), bottomHalfAvgR: r2(bottom), correlation: r2(corr), text: helps ? `On ${test.length} newer setups it never saw, the ones it rated better averaged ${sgn(top)}${r2(top)}R and the ones it rated worse ${sgn(bottom)}${r2(bottom)}R. It helps, modestly.` : `On ${test.length} newer setups it never saw, the ones it rated better averaged ${sgn(top)}${r2(top)}R and the worse ones ${sgn(bottom)}${r2(bottom)}R. That is not a clear difference: treat the memory as context, not as a filter.` };
  }
  /** Every stored signal with its outcome and the numbers that describe the market at the time, as CSV (optionally only the winners). */
  csv(onlyWon = false): string {
    const head = ['id', 'source', 'time_utc', 'direction', 'strategy', 'session', 'outcome', 'r', 'won', 'entry', 'stop', 'target', 'reason', ...FEATURE_NAMES.map((n) => n.replace(/[,"]/g, ' '))];
    const rows = this.records.filter((r) => !onlyWon || r.won).sort((a, b) => a.time - b.time).map((r) => [r.id, r.source ?? 'backtest', new Date(r.time).toISOString(), r.direction, r.strategy, r.session, r.outcome, r.r, r.won ? 1 : 0, r.entry, r.stop, r.target, `"${(r.reason ?? '').replace(/"/g, "'")}"`, ...r.vec].join(','));
    return [head.join(','), ...rows].join('\n') + '\n';
  }
}
