/** Pine source to tokens. Blocks are made by indentation, so the lexer also says where one opens and closes. */
export class PineError extends Error { constructor(public line: number, public text: string, public col = 0) { super(line ? `Line ${line}: ${text}` : text); this.name = 'PineError'; } }
export type TokType = 'num' | 'str' | 'color' | 'id' | 'op' | 'nl' | 'in' | 'out' | 'end';
export interface Tok { t: TokType; v: string; line: number; col: number }

export const MAX_SOURCE = 60_000;
const OPS = ['=>', ':=', '==', '!=', '<=', '>=', '+=', '-=', '*=', '/=', '%=', '+', '-', '*', '/', '%', '<', '>', '=', '?', ':', ',', '.', '(', ')', '[', ']'];
/** A line that ends with one of these goes on in the next line. */
const OPEN_END = new Set(['+', '-', '*', '/', '%', '<', '>', '=', ':=', '==', '!=', '<=', '>=', '?', ':', ',', 'and', 'or', 'not']);
/** And so does one whose next line starts with one of these. */
const OPEN_START = /^(\?|:(?!=)|\+(?!=)|\*|\/(?!\/)|%|==|!=|<|>|and\b|or\b|,|\))/;

export function versionOf(code: string): number { const m = /^\s*\/\/\s*@version\s*=\s*(\d+)/m.exec(code); return m ? Number(m[1]) : 0; }

export function lex(code: string): Tok[] {
  if (code.length > MAX_SOURCE) throw new PineError(0, 'The script is too long.');
  const out: Tok[] = [], lines = code.replace(/\r\n?/g, '\n').split('\n'), stack = [0]; let depth = 0, open = false;
  for (let n = 0; n < lines.length; n++) {
    const raw = lines[n]!, line = n + 1; let i = 0, width = 0; while (i < raw.length && (raw[i] === ' ' || raw[i] === '\t' || raw[i] === '\u00a0')) { width += raw[i] === '\t' ? 4 : 1; i++; }
    if (i >= raw.length || raw.startsWith('//', i)) continue;
    const last = out[out.length - 1], goesOn = depth > 0 || (last !== undefined && last.t === 'nl' && open && width > 0) || (last !== undefined && last.t === 'nl' && width > stack[stack.length - 1]! && width % 4 !== 0) || (last !== undefined && last.t === 'nl' && width > 0 && OPEN_START.test(raw.slice(i)));
    if (goesOn) { if (last?.t === 'nl') out.pop(); }
    else {
      if (width > stack[stack.length - 1]!) { stack.push(width); out.push({ t: 'in', v: '', line, col: 0 }); }
      else while (width < stack[stack.length - 1]!) { stack.pop(); if (width > stack[stack.length - 1]!) throw new PineError(line, 'this line is indented by a different amount than its block'); out.push({ t: 'out', v: '', line, col: 0 }); }
    }
    while (i < raw.length) {
      const c = raw[i]!, col = i; if (c === ' ' || c === '\t' || c === '\u00a0') { i++; continue; } if (c === '/' && raw[i + 1] === '/') break;
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(raw[i + 1] ?? ''))) { const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(raw.slice(i))!; out.push({ t: 'num', v: m[0], line, col }); i += m[0].length; continue; }
      if (/[A-Za-z_]/.test(c)) { const m = /^\w+/.exec(raw.slice(i))!; out.push({ t: 'id', v: m[0], line, col }); i += m[0].length; continue; }
      if (c === '"' || c === "'") {
        let s = '', j = i + 1; for (; j < raw.length && raw[j] !== c; j++) if (raw[j] === '\\' && j + 1 < raw.length) { j++; s += raw[j] === 'n' ? '\n' : raw[j] === 't' ? '\t' : raw[j]; } else s += raw[j];
        if (j >= raw.length) throw new PineError(line, 'a text is missing its closing quote', col); out.push({ t: 'str', v: s, line, col }); i = j + 1; continue;
      }
      if (c === '#') { const m = /^#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6})\b/.exec(raw.slice(i)); if (!m) throw new PineError(line, 'a colour is written #rrggbb', col); out.push({ t: 'color', v: m[0].toLowerCase(), line, col }); i += m[0].length; continue; }
      const op = OPS.find((o) => raw.startsWith(o, i)); if (!op) throw new PineError(line, `"${c}" is not understood`, col); if (op === '(' || op === '[') depth++; if ((op === ')' || op === ']') && depth > 0) depth--; out.push({ t: 'op', v: op, line, col }); i += op.length;
    }
    const e = out[out.length - 1]!; open = (e.t === 'op' || e.t === 'id') && OPEN_END.has(e.v); if (!depth) out.push({ t: 'nl', v: '', line, col: raw.length });
  }
  const line = lines.length; if (out.length && out[out.length - 1]!.t !== 'nl') out.push({ t: 'nl', v: '', line, col: 0 }); while (stack.length > 1) { stack.pop(); out.push({ t: 'out', v: '', line, col: 0 }); }
  out.push({ t: 'end', v: '', line, col: 0 }); return out;
}
