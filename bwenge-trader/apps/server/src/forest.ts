/**
 * A small learner made of many short decision trees, each one mending what the ones before got wrong. Plain numbers in and out, no library.
 * Every value is first put in one of 64 steps, so five years of prices are studied in under a minute on one core.
 */
export interface Tree { /** Which value is looked at; -1 at an end. */ f: number[]; /** At or below this: go left. */ t: number[]; l: number[]; r: number[]; v: number[] }
export interface Forest { start: number; trees: Tree[] }
export interface Grow { trees: number; leaves: number; rate: number; /** The fewest examples behind one answer. */ least: number; seed: number; /** Yes or no (1 or 0), or a number. */ yes: boolean }
const BINS = 64;
/** Always the same luck for the same seed. */
export const luck = (seed: number) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
export const chance = (z: number) => 1 / (1 + Math.exp(-z));

/** `x` holds the examples one after another, `width` values each. Only the rows in `use` are studied. */
export function growForest(x: Float32Array, width: number, y: Float64Array, use: Int32Array, o: Grow): Forest {
  const rnd = luck(o.seed), n = use.length, edges: Float64Array[] = [], bins: Uint8Array[] = [];
  for (let f = 0; f < width; f++) {
    const some = new Float64Array(Math.min(n, 20_000)); for (let i = 0; i < some.length; i++) some[i] = x[use[Math.floor((i * n) / some.length)]! * width + f]!; some.sort();
    const e: number[] = []; for (let b = 1; b < BINS; b++) { const v = some[Math.floor((b * some.length) / BINS)]!; if (!e.length || v > e[e.length - 1]!) e.push(v); }
    const E = Float64Array.from(e), B = new Uint8Array(n); for (let i = 0; i < n; i++) { const v = x[use[i]! * width + f]!; let lo = 0, hi = E.length; while (lo < hi) { const m = (lo + hi) >> 1; if (v <= E[m]!) hi = m; else lo = m + 1; } B[i] = lo; } edges.push(E); bins.push(B);
  }
  let mean = 0; for (let i = 0; i < n; i++) mean += y[use[i]!]! / n; const start = o.yes ? Math.log(mean / (1 - mean)) : mean, now = new Float64Array(n).fill(start), g = new Float64Array(n), h = new Float64Array(n).fill(1), trees: Tree[] = [], L2 = 20;
  type Leaf = { at: number; rows: Int32Array; G: number; H: number; hist: Float64Array; gain: number; f: number; b: number };
  for (let k = 0; k < o.trees; k++) {
    for (let i = 0; i < n; i++) { const t = y[use[i]!]!; if (o.yes) { const p = chance(now[i]!); g[i] = t - p; h[i] = p * (1 - p); } else g[i] = t - now[i]!; }
    const feats: number[] = []; for (let f = 0; f < width; f++) if (rnd() < 0.5) feats.push(f); if (!feats.length) feats.push(Math.floor(rnd() * width));
    const pick = new Int32Array(n); let m = 0; for (let i = 0; i < n; i++) if (rnd() < 0.5) pick[m++] = i;
    const tree: Tree = { f: [-1], t: [0], l: [0], r: [0], v: [0] };
    const measure = (rows: Int32Array) => { const H = new Float64Array(feats.length * BINS * 3); for (let q = 0; q < feats.length; q++) { const B = bins[feats[q]!]!, base = q * BINS * 3; for (let i = 0; i < rows.length; i++) { const r = rows[i]!, a = base + B[r]! * 3; H[a]! += g[r]!; H[a + 1]! += h[r]!; H[a + 2]! += 1; } } return H; };
    const judge = (at: number, rows: Int32Array, hist: Float64Array): Leaf => {
      let G = 0, S = 0; for (let b = 0; b < BINS; b++) { G += hist[b * 3]!; S += hist[b * 3 + 1]!; } const whole = (G * G) / (S + L2), leaf: Leaf = { at, rows, G, H: S, hist, gain: 1e-9, f: -1, b: 0 };
      for (let q = 0; q < feats.length; q++) { let a = 0, s = 0, c = 0; const base = q * BINS * 3, last = edges[feats[q]!]!.length; for (let b = 0; b < last; b++) { a += hist[base + b * 3]!; s += hist[base + b * 3 + 1]!; c += hist[base + b * 3 + 2]!; if (c < o.least) continue; if (rows.length - c < o.least) break; const w = (a * a) / (s + L2) + ((G - a) * (G - a)) / (S - s + L2) - whole; if (w > leaf.gain) { leaf.gain = w; leaf.f = q; leaf.b = b; } } }
      tree.v[at] = (o.rate * G) / (S + L2); return leaf;
    };
    const all = pick.slice(0, m), leaves = [judge(0, all, measure(all))];
    while (leaves.length < o.leaves) {
      let bi = -1; for (let i = 0; i < leaves.length; i++) if (leaves[i]!.f >= 0 && (bi < 0 || leaves[i]!.gain > leaves[bi]!.gain)) bi = i; if (bi < 0) break;
      const p = leaves[bi]!, F = feats[p.f]!, B = bins[F]!, left = new Int32Array(p.rows.length), right = new Int32Array(p.rows.length); let a = 0, c = 0; for (let i = 0; i < p.rows.length; i++) { const r = p.rows[i]!; if (B[r]! <= p.b) left[a++] = r; else right[c++] = r; }
      const li = tree.f.length, L = left.slice(0, a), R = right.slice(0, c); tree.f[p.at] = F; tree.t[p.at] = edges[F]![p.b]!; tree.l[p.at] = li; tree.r[p.at] = li + 1; for (let i = 0; i < 2; i++) { tree.f.push(-1); tree.t.push(0); tree.l.push(0); tree.r.push(0); tree.v.push(0); }
      // Only the smaller side is counted; the other is what is left of the parent.
      const small = measure(a < c ? L : R), other = p.hist; for (let i = 0; i < other.length; i++) other[i]! -= small[i]!; const hl = a < c ? small : other, hr = a < c ? other : small; leaves.splice(bi, 1, judge(li, L, hl), judge(li + 1, R, hr));
    }
    for (let i = 0; i < n; i++) { let j = 0; while (tree.f[j]! >= 0) j = x[use[i]! * width + tree.f[j]!]! <= tree.t[j]! ? tree.l[j]! : tree.r[j]!; now[i]! += tree.v[j]!; }
    trees.push(tree);
  }
  return { start, trees };
}
/** What the forest says about one example, starting at `at` in `x`. */
export function askForest(m: Forest, x: ArrayLike<number>, at = 0): number { let s = m.start; for (const t of m.trees) { let j = 0; while (t.f[j]! >= 0) j = x[at + t.f[j]!]! <= t.t[j]! ? t.l[j]! : t.r[j]!; s += t.v[j]!; } return s; }
/** Short numbers, so the file stays small. Split points keep nine digits: enough to fall on the same side. */
export const trim = (m: Forest): Forest => ({ start: +m.start.toPrecision(7), trees: m.trees.map((t) => ({ f: t.f, t: t.t.map((v) => +v.toPrecision(9)), l: t.l, r: t.r, v: t.v.map((v) => +v.toPrecision(5)) })) });
export const sound = (m: Forest | undefined, width: number) => !!m && Number.isFinite(m.start) && m.trees.length > 0 && m.trees.every((t) => t.f.length === t.v.length && t.f.every((f, i) => f < width && (f < 0 || (t.l[i]! > i && t.r[i]! > i && t.r[i]! < t.f.length && Number.isFinite(t.t[i]!)))) && t.v.every(Number.isFinite));
