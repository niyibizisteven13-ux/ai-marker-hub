import type { MemRecord } from './memory.js';

/** A plain logistic regression on the 31 market numbers: the chance that a buy (or a sell) taken now ends in profit under the move book's rules. */
interface Model { w: number[]; b: number; mean: number[]; sd: number[]; base: number }
export interface Quality { verdict: 'useful' | 'weak' | 'too_few'; auc: number; testSize: number; spread: number; brier: number; baseBrier: number; text: string }
export interface Side { chance: number; expectedR: number; base: number }
export interface Outlook { buy: Side; sell: Side; lean: 'buy' | 'sell' | 'none'; quality: { buy: Quality; sell: Quality } }
const r2 = (n: number) => Math.round(n * 100) / 100, sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
const COST = 0.04;

function fit(rows: MemRecord[], lambda = 2, iters = 250, lr = 0.3): Model | null {
  if (rows.length < 60) return null; const d = rows[0]!.vec.length, n = rows.length, wt = rows.map((r) => (Number.isFinite(r.weight) && r.weight! > 0 ? r.weight! : 1)), W = wt.reduce((a, x) => a + x, 0); // a row's weight counts it more (or less) than one ordinary row
  const mean = Array.from({ length: d }, (_, k) => rows.reduce((a, r) => a + r.vec[k]!, 0) / n), sd = Array.from({ length: d }, (_, k) => Math.sqrt(rows.reduce((a, r) => a + (r.vec[k]! - mean[k]!) ** 2, 0) / n) || 1);
  const X = rows.map((r) => r.vec.map((v, k) => (v - mean[k]!) / sd[k]!)), y = rows.map((r) => (r.r > 0 ? 1 : 0)), base = y.reduce((a: number, v, i) => a + v * wt[i]!, 0) / W;
  const w = new Array<number>(d).fill(0); let b = Math.log(base / (1 - base || 1e-6) || 1e-6);
  for (let it = 0; it < iters; it++) {
    const gw = new Array<number>(d).fill(0); let gb = 0;
    for (let i = 0; i < n; i++) { let z = b; const xi = X[i]!; for (let k = 0; k < d; k++) z += w[k]! * xi[k]!; const e = (sigmoid(z) - y[i]!) * wt[i]!; gb += e; for (let k = 0; k < d; k++) gw[k]! += e * xi[k]!; }
    b -= (lr * gb) / W; for (let k = 0; k < d; k++) w[k] = w[k]! - lr * (gw[k]! / W + (lambda * w[k]!) / W);
  }
  return { w, b, mean, sd, base };
}
const score = (m: Model, vec: number[]) => { let z = m.b; for (let k = 0; k < m.w.length; k++) z += m.w[k]! * ((vec[k]! - m.mean[k]!) / m.sd[k]!); return sigmoid(z); };
function auc(p: number[], y: number[]) { const idx = p.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]); let rankSum = 0, pos = 0; idx.forEach(([, i], rank) => { if (y[i] === 1) { rankSum += rank + 1; pos++; } }); const neg = y.length - pos; return pos && neg ? (rankSum - (pos * (pos + 1)) / 2) / (pos * neg) : 0.5; }

/** How good these chances were, against what happened (1 = it ended in profit). `base` is the usual rate, the guess to beat. */
export function rate(p: number[], y: number[], base: number): Quality {
  const a = auc(p, y), brier = p.reduce((q, v, i) => q + (v - y[i]!) ** 2, 0) / p.length, baseBrier = y.reduce((q, v) => q + (base - v) ** 2, 0) / y.length;
  const order = p.map((v, i) => [v, i] as const).sort((u, v) => u[0] - v[0]), third = Math.floor(order.length / 3), won = (part: ReadonlyArray<readonly [number, number]>) => part.reduce((q, [, i]) => q + y[i]!, 0) / Math.max(1, part.length), spread = won(order.slice(-third)) - won(order.slice(0, third));
  const useful = a >= 0.55 && spread >= 0.08 && brier < baseBrier;
  return { verdict: useful ? 'useful' : 'weak', auc: r2(a), testSize: p.length, spread: r2(spread), brier: r2(brier), baseBrier: r2(baseBrier), text: useful ? `On ${p.length} newer moments it never saw, its best third won ${Math.round(spread * 100)} points more often than its worst third (AUC ${r2(a)}).` : `On ${p.length} newer moments it never saw it was barely better than guessing (AUC ${r2(a)}). Treat the numbers as a rough guide only.` };
}
/** Trains on the oldest 70% and judges on the newest 30%, which it never saw. Says plainly whether it is better than guessing the base rate. */
function judge(rows: MemRecord[]): Quality {
  const s = [...rows].sort((a, b) => a.time - b.time), cut = Math.floor(s.length * 0.7), train = s.slice(0, cut), test = s.slice(cut), m = fit(train);
  if (!m || test.length < 100) return { verdict: 'too_few', auc: 0.5, testSize: test.length, spread: 0, brier: 0, baseBrier: 0, text: 'Not enough history to test the model yet.' };
  return rate(test.map((t) => score(m, t.vec)), test.map((t) => (t.r > 0 ? 1 : 0)), m.base);
}

/** The model behind the Outlook card. Refit when the move book changes; judged honestly each time. */
export class Predictor {
  private key = ''; private models: { long: Model | null; short: Model | null } = { long: null, short: null }; private q: { long: Quality; short: Quality } | null = null;
  private n = 0; private at = 0;
  ready() { return !!this.models.long && !!this.models.short && !!this.q; }
  /** How it was trained and how it did on newer data it never saw (null before the first training). */
  info(): { samples: number; trainedAt: number; quality: { buy: Quality; sell: Quality } } | null { return this.q ? { samples: this.n, trainedAt: this.at, quality: { buy: this.q.long, sell: this.q.short } } : null; }
  fit(records: MemRecord[], key: string) {
    if (key === this.key) return; const long = records.filter((r) => r.direction === 'long'), short = records.filter((r) => r.direction === 'short');
    this.models = { long: fit(long), short: fit(short) }; this.q = { long: judge(long), short: judge(short) }; this.key = key; this.n = records.length; this.at = Date.now();
  }
  predict(vec: number[]): Outlook | null {
    const { long, short } = this.models; if (!long || !short || !this.q) return null; const side = (m: Model): Side => { const p = score(m, vec); return { chance: r2(p), expectedR: r2(p * 1.5 - (1 - p) - COST), base: r2(m.base) }; };
    const buy = side(long), sell = side(short), edge = (s: Side, q: Quality) => q.verdict === 'useful' && s.expectedR > 0.05 && s.chance - s.base > 0.04;
    const b = edge(buy, this.q.long), s = edge(sell, this.q.short), lean = b && (!s || buy.expectedR > sell.expectedR) ? 'buy' : s ? 'sell' : 'none';
    return { buy, sell, lean, quality: { buy: this.q.long, sell: this.q.short } };
  }
}
