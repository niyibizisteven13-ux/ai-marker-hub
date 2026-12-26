import { lex, PineError, versionOf, type Tok } from './lex.js';

export type Node = { line: number; col: number } & (
  | { k: 'num'; v: number; int: boolean } | { k: 'str'; v: string } | { k: 'color'; v: string } | { k: 'bool'; v: boolean } | { k: 'id'; v: string }
  | { k: 'un'; op: string; a: Node } | { k: 'bin'; op: string; a: Node; b: Node } | { k: 'cond'; c: Node; a: Node; b: Node }
  | { k: 'at'; a: Node; n: Node } | { k: 'dot'; a: Node; name: string } | { k: 'call'; f: Node; args: Node[]; named: Array<[string, Node]>; type?: string } | { k: 'tuple'; items: Node[] }
  | { k: 'if'; c: Node; a: Stmt[]; b: Stmt[] | null } | { k: 'for'; v: string; from: Node; to: Node; by: Node | null; body: Stmt[] } | { k: 'forin'; i: string | null; v: string; of: Node; body: Stmt[] }
  | { k: 'while'; c: Node; body: Stmt[] } | { k: 'switch'; on: Node | null; cases: Array<{ when: Node | null; body: Stmt[] }> });
export interface Param { name: string; type: string; def: Node | null }
export type Stmt = { line: number; col: number } & (
  | { s: 'expr'; e: Node } | { s: 'decl'; name: string; type: string; keep: boolean; e: Node } | { s: 'tuple'; names: string[]; e: Node } | { s: 'set'; to: Node; op: string; e: Node }
  | { s: 'fn'; name: string; method: boolean; params: Param[]; body: Stmt[] } | { s: 'type'; name: string; fields: Param[] } | { s: 'enum'; name: string; items: Array<[string, string]> } | { s: 'break' } | { s: 'continue' });
export interface Program { version: number; body: Stmt[] }

const BIN: Record<string, number> = { or: 1, and: 2, '==': 3, '!=': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6 };
const QUAL = new Set(['const', 'input', 'simple', 'series']);
const RESERVED = new Set(['if', 'else', 'for', 'while', 'switch', 'var', 'varip', 'and', 'or', 'not', 'true', 'false', 'to', 'by', 'in', 'break', 'continue', 'import', 'export', 'type', 'method', 'enum']);

export function parse(code: string): Program {
  const t = lex(code); let p = 0, deep = 0; const version = versionOf(code);
  const cur = (): Tok => t[p]!, peek = (n = 1): Tok => t[Math.min(p + n, t.length - 1)]!;
  const is = (v: string, q = cur()) => (q.t === 'op' || q.t === 'id') && q.v === v;
  const fail = (m: string, q = cur()): never => { throw new PineError(q.line, m, q.col); };
  const said = (q: Tok) => (q.t === 'nl' || q.t === 'end' ? 'the end of the line' : q.t === 'in' ? 'an indented line' : q.t === 'out' ? 'the end of the block' : `"${q.v}"`);
  const eat = (v: string): Tok => { if (!is(v)) fail(`expected "${v}" before ${said(cur())}`); return t[p++]!; };
  const name = (what = 'a name'): string => { const q = cur(); if (q.t !== 'id' || RESERVED.has(q.v)) fail(`${what} is expected, not ${said(q)}`); p++; return q.v; };
  const guard = <T>(f: () => T): T => { if (++deep > 120) fail('this is nested too deeply'); try { return f(); } finally { deep--; } };
  const here = (q = cur()) => ({ line: q.line, col: q.col });

  const expr = (): Node => guard(() => {
    const q = cur(); if (q.t === 'id') { if (q.v === 'if') return ifNode(); if (q.v === 'for') return forNode(); if (q.v === 'while') return whileNode(); if (q.v === 'switch') return switchNode(); }
    const c = bin(0); if (!is('?')) return c; p++; const a = expr(); eat(':'); return { k: 'cond', c, a, b: expr(), ...here(q) };
  });
  const bin = (min: number): Node => { let a = unary(); for (;;) { const q = cur(), pr = q.t === 'op' || q.t === 'id' ? BIN[q.v] : undefined; if (!pr || pr <= min) return a; p++; a = { k: 'bin', op: q.v, a, b: bin(pr), ...here(q) }; } };
  const unary = (): Node => { const q = cur(); if (is('-') || is('+') || is('not')) { p++; const a = guard(q.v === 'not' ? () => bin(2) : unary); return { k: 'un', op: q.v, a, ...here(q) }; } return post(prim()); };
  /** `<float>` or `<string, float>` after a function's name: only when a call follows, else it is "less than". */
  const template = (): string | null => { if (!is('<')) return null; let j = p + 1, d = 1; for (; j < t.length && d; j++) { const q = t[j]!; if (q.t === 'op' && q.v === '<') d++; else if (q.t === 'op' && q.v === '>') d--; else if (!(q.t === 'id' || (q.t === 'op' && [',', '.', '[', ']'].includes(q.v)))) return null; } if (d || !is('(', t[j])) return null; const s = t.slice(p + 1, j - 1).map((q) => q.v).join(''); p = j; return s; };
  const post = (a0: Node): Node => {
    let a = a0;
    for (;;) {
      const q = cur();
      if (is('.') && peek().t === 'id') { p++; a = { k: 'dot', a, name: t[p++]!.v, ...here(q) }; continue; }
      if (is('[')) { p++; const n = expr(); eat(']'); a = { k: 'at', a, n, ...here(q) }; continue; }
      if (a.k === 'id' || a.k === 'dot') { const type = template(); if (is('(')) { a = call(a, type ?? undefined); continue; } }
      return a;
    }
  };
  const call = (f: Node, type?: string): Node => { const q = eat('('), args: Node[] = [], named: Array<[string, Node]> = []; while (!is(')')) { if (cur().t === 'id' && is('=', peek())) { const n = cur().v; p += 2; named.push([n, expr()]); } else { if (named.length) fail('arguments without a name come first'); args.push(expr()); } if (!is(')')) eat(','); } p++; return { k: 'call', f, args, named, ...(type ? { type } : {}), line: f.line || q.line, col: f.col }; };
  const prim = (): Node => {
    const q = cur(); if (q.t === 'num') { p++; return { k: 'num', v: Number(q.v), int: !/[.eE]/.test(q.v), ...here(q) }; } if (q.t === 'str') { p++; return { k: 'str', v: q.v, ...here(q) }; } if (q.t === 'color') { p++; return { k: 'color', v: q.v, ...here(q) }; }
    if (is('(')) { p++; const e = expr(); eat(')'); return e; } if (is('[')) { p++; const items: Node[] = []; while (!is(']')) { items.push(expr()); if (!is(']')) eat(','); } p++; return { k: 'tuple', items, ...here(q) }; }
    if (q.t === 'id') { if (q.v === 'true' || q.v === 'false') { p++; return { k: 'bool', v: q.v === 'true', ...here(q) }; } if (RESERVED.has(q.v)) fail(`"${q.v}" cannot be here`); p++; return { k: 'id', v: q.v, ...here(q) }; }
    return fail(`something is missing before ${said(q)}`);
  };
  const endLine = () => { if (cur().t === 'nl') p++; else if (cur().t !== 'end' && cur().t !== 'out') fail(`${said(cur())} cannot be here`); };
  const block = (): Stmt[] => { if (cur().t !== 'nl') { const s = line(); return s; } p++; if (cur().t !== 'in') fail('an indented block is expected here'); p++; const out: Stmt[] = []; while (cur().t !== 'out' && cur().t !== 'end') out.push(...line()); if (cur().t === 'out') p++; return out; };
  /** A block that is the value of an expression: the line has already ended when it closes. */
  let closed = false;
  const ifNode = (): Node => { const q = eat('if'), c = expr(), a = block(); let b: Stmt[] | null = null; if (is('else')) { const e = cur(); p++; if (is('if')) { const n = ifNode(); b = [{ s: 'expr', e: n, ...here(e) }]; } else b = block(); } closed = true; return { k: 'if', c, a, b, ...here(q) }; };
  const forNode = (): Node => {
    const q = eat('for'); let i: string | null = null, v: string; if (is('[')) { p++; i = name(); eat(','); v = name(); eat(']'); } else v = name();
    if (is('in')) { p++; const of = expr(), body = block(); closed = true; return { k: 'forin', i, v, of, body, ...here(q) }; } eat('='); const from = expr(); eat('to'); const to = expr(); let by: Node | null = null; if (is('by')) { p++; by = expr(); } const body = block(); closed = true; return { k: 'for', v, from, to, by, body, ...here(q) };
  };
  const whileNode = (): Node => { const q = eat('while'), c = expr(), body = block(); closed = true; return { k: 'while', c, body, ...here(q) }; };
  const switchNode = (): Node => { const q = eat('switch'), on = cur().t === 'nl' ? null : expr(); if (cur().t !== 'nl') fail('the cases of a switch go on their own lines'); p++; if (cur().t !== 'in') fail('the cases of a switch are indented'); p++; const cases: Array<{ when: Node | null; body: Stmt[] }> = []; while (cur().t !== 'out' && cur().t !== 'end') { const when = is('=>') ? null : expr(); eat('=>'); cases.push({ when, body: block() }); } if (cur().t === 'out') p++; closed = true; return { k: 'switch', on, cases, ...here(q) }; };

  /** Reads a type if one stands here and a name follows it: `float x`, `array<float> x`, `series int[] x`. */
  const typeAt = (from: number): { type: string; next: number } | null => {
    let j = from; while (t[j]?.t === 'id' && QUAL.has(t[j]!.v) && t[j + 1]?.t === 'id') j++; const q = t[j]; if (!q || q.t !== 'id' || RESERVED.has(q.v)) return j > from ? { type: '', next: j } : null; let k = j + 1, s = q.v;
    while (is('.', t[k]) && t[k + 1]?.t === 'id') { s += `.${t[k + 1]!.v}`; k += 2; }
    if (is('<', t[k])) { let d = 1, m = k + 1; for (; m < t.length && d; m++) { if (is('<', t[m])) d++; else if (is('>', t[m])) d--; else if (t[m]!.t !== 'id' && !is(',', t[m]) && !is('.', t[m]) && !is('[', t[m]) && !is(']', t[m])) return null; } if (d) return null; s += t.slice(k, m).map((x) => x.v).join(''); k = m; }
    if (is('[', t[k]) && is(']', t[k + 1])) { s = `array<${s}>`; k += 2; }
    if (t[k]?.t === 'id' && !RESERVED.has(t[k]!.v)) return { type: s, next: k }; return j > from ? { type: '', next: j } : null;
  };
  const params = (): Param[] => { eat('('); const out: Param[] = []; while (!is(')')) { const ty = typeAt(p); if (ty) p = ty.next; const n = name('a parameter'); let def: Node | null = null; if (is('=')) { p++; def = expr(); } out.push({ name: n, type: ty?.type ?? '', def }); if (!is(')')) eat(','); } p++; return out; };
  const isFn = (): boolean => { if (cur().t !== 'id' || !is('(', peek())) return false; let d = 0, j = p + 1; for (; j < t.length; j++) { if (is('(', t[j])) d++; else if (is(')', t[j]) && !--d) break; } return is('=>', t[j + 1]); };
  const fields = (type: boolean): Param[] | Array<[string, string]> => { if (cur().t !== 'nl') fail('the fields go on their own lines'); p++; if (cur().t !== 'in') fail('the fields are indented'); p++; const f: Param[] = [], en: Array<[string, string]> = []; while (cur().t !== 'out' && cur().t !== 'end') { if (type) { if (is('varip')) p++; const ty = typeAt(p); if (!ty) fail('a field needs its type and name'); p = ty!.next; const n = name(); let def: Node | null = null; if (is('=')) { p++; def = expr(); } f.push({ name: n, type: ty!.type, def }); } else { const n = name(); let title = n; if (is('=')) { p++; if (cur().t !== 'str') fail('the title of an enum value is a text'); title = t[p++]!.v; } en.push([n, title]); } endLine(); } if (cur().t === 'out') p++; return type ? f : en; };

  const one = (): Stmt => {
    const q = cur(), at = here(q); closed = false;
    if (q.t === 'in') fail('this line is indented, but no block starts here'); if (is('break')) { p++; return { s: 'break', ...at }; } if (is('continue')) { p++; return { s: 'continue', ...at }; }
    if (is('import')) fail('libraries cannot be imported here: paste the functions you need into the script'); if (is('export')) p++;
    if (is('type') && peek().t === 'id' && peek(2).t === 'nl') { p++; const n = name(); const f = fields(true) as Param[]; closed = true; return { s: 'type', name: n, fields: f, ...at }; }
    if (is('enum') && peek().t === 'id' && peek(2).t === 'nl') { p++; const n = name(); const f = fields(false) as Array<[string, string]>; closed = true; return { s: 'enum', name: n, items: f, ...at }; }
    let method = false; if (is('method') && peek().t === 'id') { p++; method = true; }
    if (isFn()) { const n = name(), ps = params(); eat('=>'); const multi = cur().t === 'nl', body = block(); closed = closed || multi || t[p - 1]!.t === 'nl'; return { s: 'fn', name: n, method, params: ps, body, ...at }; } if (method) fail('a method is written: method name(type this) =>');
    let keep = false; if (is('var') || is('varip')) { keep = true; p++; }
    if (is('[')) { let j = p + 1; while (t[j]!.t === 'id' || is(',', t[j])) j++; if (is(']', t[j]) && is('=', t[j + 1])) { p++; const names: string[] = []; while (!is(']')) { names.push(name()); if (!is(']')) eat(','); } p += 2; return { s: 'tuple', names, e: expr(), ...at }; } }
    const ty = typeAt(p); if (ty && is('=', t[ty.next + 1])) { p = ty.next; const n = name(); eat('='); return { s: 'decl', name: n, type: ty.type, keep, e: expr(), ...at }; }
    if (cur().t === 'id' && is('=', peek())) { const n = name(); p++; return { s: 'decl', name: n, type: '', keep, e: expr(), ...at }; } if (keep) fail('var needs a name and a first value');
    const e = expr(); if ([':=', '+=', '-=', '*=', '/=', '%='].some((o) => is(o))) { if (e.k !== 'id' && e.k !== 'dot') fail('only a variable or a field can be changed'); const op = t[p++]!.v; return { s: 'set', to: e, op, e: expr(), ...at }; }
    return { s: 'expr', e, ...at };
  };
  const line = (): Stmt[] => { const out: Stmt[] = []; for (;;) { out.push(one()); if (is(',')) { p++; continue; } if (closed && !(cur().t === 'nl')) return out; endLine(); return out; } };

  const body: Stmt[] = []; while (cur().t !== 'end') { if (cur().t === 'nl') { p++; continue; } body.push(...line()); } if (!body.length) throw new PineError(0, 'The script is empty.'); return { version, body };
}
