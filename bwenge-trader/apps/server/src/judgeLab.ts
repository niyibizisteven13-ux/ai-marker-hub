import { writeFileSync } from 'node:fs';
import { findEntries, judgeEntry, judgeFacts, TF_MS, type JudgeModel, type Tree } from '@bwenge/engine';
import { candlesOf, costOf, CUT, fileOf, play, readRows, sum, type Played } from './entryLab.js';
import { pack } from './stopLab.js';

/** Grows many small trees, each on what the ones before got wrong. Whole weeks are left out of each tree by chance, because trades of one week move together. */
export interface Grow { trees: number; depth: number; rate: number; leaf: number; calm: number; weeks: number; facts: number; seed?: number }
export interface Lesson { x: number[]; y: number; t: number }
const BINS = 32, WEEK = 7 * 86_400_000;
export const dice = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export function grow(rows: Lesson[], g: Grow): { base: number; rate: number; trees: Tree[] } {
  const n = rows.length, F = rows[0]!.x.length, rnd = dice(g.seed ?? 7), base = rows.reduce((a, r) => a + r.y, 0) / n, left = Float64Array.from(rows, (r) => r.y - base), week = rows.map((r) => Math.floor(r.t / WEEK));
  const cuts = Array.from({ length: F }, (_, f) => { const v = Float64Array.from({ length: Math.min(n, 20_000) }, (_, k) => rows[Math.floor((k * n) / Math.min(n, 20_000))]!.x[f]!).sort(); return [...new Set(Array.from({ length: BINS - 1 }, (_, b) => v[Math.floor(((b + 1) * v.length) / BINS)]!))].filter((c) => c > v[0]!); });
  const bin = cuts.map((c, f) => Uint8Array.from(rows, (r) => { let b = 0; while (b < c.length && r.x[f]! >= c[b]!) b++; return b; })), trees: Tree[] = [], node = new Uint16Array(n), inner = 2 ** g.depth - 1;
  for (let k = 0; k < g.trees; k++) {
    const keep = new Map<number, boolean>(), use = week.map((w) => { let v = keep.get(w); if (v === undefined) keep.set(w, (v = rnd() < g.weeks)); return v; }), tree: Tree = { f: Array(inner).fill(0), at: Array(inner).fill(-Infinity), leaf: Array(inner + 1).fill(0) }, pick = cuts.map((c, f) => (c.length && rnd() < g.facts ? f : -1)).filter((f) => f >= 0); node.fill(0);
    for (let d = 0; d < g.depth; d++) {
      const first = 2 ** d - 1, wide = 2 ** d, best = Array.from({ length: wide }, () => ({ gain: 1e-9, f: 0, b: -1 })), S = new Float64Array(wide), N = new Float64Array(wide); for (let i = 0; i < n; i++) if (use[i]) { S[node[i]! - first]! += left[i]!; N[node[i]! - first]!++; }
      for (const f of pick) {
        const B = bin[f]!, s = new Float64Array(wide * BINS), m = new Float64Array(wide * BINS); for (let i = 0; i < n; i++) if (use[i]) { const z = (node[i]! - first) * BINS + B[i]!; s[z]! += left[i]!; m[z]!++; }
        for (let w = 0; w < wide; w++) { let a = 0, c = 0; for (let b = 0; b < cuts[f]!.length; b++) { a += s[w * BINS + b]!; c += m[w * BINS + b]!; const o = N[w]! - c; if (c < g.leaf || o < g.leaf) continue; const gain = (a * a) / (c + g.calm) + (S[w]! - a) ** 2 / (o + g.calm) - S[w]! ** 2 / (N[w]! + g.calm); if (gain > best[w]!.gain) best[w] = { gain, f, b }; } }
      }
      best.forEach((v, w) => { if (v.b >= 0) { tree.f[first + w] = v.f; tree.at[first + w] = cuts[v.f]![v.b]!; } });
      for (let i = 0; i < n; i++) { const v = best[node[i]! - first]!; node[i] = 2 * node[i]! + (v.b >= 0 && bin[v.f]![i]! <= v.b ? 1 : 2); }
    }
    const S = new Float64Array(inner + 1), N = new Float64Array(inner + 1); for (let i = 0; i < n; i++) if (use[i]) { S[node[i]! - inner]! += left[i]!; N[node[i]! - inner]!++; }
    tree.leaf = Array.from(S, (s, w) => s / (N[w]! + g.calm)); for (let i = 0; i < n; i++) left[i]! -= g.rate * tree.leaf[node[i]! - inner]!; trees.push(tree);
  }
  return { base, rate: g.rate, trees };
}

/**
 * Trains the judge and gives it its exam: node dist/judge-lab.mjs data/history [judge.json]
 * Everything below was chosen on 2021 to 2024 only, each year judged by a model that knew just the years before it. 2025 and later is the exam.
 * Gold, the euro and the pound were tried too. Their practice years lost, so the judge says nothing about them.
 * Result on 29 December 2026: +0.106 of the risk per trade over 1,115 trades, give or take 0.113. In practice it was +0.105. So it did not pass, by very little: paper only.
 */
export const JUDGE = { markets: ['BTCUSD', 'ETHUSD', 'SOLUSD', 'XRPUSD', 'BNBUSD'], tfs: ['H1', 'H4'], take: 0.1, grow: { trees: 150, depth: 4, rate: 0.03, leaf: 500, calm: 500, weeks: 0.5, facts: 0.3 } as Grow } as const;
/** An entry held for 48 four-hour candles ends eight days later. None of those days may lie in the years it is judged on. */
const GAP = 9 * 86_400_000;
export interface Case extends Played { id: string; tf: string; kind: string; side: string; x: number[]; p: number }
export function casesFor(id: string, m: ReturnType<typeof candlesOf>, tfs: readonly string[] = JUDGE.tfs): Case[] {
  return tfs.flatMap((tf) => { const ms = TF_MS[tf as 'H1'], c = pack(m, ms), cost = costOf(id, m.at(-1)!.close); return judgeFacts(c, findEntries(c), { hours: ms / 3_600_000, group: 'crypto', cost }).flatMap(({ entry: e, x }) => { const p = play(m, e, ms, cost(e.price)); return p ? [{ ...p, id, tf, kind: e.kind, side: e.side, x, p: 0 }] : []; }); }).sort((a, b) => a.t - b.t);
}
export function train(cases: Case[], before: number, g: Grow = JUDGE.grow): JudgeModel { return { ...grow(cases.filter((v) => v.t < before - GAP).map((v) => ({ x: v.x, y: v.r, t: v.t })), g), take: JUDGE.take }; }
export const score = (m: JudgeModel, x: Case[]) => x.map((v) => ({ ...v, p: judgeEntry(m, v.x) }));
/** As one person would trade it: the best entry of the moment, and never two trades in one market at once. */
export function oneByOne(x: Case[], take: number): Case[] { const busy = new Map<string, number>(), out: Case[] = []; for (const v of x.filter((w) => w.p >= take).sort((a, b) => a.t - b.t || b.p - a.p)) if (v.t >= (busy.get(v.id) ?? 0)) { busy.set(v.id, v.out); out.push(v); } return out; }
/** The pass mark, set before the exam: even after taking off twice the doubt, the average must be a gain. */
export const passed = (x: Case[]) => { const s = sum(x); return x.length >= 200 && s.mean - 2 * s.error > 0; };

if (process.argv[1]?.endsWith('judge-lab.mjs')) {
  const [dir = 'data/history', out] = process.argv.slice(2), all = JUDGE.markets.flatMap((id) => casesFor(id, candlesOf(id, readRows(fileOf(dir, id))))).sort((a, b) => a.t - b.t), line = (x: Case[]) => { const s = sum(x); return `${s.n} trades, won ${((100 * x.filter((v) => v.r > 0).length) / Math.max(1, s.n)).toFixed(0)}%, average ${s.mean.toFixed(3)} (give or take ${(2 * s.error).toFixed(3)})`; };
  const years = process.env.EXAM_ONLY ? [] : [2021, 2022, 2023, 2024], practice: Case[] = []; for (const y of years) { const a = Date.UTC(y, 0, 1), z = score(train(all, a), all.filter((v) => v.t >= a && v.t < Date.UTC(y + 1, 0, 1))), got = oneByOne(z, JUDGE.take); practice.push(...got); console.log(`${y} practice: every entry ${line(z)}\n               judged      ${line(got)}`); }
  if (practice.length) console.log(`practice, all years: ${line(practice)}`);
  const model = train(all, CUT), late = score(model, all.filter((v) => v.t >= CUT)), got = oneByOne(late, model.take);
  console.log(`\nEXAM, 2025 and later\n  every entry  ${line(late)}\n  judged       ${line(got)}\n  ${passed(got) ? 'PASSED' : 'NOT PASSED'}`);
  for (const id of JUDGE.markets) console.log(`  ${id} ${line(got.filter((v) => v.id === id))}`); for (const y of [2025, 2026]) console.log(`  ${y} ${line(got.filter((v) => new Date(v.t).getUTCFullYear() === y))}`); for (const s of ['long', 'short']) console.log(`  ${s} ${line(got.filter((v) => v.side === s))}`);
  const o = [...late].sort((a, b) => a.p - b.p); console.log('  by score, worst fifth to best: ' + [0, 1, 2, 3, 4].map((k) => sum(o.slice(Math.floor((k * o.length) / 5), Math.floor(((k + 1) * o.length) / 5))).mean.toFixed(3)).join('  '));
  if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(late.map(({ x: _, ...v }) => v)));
  if (out) { const r = (v: number) => (Number.isFinite(v) ? +v.toPrecision(5) : -1e9); writeFileSync(out, JSON.stringify({ base: r(model.base), rate: model.rate, take: model.take, trees: model.trees.map((t) => ({ f: t.f, at: t.at.map(r), leaf: t.leaf.map(r) })) } satisfies JudgeModel)); }
}
