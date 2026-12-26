/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Candle } from '../types.js';
import { PineError } from './lex.js';
import type { Node, Param, Program, Stmt } from './parse.js';
import { endOf, group, heikin, startOf, tfMs, tfName } from './time.js';
import type { PineOptions, PineOut } from './types.js';
import { builtin, builtinVar, kindOf, Outputs } from './lib.js';
import { isNa, Obj, yes } from './value.js';

export type Ev = () => any;
interface Slot { v: any; h: any[] | null }
interface Fn { s: 'fn'; name: string; method: boolean; params: Param[]; body: Stmt[]; line: number; col: number }
interface Udt { name: string; fields: Param[] }
type Bind = { k: 'var'; slot: Slot } | { k: 'fn'; fns: Fn[]; scope: Scope } | { k: 'type'; t: Udt; scope: Scope } | { k: 'enum'; name: string; items: Map<string, string> };
class Scope { m = new Map<string, Bind>(); constructor(public up: Scope | null) {} find(n: string): Bind | null { for (let s: Scope | null = this; s; s = s.up) { const b = s.m.get(n); if (b) return b; } return null; } }

/** Where a script runs: one candle after another, every call keeping its own memory. */
export class Ctx {
  o: PineOptions;
  i = 0; n: number; steps = 0; line = 0; col = 0; sig = 0; ver: number; out = new Outputs(); sites = 0; needs = new Map<string, { symbol: string; tf: string }>();
  /** Set while the script runs again on another market or timeframe: what each request.security was asked for, candle by candle. */ caps: Map<number, any[]> | null = null;
  slots: Slot[] = []; enums = new Map<string, string>();
  constructor(public c: Candle[], o: PineOptions, public prog: Program, public nested: boolean) { this.o = { ...o, symbol: o.symbol ?? 'CHART' }; this.n = c.length; this.ver = prog.version || 5; }
  fail(m: string): never { throw new PineError(this.line, m, this.col); }
  tick(n = 1) { if ((this.steps += n) > (this.o.maxSteps ?? 30_000_000)) this.fail('the script takes too long. Is a loop too big?'); }
  forming(): boolean { return this.i === this.n - 1 && this.o.forming === true; }
}

/** Arguments compiled ahead of the call that will take them. */
interface Pre { args: Ev[]; named: Ev[] }
const NUMERIC = new Set(['int', 'float']);
/** Could this value be handed to a parameter of this type? */
function fits(type: string, v: any): boolean {
  if (!type || isNa(v)) return true; if (NUMERIC.has(type)) return typeof v === 'number'; if (type === 'bool') return typeof v === 'boolean'; if (type === 'string') return typeof v === 'string'; if (type === 'color') return typeof v === 'string' && v[0] === '#';
  const k = kindOf(v), base = type.replace(/<.*/, ''); return k === base || (v instanceof Obj && v.t === type);
}

export class Compiler {
  private made = 0; private chain: Fn[] = [];
  constructor(private x: Ctx) {}
  private err(n: { line: number; col: number }, m: string): never { throw new PineError(n.line, m, n.col); }

  program(): Ev {
    const top = new Scope(null), run = this.block(this.x.prog.body, top, true);
    return () => { run(); for (const s of this.x.slots) s.h![this.x.i] = s.v; };
  }
  private slot(): Slot { return { v: NaN, h: null }; }
  private keep(s: Slot) { if (!s.h) { s.h = []; this.x.slots.push(s); } }
  private declare(sc: Scope, name: string, n: { line: number; col: number }): Slot { const old = sc.m.get(name); if (name !== '_' && old?.k === 'var') this.err(n, `"${name}" already exists: change it with :=`); const slot = this.slot(); sc.m.set(name, { k: 'var', slot }); return slot; }

  private block(body: Stmt[], sc: Scope, own = false): Ev {
    const s = own ? sc : new Scope(sc), x = this.x, run = body.map((q) => this.stmt(q, s)).filter((q): q is Ev => q !== null), n = run.length;
    if (n === 1) return run[0]!; return () => { let v: any = NaN; for (let k = 0; k < n; k++) { v = run[k]!(); if (x.sig) return v; } return v; };
  }
  private at(q: { line: number; col: number }, f: Ev): Ev { const x = this.x, { line, col } = q; return () => { x.line = line; x.col = col; return f(); }; }
  private stmt(q: Stmt, sc: Scope): Ev | null {
    const x = this.x;
    switch (q.s) {
      case 'expr': return this.at(q, this.ex(q.e, sc));
      case 'decl': { const e = this.ex(q.e, sc), slot = this.declare(sc, q.name, q); if (q.keep) { let done = false; return this.at(q, () => { if (!done) { done = true; slot.v = e(); } return slot.v; }); } return this.at(q, () => (slot.v = e())); }
      case 'tuple': { const e = this.ex(q.e, sc), slots = q.names.map((n) => this.declare(sc, n, q)); return this.at(q, () => { const v = e(); for (let k = 0; k < slots.length; k++) slots[k]!.v = Array.isArray(v) ? v[k] ?? NaN : NaN; return v; }); }
      case 'set': {
        const e = this.ex(q.e, sc), op = q.op === ':=' ? null : q.op[0]!; let get: Ev, put: (v: any) => void;
        if (q.to.k === 'id') { const b = sc.find(q.to.v); if (b?.k !== 'var') return this.err(q, `"${q.to.v}" does not exist yet: make it with = first`); const slot = b.slot; get = () => slot.v; put = (v) => { slot.v = v; }; }
        else { const d = q.to as Extract<Node, { k: 'dot' }>, o = this.ex(d.a, sc); let last: any; get = () => (last = o()) instanceof Obj ? last.f.get(d.name) : x.fail('this has no fields'); put = (v) => { const w = op ? last : o(); if (!(w instanceof Obj)) x.fail(`"${d.name}" cannot be set: the object is na`); if (!w.f.has(d.name)) x.fail(`${w.t} has no field "${d.name}"`); w.f.set(d.name, v); }; }
        const f = op ? this.op(op) : null; return this.at(q, () => { const v = f ? f(get(), e()) : e(); put(v); return v; });
      }
      case 'fn': { const old = sc.m.get(q.name); if (old?.k === 'fn') old.fns.push(q); else sc.m.set(q.name, { k: 'fn', fns: [q], scope: sc }); if (!q.method && !q.params.some((p) => sc.m.has(p.name)) && !this.x.nested) this.check(q, sc); return null; }
      case 'type': sc.m.set(q.name, { k: 'type', t: { name: q.name, fields: q.fields }, scope: sc }); return null;
      case 'enum': sc.m.set(q.name, { k: 'enum', name: q.name, items: new Map(q.items) }); for (const [k, t] of q.items) x.enums.set(`${q.name}.${k}`, t); return null;
      case 'break': return () => { x.sig = 1; return NaN; };
      case 'continue': return () => { x.sig = 2; return NaN; };
    }
  }
  /** Functions are compiled where they are called; one that is never called is looked at once, so its mistakes show too. */
  private check(q: Fn, sc: Scope) { const sites = this.x.sites, slots = this.x.slots; this.x.slots = []; try { const s = new Scope(sc); for (const p of q.params) this.declare(s, p.name, q); this.chain.push(q); this.block(q.body, s, true); } finally { this.chain.pop(); this.x.sites = sites; this.x.slots = slots; } }

  private op(o: string): (a: any, b: any) => any {
    switch (o) {
      case '+': return (a, b) => (typeof a === 'string' || typeof b === 'string' ? `${isNa(a) ? 'NaN' : a}${isNa(b) ? 'NaN' : b}` : a + b); case '-': return (a, b) => a - b; case '*': return (a, b) => a * b; case '/': return (a, b) => (b ? a / b : NaN); case '%': return (a, b) => (b ? a % b : NaN);
      case '<': return (a, b) => a < b; case '>': return (a, b) => a > b; case '<=': return (a, b) => a <= b; case '>=': return (a, b) => a >= b;
      case '==': return (a, b) => !isNa(a) && a === b; case '!=': return (a, b) => !isNa(a) && !isNa(b) && a !== b; default: return () => NaN;
    }
  }
  ex(q: Node, sc: Scope): Ev {
    const x = this.x;
    switch (q.k) {
      case 'num': case 'str': case 'color': case 'bool': { const v = q.v; return () => v; }
      case 'id': { const b = sc.find(q.v); if (b?.k === 'var') { const s = b.slot; return () => s.v; } if (b) this.err(q, `"${q.v}" is a ${b.k === 'fn' ? 'function: call it with ()' : b.k}`); return this.known(q, q.v); }
      case 'un': { const a = this.ex(q.a, sc); return q.op === 'not' ? () => !yes(a()) : q.op === '-' ? () => -a() : a; }
      case 'bin': {
        const a = this.ex(q.a, sc), b = this.ex(q.b, sc); if (q.op === 'and' || q.op === 'or') { const or = q.op === 'or'; if (x.ver >= 6) return or ? () => yes(a()) || yes(b()) : () => yes(a()) && yes(b()); return or ? () => { const p = yes(a()), r = yes(b()); return p || r; } : () => { const p = yes(a()), r = yes(b()); return p && r; }; }
        if (q.op === '/' && x.ver < 6 && q.a.k === 'num' && q.b.k === 'num' && q.a.int && q.b.int) { const v = Math.trunc(q.a.v / q.b.v); return () => v; } const f = this.op(q.op); return () => f(a(), b());
      }
      case 'cond': { const c = this.ex(q.c, sc), a = this.ex(q.a, sc), b = this.ex(q.b, sc); return () => (yes(c()) ? a() : b()); }
      case 'tuple': { const it = q.items.map((e) => this.ex(e, sc)); return () => it.map((e) => e()); }
      case 'at': return this.past(q, sc);
      case 'dot': return this.dot(q, sc);
      case 'call': return this.call(q, sc);
      case 'if': { const c = this.ex(q.c, sc), a = this.block(q.a, sc), b = q.b ? this.block(q.b, sc) : null; return () => (yes(c()) ? a() : b ? b() : NaN); }
      case 'switch': { const on = q.on ? this.ex(q.on, sc) : null, cs = q.cases.map((c) => ({ w: c.when ? this.ex(c.when, sc) : null, b: this.block(c.body, sc) })); return () => { const v = on?.(); for (const c of cs) if (!c.w || (on ? c.w() === v : yes(c.w()))) return c.b(); return NaN; }; }
      case 'while': { const c = this.ex(q.c, sc), b = this.block(q.body, sc); return () => { let v: any = NaN; while (yes(c())) { x.tick(); v = b(); if (x.sig === 1) { x.sig = 0; break; } x.sig = 0; } return v; }; }
      case 'for': {
        const from = this.ex(q.from, sc), to = this.ex(q.to, sc), by = q.by ? this.ex(q.by, sc) : null, s = new Scope(sc), slot = this.declare(s, q.v, q), b = this.block(q.body, s);
        return () => { const a = from(), z = to(), st = Math.abs(by ? by() : 1); let v: any = NaN; if (isNa(a) || isNa(z) || !(st > 0)) return v; const up = a <= z; for (let k = a; up ? k <= z : k >= z; k += up ? st : -st) { x.tick(); slot.v = k; v = b(); if (x.sig === 1) { x.sig = 0; break; } x.sig = 0; } return v; };
      }
      case 'forin': {
        const of = this.ex(q.of, sc), s = new Scope(sc), i = q.i ? this.declare(s, q.i, q) : null, slot = this.declare(s, q.v, q), b = this.block(q.body, s);
        return () => { const o = of(); let v: any = NaN; if (isNa(o)) return v; const map = o instanceof Map, list: any[] = map ? [...o.entries()] : Array.isArray(o) ? o : o?.rows ?? x.fail('only an array, a matrix or a map can be walked through'); for (let k = 0; k < list.length; k++) { x.tick(); if (map) { if (i) { i.v = list[k][0]; slot.v = list[k][1]; } else slot.v = list[k]; } else { if (i) i.v = k; slot.v = list[k]; } v = b(); if (x.sig === 1) { x.sig = 0; break; } x.sig = 0; } return v; };
      }
    }
  }
  /** `close[1]`: what this was some candles ago. */
  private past(q: Extract<Node, { k: 'at' }>, sc: Scope): Ev {
    const x = this.x, n = this.ex(q.n, sc), back = () => { const k = n(); if (isNa(k)) return -1; if (k < 0) x.fail('looking ahead with a negative [ ] is not possible'); return x.i - Math.trunc(k); };
    if (q.a.k === 'id') { const b = sc.find(q.a.v); if (b?.k === 'var') { const s = b.slot; this.keep(s); return () => { const j = back(); if (j < 0) return NaN; const v = j === x.i ? s.v : s.h![j]; return v === undefined ? NaN : v; }; } }
    const a = this.ex(q.a, sc), h: any[] = []; return () => { h[x.i] = a(); const j = back(); if (j < 0) return NaN; const v = h[j]; return v === undefined ? NaN : v; };
  }
  /** "ta.sma" for a chain of plain names whose first one is not the script's own. */
  private path(q: Node, sc: Scope): string | null { if (q.k === 'id') return sc.find(q.v) ? null : q.v; if (q.k === 'dot') { const a = this.path(q.a, sc); return a && `${a}.${q.name}`; } return null; }
  private known(q: Node, name: string): Ev { const f = builtinVar(this.x, name); if (f) return f; return this.err(q, builtin(name) ? `"${name}" is a function: call it with ()` : `"${name}" is not known`); }
  private dot(q: Extract<Node, { k: 'dot' }>, sc: Scope): Ev {
    if (q.a.k === 'id') { const b = sc.find(q.a.v); if (b?.k === 'enum') { if (!b.items.has(q.name)) this.err(q, `${b.name} has no "${q.name}"`); const v = `${b.name}.${q.name}`; return () => v; } }
    const p = this.path(q, sc); if (p) return this.known(q, p); const a = this.ex(q.a, sc), x = this.x, name = q.name; return () => { const o = a(); if (isNa(o)) return x.fail(`"${name}" cannot be read: the object is na`); if (!(o instanceof Obj) || !o.f.has(name)) return x.fail(`there is no field "${name}"`); return o.f.get(name); };
  }

  /** The arguments in the order of the parameters. */
  private line(q: Extract<Node, { k: 'call' }>, names: string[], what: string, first: Ev | null, sc: Scope, pre?: Pre): Array<Ev | undefined> {
    const a: Array<Ev | undefined> = first ? [first] : []; a.push(...(pre?.args ?? q.args.map((e) => this.ex(e, sc)))); const many = names[names.length - 1] === '...'; if (!many && a.length > names.length) this.err(q, `${what} takes at most ${names.length} argument${names.length === 1 ? '' : 's'}`);
    for (const [j, [n, e]] of q.named.entries()) { const k = names.indexOf(n); if (k < 0) this.err(q, `${what} has no "${n}"`); if (a[k]) this.err(q, `"${n}" is given twice`); a[k] = pre?.named[j] ?? this.ex(e, sc); } return a;
  }
  private inline(q: Extract<Node, { k: 'call' }>, f: Fn, home: Scope, args: Array<Ev | undefined>): Ev {
    if (this.chain.includes(f)) this.err(q, `${f.name} calls itself, which Pine does not allow`); if (++this.made > 4000) this.err(q, 'the script calls too many functions'); const s = new Scope(home), slots = f.params.map((p) => { const slot = this.slot(); s.m.set(p.name, { k: 'var', slot }); return slot; });
    const give = f.params.map((p, k) => args[k] ?? (p.def ? this.ex(p.def, home) : this.err(q, `${f.name} needs "${p.name}"`))); this.chain.push(f); let body: Ev; try { body = this.block(f.body, s, true); } finally { this.chain.pop(); }
    const x = this.x, n = slots.length; return () => { x.tick(); const v = new Array(n); for (let k = 0; k < n; k++) v[k] = give[k]!(); for (let k = 0; k < n; k++) slots[k]!.v = v[k]; const r = body(); x.line = q.line; x.col = q.col; return r; };
  }
  private user(q: Extract<Node, { k: 'call' }>, fns: Fn[], home: Scope, sc: Scope, first: Ev | null, other?: () => Ev): Ev {
    const count = q.args.length + q.named.length + (first ? 1 : 0), can = fns.filter((f) => count <= f.params.length && f.params.slice(q.args.length + (first ? 1 : 0)).every((p) => p.def || q.named.some(([n]) => n === p.name)));
    if (!can.length) { if (other) return other(); const f = fns[0]!; return this.err(q, `${f.name} takes ${f.params.length} argument${f.params.length === 1 ? '' : 's'}`); }
    // The object of a method is worked out once, then handed to the one that fits.
    let held: any; const hand = first ? () => held : null, runs = can.map((f) => ({ f, run: this.inline(q, f, home, this.line(q, f.params.map((p) => p.name), f.name, hand, sc)) }));
    if (!first && runs.length === 1) return runs[0]!.run; const probe = first ?? (q.args[0] ? this.ex(q.args[0], sc) : () => NaN), last = other?.(); return () => { const v = (held = probe()), r = runs.find((k) => fits(k.f.params[0]?.type ?? '', v)); if (r) return r.run(); return last ? last() : this.x.fail(`${fns[0]!.name} does not work with this value`); };
  }
  private call(q: Extract<Node, { k: 'call' }>, sc: Scope): Ev {
    const x = this.x;
    if (q.f.k === 'id') { const b = sc.find(q.f.v); if (b?.k === 'fn') return this.user(q, b.fns, b.scope, sc, null); }
    if (q.f.k === 'dot' && q.f.a.k === 'id') {
      const b = sc.find(q.f.a.v); if (b?.k === 'type') {
        if (q.f.name === 'copy') { const a = this.ex(q.args[0] ?? this.err(q, 'copy needs an object'), sc); return () => { const o = a(); return o instanceof Obj ? new Obj(o.t, new Map(o.f)) : NaN; }; } if (q.f.name !== 'new') this.err(q, `${b.t.name} has no "${q.f.name}"`);
        const names = b.t.fields.map((f) => f.name), a = this.line(q, names, b.t.name, null, sc), v = b.t.fields.map((f, k) => a[k] ?? (f.def ? this.ex(f.def, b.scope) : () => (f.type === 'bool' && x.ver >= 6 ? false : NaN))), t = b.t.name; return () => { x.tick(); return new Obj(t, new Map(names.map((n, k) => [n, v[k]!()]))); };
      }
    }
    const p = this.path(q.f, sc);
    if (p) {
      const name = p, bare = name.replace(/^request\./, ''); if (bare === 'security' && (name !== 'security' || x.ver < 5)) return this.security(q, sc); const b = builtin(name, x.ver); if (!b) this.err(q, OFF[name] ?? OFF[name.replace(/\..*/, '.')] ?? `there is no function "${name}"`);
      return this.lib(q, b!.p, name, b!.mk(x, q.type), null, sc);
    }
    if (q.f.k !== 'dot') return this.err(q, 'this cannot be called');
    // A method on a value: the script's own first, then the one Pine has for that kind of value.
    const m = q.f.name, o = this.ex(q.f.a, sc), own = sc.find(m), mine = own?.k === 'fn' ? own.fns.filter((f) => f.method) : [];
    let held: any; const std = (get: Ev): Ev => { const pre: Pre = { args: q.args.map((e) => this.ex(e, sc)), named: q.named.map(([, e]) => this.ex(e, sc)) }, cache = new Map<string, Ev>(), hand = () => held; return () => { held = get(); const k = held instanceof Obj && m === 'copy' ? 'udt' : kindOf(held); if (k === 'na') { if (/^(delete|set_)/.test(m)) return NaN; return x.fail(`${m} was called on na`); } let f = cache.get(k); if (!f) { if (k === 'udt') f = () => new Obj(held.t, new Map(held.f)); else { const b = builtin(`${k}.${m}`, x.ver); if (!b) return x.fail(`there is no ${k}.${m}`); f = this.lib(q, b.p, `${k}.${m}`, b.mk(x), hand, sc, pre); } cache.set(k, f); } return f(); }; };
    if (!mine.length) { const any = ['array', 'map', 'matrix', 'line', 'label', 'box', 'table', 'linefill', 'polyline', 'string'].some((k) => builtin(`${k}.${m}`, x.ver)); if (!any && m !== 'copy') this.err(q, `there is no method "${m}"`); return std(o); }
    let base: any; const once = () => (base = o()); return this.user(q, mine, (own as Extract<Bind, { k: 'fn' }>).scope, sc, once, () => std(() => base));
  }
  private lib(q: Extract<Node, { k: 'call' }>, names: string[], name: string, f: (...a: any[]) => any, first: Ev | null, sc: Scope, pre?: Pre): Ev {
    const a = this.line(q, names, name, first, sc, pre), n = a.length, x = this.x, { line, col } = q, a0 = a[0], a1 = a[1]; const go = (r: Ev): Ev => () => { const v = r(); return v === undefined ? NaN : v; };
    if (n === 0) return go(() => f()); if (n === 1) return go(() => { const p = a0!(); x.line = line; x.col = col; return f(p); }); if (n === 2) return go(() => { const p = a0?.(), r = a1!(); x.line = line; x.col = col; return f(p, r); });
    return go(() => { const v = new Array(n); for (let k = 0; k < n; k++) v[k] = a[k]?.(); x.line = line; x.col = col; return f(...v); });
  }

  /** Another market or timeframe: the script runs once more on those candles, and this call reads its value there. */
  private security(q: Extract<Node, { k: 'call' }>, sc: Scope): Ev {
    const x = this.x, k = x.sites++, a = this.line(q, ['symbol', 'timeframe', 'expression', 'gaps', 'lookahead', 'ignore_invalid_symbol', 'currency', 'calc_bars_count'], 'request.security', null, sc); if (!a[2] && !q.named.some(([n]) => n === 'resolution')) this.err(q, 'request.security needs a symbol, a timeframe and an expression');
    const ex = a[2]!; if (x.nested) return () => { const v = ex(); let h = x.caps!.get(k); if (!h) x.caps!.set(k, (h = [])); h[x.i] = v; return NaN; };
    let plan: { mode: 'same' } | { mode: 'none' } | { mode: 'map'; at: (i: number) => number; v: any[]; gaps: boolean } | null = null, prev = -1;
    return () => {
      if (!plan) {
        const sym = String(a[0]?.() ?? ''), tf = String(a[1]?.() ?? ''), ha = sym.startsWith('HA:'), want = ha ? sym.slice(3) : sym, base = x.o.barMs, ms = tfMs(tf, base), mine = !want || want === x.o.symbol || want.split(':').pop() === x.o.symbol, gaps = a[3]?.() === true || a[3]?.() === 'on', ahead = a[4]?.() === true || a[4]?.() === 'on';
        if (!Number.isFinite(ms)) x.fail(`"${tf}" is not a timeframe`); if (mine && ms === base && !ha) plan = { mode: 'same' };
        else {
          const name = tfName(ms), id = `${mine ? '' : want}|${name}`; let c = mine && ms === base ? x.c : x.o.data?.(mine ? '' : want, name) ?? null; if (!c && (!mine || ms !== base)) x.needs.set(id, { symbol: mine ? '' : want, tf: name }); if (mine && ms > base) { const own = group(x.c, ms), last = c?.[c.length - 1]?.time ?? -1; c = c?.length ? [...c, ...own.filter((g) => g.time > last)] : own; }
          if (!c || !c.length) plan = { mode: 'none' };
          else {
            const same = ms >= 86_400_000 && c.length > 1; if (ha) c = heikin(c); const key = `${id}|${ha}`, caps = x.out.runs.get(key) ?? runNested(x, c, ms); x.out.runs.set(key, caps); const t = c.map((z) => (same ? startOf(z.time, ms) : z.time)), idx = new Int32Array(x.n); let j = -1;
            for (let i = 0; i < x.n; i++) { const from = x.c[i]!.time, to = from + base; if (ahead || (i === x.n - 1 && x.o.forming)) { while (j + 1 < t.length && t[j + 1]! <= from) j++; } else while (j + 1 < t.length && endOf(t[j + 1]!, ms) <= to) j++; idx[i] = j; } plan = { mode: 'map', at: (i) => idx[i]!, v: caps.get(k) ?? [], gaps };
          }
        }
      }
      const now = ex(); if (plan.mode === 'same') return now; if (plan.mode === 'none') return NaN; const j = plan.at(x.i), fresh = j !== prev; prev = j; if (j < 0 || (plan.gaps && !fresh)) return NaN; const v = plan.v[j]; return v === undefined ? NaN : v;
    };
  }
}
const OFF: Record<string, string> = {
  'request.financial': 'company figures are not available here', 'request.earnings': 'company figures are not available here', 'request.dividends': 'company figures are not available here', 'request.splits': 'company figures are not available here', 'request.economic': 'economic series are not available here', 'request.quandl': 'outside data is not available here', 'request.seed': 'outside data is not available here',
  'request.security_lower_tf': 'request.security_lower_tf is not supported yet: use request.security', 'strategy.risk.': 'only strategy.risk.allow_entry_in is supported',
};

function runNested(up: Ctx, c: Candle[], ms: number): Map<number, any[]> { const x = new Ctx(c, { ...up.o, barMs: ms, forming: false, maxSteps: (up.o.maxSteps ?? 30_000_000) - up.steps }, up.prog, true); x.caps = new Map(); x.out.mute = true; const run = new Compiler(x).program(); for (x.i = 0; x.i < x.n; x.i++) run(); up.steps += x.steps; return x.caps; }

/** Runs a script over these candles. Throws a PineError that names the line. */
export function execute(prog: Program, c: Candle[], o: PineOptions): PineOut {
  const x = new Ctx(c, o, prog, false); const run = new Compiler(x).program(); if (!c.length) throw new PineError(0, 'There are no candles yet.');
  try { for (x.i = 0; x.i < x.n; x.i++) { x.tick(); x.out.before(x); run(); x.out.after(x); } } catch (e) { if (e instanceof PineError) throw e; if (e instanceof RangeError || e instanceof TypeError) throw new PineError(x.line, 'this does not work with the value it got', x.col); throw e; }
  return x.out.finish(x);
}
