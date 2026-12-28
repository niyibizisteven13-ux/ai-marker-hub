import { SEEN, WINDOW } from './ifaRead.js';

/**
 * Runs the IFA brain in plain JavaScript: a GPT-style network of about five million numbers. No outside service and nothing to install.
 * The file is a small header (JSON) and then the numbers, 16 bits each. brain/export.py writes it.
 */
export interface NetInfo { layers: number; width: number; heads: number; shapes: number; parameters: number; /** Candles before this day taught it or helped to choose it. Only later ones are a fair test. */ knownUntil: number; trainedOn: number; markets: number; test?: unknown }
interface Layer { n1: Pair; qkv: Pair; out: Pair; n2: Pair; up: Pair; down: Pair }
interface Pair { w: Float32Array; b: Float32Array }
export const STEP_IN = SEEN + 3;

const half = (() => { const t = new Float32Array(65536); for (let i = 0; i < 65536; i++) { const s = i & 0x8000 ? -1 : 1, e = (i >> 10) & 31, m = i & 1023; t[i] = e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15); } return t; })();

/** out[n x cols] = x[n x rows] times w[cols x rows], plus b. Four outputs at a time, which JavaScript runs about three times faster. */
function times(x: Float32Array, n: number, rows: number, p: Pair, out: Float32Array) {
  const { w, b } = p, cols = b.length;
  for (let i = 0; i < n; i++) {
    const X = i * rows, O = i * cols; let c = 0;
    for (; c + 4 <= cols; c += 4) { const a0 = c * rows, a1 = a0 + rows, a2 = a1 + rows, a3 = a2 + rows; let s0 = b[c]!, s1 = b[c + 1]!, s2 = b[c + 2]!, s3 = b[c + 3]!; for (let r = 0; r < rows; r++) { const v = x[X + r]!; s0 += v * w[a0 + r]!; s1 += v * w[a1 + r]!; s2 += v * w[a2 + r]!; s3 += v * w[a3 + r]!; } out[O + c] = s0; out[O + c + 1] = s1; out[O + c + 2] = s2; out[O + c + 3] = s3; }
    for (; c < cols; c++) { let s = b[c]!; const a = c * rows; for (let r = 0; r < rows; r++) s += x[X + r]! * w[a + r]!; out[O + c] = s; }
  }
}
function norm(x: Float32Array, n: number, d: number, p: Pair, out: Float32Array) {
  for (let i = 0; i < n; i++) { const o = i * d; let m = 0, v = 0; for (let j = 0; j < d; j++) m += x[o + j]!; m /= d; for (let j = 0; j < d; j++) v += (x[o + j]! - m) ** 2; const k = 1 / Math.sqrt(v / d + 1e-5); for (let j = 0; j < d; j++) out[o + j] = (x[o + j]! - m) * k * p.w[j]! + p.b[j]!; }
}

export class IfaNet {
  readonly info: NetInfo; readonly trade: Pair; readonly shape: Pair; private inp: Pair; private pos: Float32Array; private last: Pair; private h: Layer[];
  constructor(file: Uint8Array) {
    const v = new DataView(file.buffer, file.byteOffset, file.byteLength); if (v.getUint32(0, true) !== 0x31414649) throw new Error('Not an IFA brain file.'); const n = v.getUint32(4, true), head = JSON.parse(new TextDecoder().decode(file.subarray(8, 8 + n))) as { info: NetInfo; at: Record<string, [number, number]> }, from = 8 + n;
    const get = (k: string) => { const e = head.at[k]; if (!e || from + 2 * (e[0] + e[1]) > file.byteLength) throw new Error(`The IFA brain file is missing ${k}.`); const out = new Float32Array(e[1]); for (let i = 0; i < e[1]; i++) out[i] = half[v.getUint16(from + 2 * (e[0] + i), true)]!; return out; }, pair = (k: string): Pair => ({ w: get(`${k}.weight`), b: get(`${k}.bias`) });
    this.info = head.info; this.inp = pair('inp'); this.pos = get('pos'); this.last = pair('ln_f'); this.trade = pair('trade'); this.shape = pair('shape');
    this.h = Array.from({ length: head.info.layers }, (_, i) => ({ n1: pair(`h.${i}.ln_1`), qkv: pair(`h.${i}.c_attn`), out: pair(`h.${i}.a_proj`), n2: pair(`h.${i}.ln_2`), up: pair(`h.${i}.c_fc`), down: pair(`h.${i}.m_proj`) }));
  }
  /** One window of candles in (n x STEP_IN), what the brain thinks at every step out (n x width). Each step knows only the steps before it. */
  think(x: Float32Array): Float32Array {
    const d = this.info.width, H = this.info.heads, e = d / H, n = x.length / STEP_IN, k = 1 / Math.sqrt(e), a = new Float32Array(n * d), t = new Float32Array(n * d), y = new Float32Array(n * d), q = new Float32Array(n * 3 * d), u = new Float32Array(n * 4 * d), p = new Float32Array(n); if (n > WINDOW) throw new Error('Too many candles for one window.');
    times(x, n, STEP_IN, this.inp, a); for (let i = 0; i < a.length; i++) a[i]! += this.pos[i]!;
    for (const L of this.h) {
      norm(a, n, d, L.n1, t); times(t, n, d, L.qkv, q); y.fill(0);
      for (let h = 0; h < H; h++) for (let i = 0; i < n; i++) {
        const Q = i * 3 * d + h * e; let top = -Infinity, sum = 0; for (let j = 0; j <= i; j++) { const K = j * 3 * d + d + h * e; let s = 0; for (let r = 0; r < e; r++) s += q[Q + r]! * q[K + r]!; s *= k; p[j] = s; if (s > top) top = s; }
        for (let j = 0; j <= i; j++) sum += p[j] = Math.exp(p[j]! - top); const O = i * d + h * e; for (let j = 0; j <= i; j++) { const g = p[j]! / sum, V = j * 3 * d + 2 * d + h * e; for (let r = 0; r < e; r++) y[O + r]! += g * q[V + r]!; }
      }
      times(y, n, d, L.out, t); for (let i = 0; i < a.length; i++) a[i]! += t[i]!;
      norm(a, n, d, L.n2, t); times(t, n, d, L.up, u); for (let i = 0; i < u.length; i++) { const z = u[i]!; u[i] = 0.5 * z * (1 + Math.tanh(0.7978845608 * (z + 0.044715 * z * z * z))); }
      times(u, n, 4 * d, L.down, t); for (let i = 0; i < a.length; i++) a[i]! += t[i]!;
    }
    norm(a, n, d, this.last, t); return t;
  }
  /** The chances of the twenty shapes for one thought. */
  shapes(thought: Float32Array): Float32Array { const o = new Float32Array(this.info.shapes); times(thought, 1, this.info.width, this.shape, o); return o.map((z) => 1 / (1 + Math.exp(-z))); }
}
