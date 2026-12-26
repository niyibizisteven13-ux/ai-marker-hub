/**
 * A person's own indicator, written in a small language that reads like Pine Script. It is parsed and worked out here, never run as code:
 * a script can only do arithmetic on the candles it is given.
 */
import { ta, type Candle } from '@bwenge/engine';
const { ALMA, ATR, change, correl, cum, DEMA, EMA, highest, HMA, KAMA, LSMA, lowest, median, RMA, ROC, RSI, SMA, src, stdev, sum, superTrend, TEMA, TR, VWMA, WMA, dmi, } = ta; type V = ta.V;

type Val = V | number | string;
type Node = { k: 'num'; v: number } | { k: 'str'; v: string } | { k: 'id'; v: string } | { k: 'un'; op: string; a: Node } | { k: 'bin'; op: string; a: Node; b: Node } | { k: 'if'; c: Node; a: Node; b: Node } | { k: 'at'; a: Node; n: Node } | { k: 'call'; f: string; args: Node[]; named: Record<string, Node>; line: number };
type Stmt = { line: number; name?: string; e: Node };
interface Tok { t: 'num' | 'str' | 'id' | 'op' | 'nl'; v: string; line: number }
export class ScriptError extends Error { constructor(public line: number, m: string) { super(line ? `Line ${line}: ${m}` : m); } }
export interface ScriptPlot { label: string; color: string; kind: 'line' | 'hist' | 'dots'; values: V }
export interface ScriptTest { trades: number; wins: number; pct: number }
export interface ScriptOut { name: string; overlay: boolean; plots: ScriptPlot[]; levels: number[]; test: ScriptTest | null }

const COLORS: Record<string, string> = { white: '#ffffff', silver: '#a3a3a3', gray: '#777777', green: '#3ecf8e', lime: '#3ecf8e', teal: '#22c59a', red: '#ff6b6b', maroon: '#ff6b6b', blue: '#60a5fa', navy: '#3b82f6', aqua: '#22d3ee', yellow: '#e6b84a', orange: '#f59e0b', purple: '#a78bfa', fuchsia: '#f472b6', black: '#000000' };
const CYCLE = ['#ffffff', '#60a5fa', '#e6b84a', '#3ecf8e', '#f472b6', '#a78bfa'];
export const EXAMPLE = '// Two averages. A dot where they cross.\nfast = ema(close, 9)\nslow = ema(close, 21)\nplot(fast, "Fast", green)\nplot(slow, "Slow", white)\nbuy(crossover(fast, slow))\nsell(crossunder(fast, slow))';

function lex(code: string): Tok[] {
  const out: Tok[] = []; let i = 0, line = 1, depth = 0;
  while (i < code.length) {
    const c = code[i]!, rest = code.slice(i); if (c === '\n') { if (!depth) out.push({ t: 'nl', v: '', line }); line++; i++; continue; } if (/\s/.test(c)) { i++; continue; }
    if (rest.startsWith('//')) { while (i < code.length && code[i] !== '\n') i++; continue; }
    const m = /^(?:\d+\.?\d*(?:e-?\d+)?|\.\d+)/i.exec(rest); if (m) { out.push({ t: 'num', v: m[0], line }); i += m[0].length; continue; }
    const id = /^[a-z_][\w.]*/i.exec(rest); if (id) { out.push({ t: 'id', v: id[0], line }); i += id[0].length; continue; }
    if (c === '"' || c === "'") { const e = code.indexOf(c, i + 1); if (e < 0 || code.slice(i, e).includes('\n')) throw new ScriptError(line, 'a text is missing its closing quote'); out.push({ t: 'str', v: code.slice(i + 1, e), line }); i = e + 1; continue; }
    const hex = /^#[0-9a-f]{6}/i.exec(rest); if (hex) { out.push({ t: 'str', v: hex[0], line }); i += 7; continue; }
    const op = /^(?::=|[<>=!]=|[-+*/%<>()=?:,[\]])/.exec(rest); if (!op) throw new ScriptError(line, `"${c}" is not understood`); if (op[0] === '(' || op[0] === '[') depth++; if (op[0] === ')' || op[0] === ']') depth--; out.push({ t: 'op', v: op[0], line }); i += op[0].length;
  }
  out.push({ t: 'nl', v: '', line }); return out;
}

const BIN: Record<string, number> = { or: 1, and: 2, '==': 3, '!=': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6 };
export function parse(code: string): Stmt[] {
  if (code.length > 8000) throw new ScriptError(0, 'The script is too long.'); const t = lex(code); let p = 0, deep = 0; const out: Stmt[] = [];
  const at = (v: string) => t[p]!.t !== 'str' && t[p]!.v === v, fail = (m: string): never => { throw new ScriptError(t[Math.min(p, t.length - 1)]!.line, m); }, eat = (v: string) => { if (!at(v)) fail(t[p]!.t === 'nl' ? `"${v}" is missing at the end` : `expected "${v}" before "${t[p]!.v}"`); p++; };
  const expr = (): Node => { if (++deep > 60) fail('too many brackets'); const c = bin(0); let r = c; if (at('?')) { p++; const a = expr(); eat(':'); r = { k: 'if', c, a, b: expr() }; } deep--; return r; };
  const bin = (min: number): Node => { let a = unary(); for (;;) { const q = t[p]!, pr = q.t === 'op' || q.t === 'id' ? BIN[q.v] : undefined; if (!pr || pr <= min) return a; p++; a = { k: 'bin', op: q.v, a, b: bin(pr) }; } };
  const unary = (): Node => { if (at('-') || at('not') || at('+')) { const op = t[p++]!.v; if (++deep > 60) fail('too many signs'); const a = unary(); deep--; return op === '+' ? a : { k: 'un', op, a }; } return post(); };
  const post = (): Node => { let a = prim(); while (at('[')) { p++; const n = expr(); eat(']'); a = { k: 'at', a, n }; } return a; };
  const prim = (): Node => {
    const q = t[p]!; if (q.t === 'num') { p++; return { k: 'num', v: Number(q.v) }; } if (q.t === 'str') { p++; return { k: 'str', v: q.v }; } if (at('(')) { p++; const e = expr(); eat(')'); return e; }
    if (q.t !== 'id') return fail(q.t === 'nl' ? 'something is missing at the end' : `"${q.v}" cannot be here`); p++; if (!at('(')) return { k: 'id', v: q.v }; p++; const args: Node[] = [], named: Record<string, Node> = {};
    while (!at(')')) { if (t[p]!.t === 'id' && t[p + 1]?.v === '=' && t[p + 1]!.t === 'op') { const n = t[p]!.v; p += 2; named[n] = expr(); } else args.push(expr()); if (!at(')')) eat(','); } p++; return { k: 'call', f: q.v, args, named, line: q.line };
  };
  while (p < t.length) {
    if (t[p]!.t === 'nl') { p++; continue; } const line = t[p]!.line; if (['if', 'for', 'while', 'var', 'switch', 'import', 'type'].includes(t[p]!.v)) fail(`"${t[p]!.v}" is not supported here`);
    if (t[p]!.t === 'id' && t[p + 1]?.v === ':=') fail('changing a value with := is not supported'); let name: string | undefined; if (t[p]!.t === 'id' && t[p + 1]?.t === 'op' && t[p + 1]!.v === '=') { name = t[p]!.v; p += 2; }
    const e = expr(); if (t[p]!.t !== 'nl') fail(`"${t[p]!.v}" cannot be here`); out.push({ line, ...(name ? { name } : {}), e }); if (out.length > 200) fail('too many lines');
  }
  if (!out.length) throw new ScriptError(0, 'The script is empty.'); return out;
}

/** Works a script out over these candles. Throws a ScriptError with the line when something is wrong. */
export function runScript(code: string, c: Candle[], stmts = parse(code)): ScriptOut {
  const n = c.length, vars = new Map<string, Val>(), out: ScriptOut = { name: 'Script', overlay: true, plots: [], levels: [], test: null }, buys = new Uint8Array(n), sells = new Uint8Array(n); let line = 0, trades = false, saidOverlay = false, steps = 0;
  const err = (m: string): never => { throw new ScriptError(line, m); };
  const ser = (v: Val | undefined): V => (typeof v === 'number' ? new Array<number>(n).fill(v) : typeof v === 'string' || v === undefined ? err('a price or number is expected') : v);
  const num = (v: Val | undefined, d?: number): number => { if (v === undefined && d !== undefined) return d; const x = Array.isArray(v) ? v.find(Number.isFinite) : v; return typeof x === 'number' && Number.isFinite(x) && (!Array.isArray(v) || v.every((y) => y === x || !Number.isFinite(y))) ? x : err('a plain number is expected'); };
  const len = (v: Val | undefined, d?: number) => { const x = Math.round(num(v, d)); return x >= 1 && x <= 500 ? x : err('a length must be from 1 to 500'); };
  const zip = (a: Val, b: Val, f: (x: number, y: number) => number): Val => (typeof a === 'number' && typeof b === 'number' ? f(a, b) : (() => { const x = ser(a), y = ser(b); return x.map((q, i) => f(q, y[i]!)); })()), one = (a: Val | undefined, f: (x: number) => number): Val => (typeof a === 'number' ? f(a) : ser(a).map(f));
  const cross = (a: Val | undefined, b: Val | undefined, up: boolean): V => { const x = ser(a), y = ser(b); return x.map((q, i) => (i && (up ? q > y[i]! && x[i - 1]! <= y[i - 1]! : q < y[i]! && x[i - 1]! >= y[i - 1]!) ? 1 : 0)); }, last = (f: (v: V, k: number) => V) => (a: Val[]) => (a.length === 1 ? f(ser(a[0]), 0) : f(ser(a[0]), len(a[1])));
  /** highest(20) means the highest high; highest(close, 20) the highest close. */
  const ext = (a: Val[], v: V, f: (v: V, k: number) => V) => (a.length === 1 ? f(v, len(a[0])) : f(ser(a[0]), len(a[1])));
  const color = (v: Val | undefined, d: string) => (typeof v === 'string' ? COLORS[v.replace('color.', '')] ?? (/^#[0-9a-f]{6}$/i.test(v) ? v : d) : d), text = (v: Val | undefined, d: string) => (typeof v === 'string' && !v.startsWith('color.') ? v.slice(0, 40) : d);
  const F: Record<string, (a: Val[], o: Record<string, Val>) => Val | void> = {
    sma: last(SMA), ema: last(EMA), rma: last(RMA), wma: last(WMA), hma: last(HMA), dema: last(DEMA), tema: last(TEMA), kama: last(KAMA), linreg: last(LSMA), median: last(median), rsi: last(RSI), roc: last(ROC), stdev: last(stdev), sum: last(sum), alma: (a) => ALMA(ser(a[0]), len(a[1]), num(a[2], 0.85), num(a[3], 6)), vwma: last((v, k) => VWMA(v, src.volume(c), k)),
    atr: (a) => ATR(c, len(a[0])), tr: () => TR(c), highest: (a) => ext(a, src.high(c), highest), lowest: (a) => ext(a, src.low(c), lowest), change: (a) => change(ser(a[0]), len(a[1], 1)), mom: (a) => change(ser(a[0]), len(a[1])), cum: (a) => cum(ser(a[0])), correlation: (a) => correl(ser(a[0]), ser(a[1]), len(a[2])), adx: (a) => dmi(c, len(a[0]), len(a[0])).adx, supertrend: (a) => superTrend(c, len(a[1]), num(a[0])).line,
    stoch: (a) => { const v = ser(a[0]), h = highest(ser(a[1]), len(a[3])), l = lowest(ser(a[2]), len(a[3])); return v.map((x, i) => (h[i] === l[i] ? 50 : (100 * (x - l[i]!)) / (h[i]! - l[i]!))); },
    crossover: (a) => cross(a[0], a[1], true), crossunder: (a) => cross(a[0], a[1], false), cross: (a) => { const u = cross(a[0], a[1], true), d = cross(a[0], a[1], false); return u.map((x, i) => x || d[i]!); },
    max: (a) => a.slice(1).reduce((x, y) => zip(x, y, Math.max), a[0] ?? err('max needs numbers')), min: (a) => a.slice(1).reduce((x, y) => zip(x, y, Math.min), a[0] ?? err('min needs numbers')), abs: (a) => one(a[0], Math.abs), sqrt: (a) => one(a[0], Math.sqrt), log: (a) => one(a[0], Math.log), exp: (a) => one(a[0], Math.exp), round: (a) => one(a[0], Math.round), floor: (a) => one(a[0], Math.floor), ceil: (a) => one(a[0], Math.ceil), sign: (a) => one(a[0], Math.sign), pow: (a) => zip(a[0] ?? 0, a[1] ?? 0, Math.pow),
    nz: (a) => { const d = num(a[1], 0); return one(a[0], (x) => (Number.isFinite(x) ? x : d)); }, na: (a) => one(a[0], (x) => (Number.isFinite(x) ? 0 : 1)), 'input': (a, o) => a[0] ?? o.defval ?? err('input needs a value'),
    'color.new': (a) => a[0]!, 'color.rgb': (a) => `#${a.slice(0, 3).map((x) => Math.max(0, Math.min(255, Math.round(num(x)))).toString(16).padStart(2, '0')).join('')}`,
    plot: (a, o) => { const style = String(o.style ?? ''); out.plots.push({ label: text(o.title ?? a[1], `Plot ${out.plots.length + 1}`), color: color(o.color ?? a[2] ?? (typeof a[1] === 'string' && a[1].startsWith('color.') ? a[1] : undefined), CYCLE[out.plots.length % CYCLE.length]!), kind: /hist|column/.test(style) ? 'hist' : /circle|cross/.test(style) ? 'dots' : 'line', values: ser(a[0]) }); if (out.plots.length > 12) err('12 plots is the most'); },
    plotshape: (a, o) => { const v = ser(a[0]); out.plots.push({ label: text(o.title ?? a[1], 'Mark'), color: color(o.color, '#ffffff'), kind: 'dots', values: v.map((x, i) => (x && Number.isFinite(x) ? c[i]!.close : NaN)) }); },
    hline: (a) => { out.levels.push(num(a[0])); }, indicator: (a, o) => { out.name = text(o.title ?? a[0], 'Script'); saidOverlay = true; out.overlay = num(o.overlay, 0) === 1; },
    buy: (a) => { trades = true; ser(a[0]).forEach((x, i) => { if (x && Number.isFinite(x)) buys[i] = 1; }); }, sell: (a) => { trades = true; ser(a[0]).forEach((x, i) => { if (x && Number.isFinite(x)) sells[i] = 1; }); }, bgcolor: () => {}, alertcondition: () => {}, barcolor: () => {},
  };
  const name = (s: string) => s.replace(/^(ta|math|input)\.(?=\w)/, (_, p) => (p === 'input' ? 'input:' : '')).replace(/^input:.*/, 'input').replace(/^study$/, 'indicator');
  const BAR: Record<string, () => Val> = { ...Object.fromEntries(Object.entries(src).map(([k, f]) => [k, () => f(c)])), tr: () => TR(c), bar_index: () => c.map((_, i) => i), time: () => c.map((x) => x.time), hour: () => c.map((x) => new Date(x.time).getUTCHours()), dayofweek: () => c.map((x) => new Date(x.time).getUTCDay() + 1), true: () => 1, false: () => 0, na: () => NaN };
  const truth = (x: number) => (Number.isFinite(x) && x !== 0 ? 1 : 0);
  const ev = (e: Node): Val => {
    if (++steps > 5000) err('the script does too much');
    switch (e.k) {
      case 'num': case 'str': return e.v;
      case 'id': { const v = vars.get(e.v); if (v !== undefined) return v; const k = name(e.v); if (Object.hasOwn(BAR, k)) return BAR[k]!(); if (e.v.startsWith('color.') || Object.hasOwn(COLORS, e.v)) return `color.${e.v.replace('color.', '')}`; if (/^(plot|shape|location|size)\./.test(e.v)) return e.v; return err(`"${e.v}" is not known`); }
      case 'un': return one(ev(e.a), e.op === '-' ? (x) => -x : (x) => 1 - truth(x));
      case 'bin': { const a = ev(e.a), b = ev(e.b), f = ({ '+': (x, y) => x + y, '-': (x, y) => x - y, '*': (x, y) => x * y, '/': (x, y) => (y ? x / y : NaN), '%': (x, y) => (y ? x % y : NaN), '<': (x, y) => +(x < y), '>': (x, y) => +(x > y), '<=': (x, y) => +(x <= y), '>=': (x, y) => +(x >= y), '==': (x, y) => +(x === y), '!=': (x, y) => +(x !== y), and: (x, y) => truth(x) & truth(y), or: (x, y) => truth(x) | truth(y) } as Record<string, (x: number, y: number) => number>)[e.op]!; return zip(a, b, f); }
      case 'if': { const k = ev(e.c), a = ev(e.a), b = ev(e.b); if (typeof a === 'string' || typeof b === 'string') return a; if (typeof k === 'number') return truth(k) ? a : b; const x = ser(a), y = ser(b); return ser(k).map((q, i) => (truth(q) ? x[i]! : y[i]!)); }
      case 'at': { const v = ser(ev(e.a)), by = Math.round(num(ev(e.n))); if (by < 0 || by > 500) err('looking back works from 0 to 500 candles'); return v.map((_, i) => v[i - by] ?? NaN); }
      case 'call': { const k = name(e.f), f = Object.hasOwn(F, k) ? F[k] : undefined; if (!f) return err(`there is no function "${e.f}"`); const r = f(e.args.map(ev), Object.fromEntries(Object.entries(e.named).map(([q, v]) => [q, ev(v)]))); return r === undefined ? 0 : r; }
    }
  };
  for (const s of stmts) { line = s.line; const v = ev(s.e); if (s.name) vars.set(s.name, v); }
  if (trades) { const mark = (b: Uint8Array, dn: boolean): V => c.map((x, i) => (b[i] ? (dn ? x.high : x.low) : NaN)); if (!saidOverlay || out.overlay) out.plots.push({ label: 'Buy', color: '#3ecf8e', kind: 'dots', values: mark(buys, false) }, { label: 'Sell', color: '#ff6b6b', kind: 'dots', values: mark(sells, true) }); out.test = test(c, buys, sells); }
  if (!out.plots.length) throw new ScriptError(0, 'Nothing to draw yet. Add plot(close).');
  // Without indicator(…, overlay = …), a line that lives far from price gets its own pane.
  if (!saidOverlay) { const p = c[n - 1]?.close ?? 0, v = out.plots.filter((x) => x.kind === 'line').map((x) => x.values.filter(Number.isFinite).at(-1)).filter((x): x is number => x !== undefined); out.overlay = !v.length || v.some((x) => x > p * 0.5 && x < p * 1.5); }
  return out;
}

/** Follows buy and sell in turn: in at the next candle's open, out and round when the other comes. Before costs. */
export function test(c: Candle[], buys: Uint8Array, sells: Uint8Array): ScriptTest {
  let side = 0, at = 0, trades = 0, wins = 0, eq = 1; const close = (p: number) => { const r = side * (p / at - 1); trades++; if (r > 0) wins++; eq *= 1 + r; };
  for (let i = 0; i < c.length - 1; i++) { const want = buys[i] && !sells[i] ? 1 : sells[i] && !buys[i] ? -1 : 0; if (!want || want === side) continue; const p = c[i + 1]!.open; if (side) close(p); side = want; at = p; } if (side && c.length) close(c[c.length - 1]!.close);
  return { trades, wins, pct: (eq - 1) * 100 };
}
