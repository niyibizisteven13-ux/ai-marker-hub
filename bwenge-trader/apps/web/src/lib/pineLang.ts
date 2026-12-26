import { completeFromList, type Completion } from '@codemirror/autocomplete';
import { HighlightStyle, LanguageSupport, StreamLanguage, type StreamParser } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { pineFunctions, PINE_COLORS } from '@bwenge/engine';

const FN = new Map(pineFunctions().map((f) => [f.name, f.args]));
const WORDS = 'if else for to by in while switch break continue var varip and or not true false type method enum import export'.split(' '), TYPES = 'int float bool string color line label box table linefill polyline array matrix map series simple const input'.split(' ');
export const VARS = 'open high low close volume hl2 hlc3 ohlc4 hlcc4 time time_close timenow bar_index last_bar_index year month dayofmonth dayofweek hour minute second na syminfo.tickerid syminfo.ticker syminfo.mintick syminfo.type syminfo.currency timeframe.period timeframe.multiplier timeframe.isintraday timeframe.isdaily barstate.islast barstate.isfirst barstate.isconfirmed barstate.isrealtime strategy.long strategy.short strategy.position_size strategy.position_avg_price strategy.equity strategy.netprofit strategy.openprofit strategy.closedtrades strategy.percent_of_equity strategy.cash strategy.fixed strategy.commission.percent ta.tr ta.vwap ta.obv plot.style_line plot.style_linebr plot.style_stepline plot.style_histogram plot.style_columns plot.style_area plot.style_circles plot.style_cross hline.style_solid hline.style_dashed hline.style_dotted shape.triangleup shape.triangledown shape.labelup shape.labeldown shape.arrowup shape.arrowdown shape.circle shape.cross location.abovebar location.belowbar location.top location.bottom location.absolute size.tiny size.small size.normal size.large extend.right extend.left extend.both extend.none line.style_solid line.style_dashed line.style_dotted label.style_label_up label.style_label_down position.top_right position.top_left position.bottom_right position.bottom_left format.price format.volume format.percent barmerge.gaps_off barmerge.lookahead_off'.split(' ');
const VAR = new Set(VARS), WORD = new Set(WORDS), TYPE = new Set(TYPES);

/** What each word is, for its colour. */
const parser: StreamParser<{ quote: string | null }> = {
  name: 'pine', startState: () => ({ quote: null }),
  token(s) {
    if (s.eatSpace()) return null; if (s.match('//')) { s.skipToEnd(); return 'comment'; }
    const q = s.peek(); if (q === '"' || q === "'") { s.next(); let c: string | void; while ((c = s.next())) { if (c === '\\') s.next(); else if (c === q) break; } return 'string'; }
    if (s.match(/^#[0-9a-fA-F]{6,8}\b/)) return 'color'; if (s.match(/^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i)) return 'number';
    const m = s.match(/^[A-Za-z_][\w]*(\.[A-Za-z_]\w*)*/) as RegExpMatchArray | null;
    if (m) { const w = m[0]; if (WORD.has(w)) return 'keyword'; if (/^color\.\w+$/.test(w) && PINE_COLORS[w.slice(6)]) return 'color'; const call = s.match(/^\s*(<[^>()]*>)?\s*\(/, false); if (call && FN.has(w)) return 'builtin'; if (call) return 'function'; if (TYPE.has(w)) return 'typeName'; return VAR.has(w) ? 'constant' : 'variableName'; }
    if (s.match(/^(:=|=>|==|!=|<=|>=|[-+*/%]=|[-+*/%<>=?:])/)) return 'operator'; s.next(); return null;
  },
  languageData: { commentTokens: { line: '//' }, closeBrackets: { brackets: ['(', '[', '"', "'"] }, indentOnInput: /^\s*else$/ },
  tokenTable: { color: t.color, builtin: t.standard(t.function(t.variableName)), function: t.function(t.variableName), constant: t.constant(t.variableName) },
};
/** Few colours: what the script says stays white, what the language gives is tinted. */
export const inks = HighlightStyle.define([
  { tag: t.comment, color: '#8a8a8a' }, { tag: t.keyword, color: '#c9a5f7' }, { tag: t.typeName, color: '#c9a5f7' }, { tag: t.standard(t.function(t.variableName)), color: '#7db7ff' }, { tag: t.function(t.variableName), color: '#ffffff' },
  { tag: t.constant(t.variableName), color: '#9fd3d8' }, { tag: t.string, color: '#8fd6a8' }, { tag: t.number, color: '#f2b98a' }, { tag: t.color, color: '#f2b98a' }, { tag: t.operator, color: '#b8b8b8' }, { tag: t.variableName, color: '#ffffff' },
]);
/** "ta.sma(source, length)" */
export const signature = (name: string) => { const a = FN.get(name); return a ? `${name}(${a.join(', ')})` : null; };
const options: Completion[] = [
  ...[...FN].map(([label, args]): Completion => ({ label, type: 'function', detail: `(${args.slice(0, 5).join(', ')}${args.length > 5 ? ', …' : ''})`, apply: `${label}(` })),
  ...VARS.map((label): Completion => ({ label, type: 'variable' })), ...WORDS.map((label): Completion => ({ label, type: 'keyword' })), ...Object.keys(PINE_COLORS).map((c): Completion => ({ label: `color.${c}`, type: 'constant' })),
];
const known = completeFromList(options);
export const pine = () => { const lang = StreamLanguage.define(parser); return new LanguageSupport(lang, [lang.data.of({ autocomplete: (x: Parameters<typeof known>[0]) => { const w = x.matchBefore(/[\w.]+/); if (!w || (!x.explicit && w.text.length < 2)) return null; const line = x.state.doc.lineAt(x.pos).text.slice(0, x.pos - x.state.doc.lineAt(x.pos).from); if (line.includes('//')) return null; return { from: w.from, options, validFor: /^[\w.]*$/ }; } })]); };
export const colorOf = (w: string): string | null => (w.startsWith('#') ? w : PINE_COLORS[w.replace(/^color\./, '')] ?? null);
