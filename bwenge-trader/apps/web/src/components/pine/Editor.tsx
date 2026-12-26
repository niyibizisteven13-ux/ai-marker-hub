import '@fontsource-variable/geist-mono';
import { useEffect, useRef } from 'react';
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { bracketMatching, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { lintGutter, setDiagnostics } from '@codemirror/lint';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
import { EditorState, type Extension, type Range } from '@codemirror/state';
import { Decoration, drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, hoverTooltip, keymap, lineNumbers, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { colorOf, inks, pine, signature } from '../../lib/pineLang.js';
import type { PineFault } from '../../lib/pine.js';

const theme = EditorView.theme({
  '&': { height: '100%', color: '#fff', backgroundColor: '#000', fontSize: '13px' }, '&.cm-focused': { outline: 'none' }, '.cm-scroller': { fontFamily: "'Geist Mono Variable', ui-monospace, monospace", lineHeight: '1.6' }, '.cm-content': { caretColor: '#fff', padding: '8px 0 40px' }, '.cm-line': { padding: '0 16px 0 8px' },
  '.cm-gutters': { backgroundColor: '#000', color: '#757575', border: '0', paddingLeft: '4px' }, '.cm-lineNumbers .cm-gutterElement': { padding: '0 6px 0 8px', minWidth: '30px' }, '.cm-activeLineGutter': { backgroundColor: 'transparent', color: '#fff' }, '.cm-activeLine': { backgroundColor: 'rgba(255,255,255,.045)' }, '.cm-gutter-lint': { width: '10px' }, '.cm-lint-marker': { width: '6px', height: '6px', padding: '0', marginTop: '8px' }, '.cm-lint-marker-error': { content: '""', borderRadius: '50%', background: '#ff6b6b' },
  '.cm-cursor': { borderLeftColor: '#fff', borderLeftWidth: '2px' }, '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: '#2b3a4d' }, '.cm-selectionMatch': { backgroundColor: 'rgba(255,255,255,.12)' }, '&.cm-focused .cm-matchingBracket': { backgroundColor: 'rgba(255,255,255,.18)', color: 'inherit' },
  '.cm-lintRange-error': { backgroundImage: 'none', textDecoration: 'underline wavy #ff6b6b 1px', textUnderlineOffset: '4px' }, '.cm-tooltip': { backgroundColor: '#141414', border: '1px solid #2c2c2c', borderRadius: '8px', color: '#fff', overflow: 'hidden' }, '.cm-tooltip.cm-tooltip-autocomplete > ul': { fontFamily: 'inherit', maxHeight: '224px' }, '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '4px 10px', lineHeight: '1.5' }, '.cm-tooltip-autocomplete ul li[aria-selected]': { background: '#2a2a2a', color: '#fff' }, '.cm-completionIcon': { display: 'none' }, '.cm-completionMatchedText': { textDecoration: 'none', fontWeight: '600' }, '.cm-completionDetail': { color: '#9a9a9a', fontStyle: 'normal', marginLeft: '6px' },
  '.cm-diagnostic': { borderLeft: '0', padding: '7px 10px', fontFamily: 'var(--font)' }, '.cm-sig': { padding: '6px 10px', maxWidth: '520px', fontFamily: "'Geist Mono Variable', monospace", fontSize: '12px' }, '.cm-sw': { display: 'inline-block', width: '9px', height: '9px', borderRadius: '2px', marginRight: '5px', boxShadow: '0 0 0 1px rgba(255,255,255,.25)' },
  '.cm-panels': { backgroundColor: '#0f0f0f', color: '#fff', borderColor: '#1e1e1e' }, '.cm-panel.cm-search': { padding: '8px 12px', fontFamily: 'var(--font)' }, '.cm-panel.cm-search input, .cm-panel.cm-search button': { background: '#1a1a1a', color: '#fff', border: '1px solid #2c2c2c', borderRadius: '6px', backgroundImage: 'none', padding: '4px 8px' }, '.cm-panel.cm-search label': { fontSize: '12px' }, '.cm-searchMatch': { backgroundColor: 'rgba(230,184,74,.35)' },
}, { dark: true });

/** A small square of the colour itself, beside its name. */
class Swatch extends WidgetType { constructor(readonly c: string) { super(); } override eq(o: Swatch) { return o.c === this.c; } override toDOM() { const e = document.createElement('span'); e.className = 'cm-sw'; e.style.background = this.c; e.setAttribute('aria-hidden', 'true'); return e; } }
const swatches = ViewPlugin.fromClass(class { deco: DecorationSet; constructor(v: EditorView) { this.deco = this.make(v); } update(u: ViewUpdate) { if (u.docChanged || u.viewportChanged) this.deco = this.make(u.view); }
  make(v: EditorView) { const out: Array<Range<Decoration>> = []; for (const { from, to } of v.visibleRanges) for (const m of v.state.sliceDoc(from, to).matchAll(/\bcolor\.[a-z]+\b(?!\s*\()|#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?\b/g)) { const c = colorOf(m[0]); if (c) out.push(Decoration.widget({ widget: new Swatch(c), side: -1 }).range(from + m.index)); } return Decoration.set(out); } }, { decorations: (x) => x.deco });
const hints = hoverTooltip((v, pos) => { const l = v.state.doc.lineAt(pos); for (const m of l.text.matchAll(/[A-Za-z_][\w.]*/g)) { const a = l.from + m.index, b = a + m[0].length; if (pos < a || pos > b) continue; const sig = signature(m[0]); return sig ? { pos: a, end: b, above: true, create: () => { const dom = document.createElement('div'); dom.className = 'cm-sig'; dom.textContent = sig; return { dom }; } } : null; } return null; });

/** The code. `doc` opens another script; changing `code` from outside (the AI, for instance) is one step that Ctrl Z takes back. */
export default function Editor({ doc, code, fault, onChange, onSave, onRun, jump }: { doc: number; code: string; fault: PineFault | null; onChange: (c: string) => void; onSave: () => void; onRun: () => void; /** Go to a line; a new object each time. */ jump: { line: number; col: number } | null }) {
  const host = useRef<HTMLDivElement>(null), view = useRef<EditorView | null>(null), on = useRef({ onChange, onSave, onRun }); on.current = { onChange, onSave, onRun };
  useEffect(() => {
    const ext: Extension[] = [
      keymap.of([{ key: 'Mod-s', preventDefault: true, run: () => { on.current.onSave(); return true; } }, { key: 'Mod-Enter', preventDefault: true, run: () => { on.current.onRun(); return true; } }]),
      lineNumbers(), highlightActiveLineGutter(), lintGutter(), history(), drawSelection(), indentUnit.of('    '), EditorState.tabSize.of(4), bracketMatching(), closeBrackets(), autocompletion({ icons: false }), highlightActiveLine(), highlightSelectionMatches(), search({ top: true }), keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...completionKeymap, indentWithTab]),
      pine(), syntaxHighlighting(inks), swatches, hints, theme, EditorView.contentAttributes.of({ 'aria-label': 'Pine script', spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' }), EditorView.updateListener.of((u) => { if (u.docChanged) on.current.onChange(u.state.doc.toString()); }),
    ];
    const v = new EditorView({ parent: host.current!, state: EditorState.create({ doc: code, extensions: ext }) }); view.current = v; return () => { v.destroy(); view.current = null; };
  }, [doc]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const v = view.current; if (v && v.state.doc.toString() !== code) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: code }, userEvent: 'input' }); }, [code]);
  useEffect(() => { const v = view.current; if (!v) return; const d = v.state.doc; if (!fault || fault.line < 1 || fault.line > d.lines) { v.dispatch(setDiagnostics(v.state, [])); return; } const l = d.line(fault.line), from = Math.min(l.to, l.from + Math.max(0, (fault.col || 1) - 1)), word = /^[\w.]+/.exec(d.sliceString(from, l.to))?.[0].length ?? 1; v.dispatch(setDiagnostics(v.state, [{ from: from === l.to ? l.from : from, to: Math.min(l.to, from + word), severity: 'error', message: fault.text }])); }, [fault, doc]);
  useEffect(() => { const v = view.current; if (!v || !jump || jump.line < 1 || jump.line > v.state.doc.lines) return; const l = v.state.doc.line(jump.line); v.dispatch({ selection: { anchor: Math.min(l.to, l.from + Math.max(0, jump.col - 1)) }, effects: EditorView.scrollIntoView(l.from, { y: 'center' }) }); v.focus(); }, [jump]);
  return <div className="pine-code" ref={host} />;
}
