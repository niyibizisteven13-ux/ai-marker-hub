/**
 * Chart indicators ("studies", TradingView's word): their definitions, settings and maths. Pure: no React and no chart library.
 * Overlays are drawn on the price chart; the others get their own pane under it.
 */
import { adx, atr, ema, macd, rsi, sma, type Candle, type PineLevel, type PineOut } from '@bwenge/engine';
import { LIBRARY } from './studyLib.js';

export type StudyId = string;
export type PlotKind = 'line' | 'hist' | 'dots' | 'area';
export type StudyGroup = 'Moving averages' | 'Trend lines' | 'Bands and channels' | 'Volume' | 'Oscillators' | 'Volatility and trend';
export interface ParamDef { key: string; label: string; def: number; min: number; max: number; step: number }
export interface StudyDef { id: StudyId; name: string; short: string; group: StudyGroup; pane: boolean; about: string; params: ParamDef[]; plots: Array<{ key: string; label: string; color: string; kind?: PlotKind }>; levels?: number[];
  /** Library studies: the values of each plot. */ calc?: (c: Candle[], p: (k: string) => number) => Record<string, number[]>; /** Needs volume. */ vol?: boolean; /** Its line has breaks. */ gaps?: boolean; /** Needs candles shorter than a day. */ intraday?: boolean; /** Bars coloured by rising and falling. */ rise?: boolean; /** Its values are in the market's own price. */ price?: boolean; digits?: number }
export interface Study { uid: string; id: StudyId; params: Record<string, number>; colors: Record<string, string>; hidden?: boolean; /** A person's own script. */ code?: string; name?: string; /** The script draws in its own pane. */ own?: boolean; /** Changed script settings, by key. */ inputs?: Record<string, string | number | boolean> }
export interface Plot { key: string; label: string; color: string; kind: PlotKind; /** The line breaks where values are missing. */ gaps?: boolean; values: Array<number | null>; /** Per-bar colours (histograms). */ barColors?: Array<string | undefined>; width?: number; step?: boolean; base?: number }
export interface Output { plots: Plot[]; levels: number[]; note?: string; digits: number; /** What a script drew, with the candles it ran on. */ pine?: { out: PineOut; candles: Candle[] }; lines?: PineLevel[]; bad?: boolean }
/** One script on one chart. */
export interface ScriptRun { out?: PineOut; error?: { line: number; text: string }; candles: Candle[] }

export const MAX_STUDIES = 25;
const P = (key: string, label: string, def: number, min = 1, max = 500, step = 1): ParamDef => ({ key, label, def, min, max, step });
export const STUDIES: StudyDef[] = [
  { id: 'ema', name: 'Exponential moving average', short: 'EMA', group: 'Moving averages', pane: false, about: 'Average price that reacts faster to new candles.', params: [P('length', 'Length', 20)], plots: [{ key: 'v', label: 'EMA', color: '#e6b84a' }] },
  { id: 'sma', name: 'Simple moving average', short: 'SMA', group: 'Moving averages', pane: false, about: 'Plain average of the last closes.', params: [P('length', 'Length', 50)], plots: [{ key: 'v', label: 'SMA', color: '#60a5fa' }] },
  { id: 'vwap', name: 'VWAP (daily)', short: 'VWAP', group: 'Moving averages', pane: false, about: 'Volume-weighted average price since 00:00 UTC.', params: [], plots: [{ key: 'v', label: 'VWAP', color: '#f472b6' }] },
  { id: 'bb', name: 'Bollinger Bands', short: 'BB', group: 'Bands and channels', pane: false, about: 'An average with bands a number of standard deviations away.', params: [P('length', 'Length', 20), P('mult', 'Deviations', 2, 0.5, 5, 0.1)], plots: [{ key: 'mid', label: 'Basis', color: '#e6b84a' }, { key: 'up', label: 'Upper', color: '#60a5fa' }, { key: 'lo', label: 'Lower', color: '#60a5fa' }] },
  { id: 'donchian', name: 'Donchian channel', short: 'DC', group: 'Bands and channels', pane: false, about: 'Highest high and lowest low of the last candles.', params: [P('length', 'Length', 20)], plots: [{ key: 'up', label: 'Upper', color: '#22c59a' }, { key: 'mid', label: 'Middle', color: '#94a3b8' }, { key: 'lo', label: 'Lower', color: '#f05252' }] },
  { id: 'volume', name: 'Volume', short: 'Vol', group: 'Volume', pane: true, about: 'Traded volume per candle, with its average.', params: [P('length', 'Average length', 20)], plots: [{ key: 'v', label: 'Volume', color: '#64748b', kind: 'hist' }, { key: 'ma', label: 'Average', color: '#e6b84a' }] },
  { id: 'rsi', name: 'Relative strength index', short: 'RSI', group: 'Oscillators', pane: true, about: 'Momentum from 0 to 100; above 70 is stretched up, below 30 stretched down.', params: [P('length', 'Length', 14)], plots: [{ key: 'v', label: 'RSI', color: '#a78bfa' }], levels: [70, 50, 30] },
  { id: 'macd', name: 'MACD', short: 'MACD', group: 'Oscillators', pane: true, about: 'The gap between a fast and a slow average, its signal line and the histogram.', params: [P('fast', 'Fast', 12), P('slow', 'Slow', 26), P('signal', 'Signal', 9)], plots: [{ key: 'hist', label: 'Histogram', color: '#94a3b8', kind: 'hist' }, { key: 'macd', label: 'MACD', color: '#3b82f6' }, { key: 'signal', label: 'Signal', color: '#f59e0b' }], levels: [0] },
  { id: 'stoch', name: 'Stochastic', short: 'Stoch', group: 'Oscillators', pane: true, about: 'Where the close sits in the recent range, 0 to 100.', params: [P('k', '%K length', 14), P('smooth', '%K smoothing', 3, 1, 50), P('d', '%D length', 3, 1, 50)], plots: [{ key: 'k', label: '%K', color: '#3b82f6' }, { key: 'd', label: '%D', color: '#f59e0b' }], levels: [80, 20] },
  { id: 'cci', name: 'Commodity channel index', short: 'CCI', group: 'Oscillators', pane: true, about: 'Distance from the average in units of normal deviation; ±100 are the usual extremes.', params: [P('length', 'Length', 20)], plots: [{ key: 'v', label: 'CCI', color: '#22d3ee' }], levels: [100, 0, -100] },
  { id: 'atr', name: 'Average true range', short: 'ATR', group: 'Volatility and trend', pane: true, about: 'How far price moves in a typical candle (useful for stop size).', params: [P('length', 'Length', 14)], plots: [{ key: 'v', label: 'ATR', color: '#f472b6' }] },
  { id: 'adx', name: 'Average directional index', short: 'ADX', group: 'Volatility and trend', pane: true, about: 'Trend strength, not direction: above 25 trending, below 20 ranging.', params: [P('length', 'Length', 14)], plots: [{ key: 'v', label: 'ADX', color: '#e6b84a' }], levels: [25, 20] },
  ...LIBRARY,
];
/** The person's own scripts: not in the list, because each one names its own plots. */
const SCRIPT: StudyDef = { id: 'script', name: 'Script', short: 'Script', group: 'Trend lines', pane: false, about: 'Your own script.', params: [], plots: [] };
const BY_ID = new Map([...STUDIES, SCRIPT].map((s) => [s.id, s]));
export const studyDef = (id: StudyId): StudyDef => BY_ID.get(id) ?? SCRIPT;
export const nameOf = (s: Study) => s.name ?? studyDef(s.id).name;
/** Does it get its own pane under the price? */
export const paneOf = (s: Study) => (s.code !== undefined ? s.own === true : studyDef(s.id).pane);
export const makeScript = (code: string, name: string, own: boolean, uid?: string): Study => ({ uid: uid ?? makeStudy('sma').uid, id: 'script', params: {}, colors: {}, code, name: name.slice(0, 60) || 'Script', own });
/** The lines of a script, moved onto the candles the chart shows now (older ones may have been loaded since it ran). */
export function fromPine(run: ScriptRun | undefined, c: Candle[], priceDigits: number, own: boolean): Output {
  const out = run?.out, digits = out?.digits ?? (own ? Math.min(priceDigits, 2) : priceDigits); if (!out || !run) return { plots: [], levels: [], digits, ...(run?.error ? { bad: true, note: run.error.line ? `Line ${run.error.line}: ${run.error.text}` : run.error.text } : {}) };
  const first = run.candles[0]?.time ?? 0; let lo = 0, hi = c.length; while (lo < hi) { const m = (lo + hi) >> 1; if (c[m]!.time < first) lo = m + 1; else hi = m; } const pad = lo, shift = <T,>(v: T[], e: T) => (pad ? [...new Array<T>(pad).fill(e), ...v] : v);
  return { digits, levels: [], lines: out.levels, pine: { out, candles: run.candles }, plots: out.plots.flatMap((p, i): Plot[] => (p.hidden ? [] : [{ key: `p${i}`, label: p.title, color: p.color, width: p.width, base: p.base, kind: p.style === 'histogram' || p.style === 'columns' ? 'hist' : p.style === 'circles' || p.style === 'cross' ? 'dots' : p.style === 'area' ? 'area' : 'line', ...(p.style === 'stepline' ? { step: true } : {}), ...(p.style === 'linebr' || p.colors?.includes(null) ? { gaps: true } : {}), values: shift<number | null>(p.values.map((v, k) => (Number.isFinite(v) && (!p.colors || p.colors[k]) ? v : null)), null), ...(p.colors ? { barColors: shift<string | undefined>(p.colors.map((x) => x ?? undefined), undefined) } : {}) }])) };
}
export const STUDY_GROUPS: StudyGroup[] = ['Moving averages', 'Trend lines', 'Bands and channels', 'Volume', 'Oscillators', 'Volatility and trend'];

let n = 0;
/** A new study with its default settings and colours. */
export function makeStudy(id: StudyId, params: Record<string, number> = {}): Study {
  const d = studyDef(id); return { uid: `s${Date.now().toString(36)}${(n++).toString(36)}`, id, params: Object.fromEntries(d.params.map((p) => [p.key, clampParam(p, params[p.key] ?? p.def)])), colors: Object.fromEntries(d.plots.map((p) => [p.key, p.color])) };
}
export const clampParam = (p: ParamDef, v: number) => { const x = Number.isFinite(v) ? v : p.def; return Math.min(p.max, Math.max(p.min, p.step < 1 ? Math.round(x / p.step) * p.step : Math.round(x))); };
/** "RSI 14", "BB 20 2", "VWAP". */
export const studyLabel = (s: Study) => { if (s.code !== undefined) return s.name ?? 'Script'; const d = studyDef(s.id); return [d.short, ...d.params.map((p) => s.params[p.key] ?? p.def)].join(' '); };

const nz = (a: number[]): Array<number | null> => a.map((v) => (Number.isFinite(v) ? v : null));
const rolling = (n: number, len: number, f: (i0: number, i1: number) => number) => Array.from({ length: n }, (_, i) => (i >= len - 1 ? f(i - len + 1, i) : NaN));

/** Bollinger: average ± mult × standard deviation of the closes. */
export function bollinger(closes: number[], len: number, mult: number) {
  const mid = sma(closes, len), sd = rolling(closes.length, len, (a, b) => { const m = mid[b]!; let s = 0; for (let i = a; i <= b; i++) s += (closes[i]! - m) ** 2; return Math.sqrt(s / len); });
  return { mid, up: mid.map((m, i) => m + mult * sd[i]!), lo: mid.map((m, i) => m - mult * sd[i]!) };
}
/** Daily VWAP from 00:00 UTC. Without volume every candle weighs the same (then it is the day's average typical price). */
export function vwap(c: Candle[]) {
  const out: number[] = []; let day = -1, pv = 0, vv = 0;
  for (const x of c) { const d = Math.floor(x.time / 86_400_000); if (d !== day) { day = d; pv = 0; vv = 0; } const w = x.volume && x.volume > 0 ? x.volume : 1, tp = (x.high + x.low + x.close) / 3; pv += tp * w; vv += w; out.push(pv / vv); }
  return out;
}
export function stochastic(c: Candle[], kLen: number, smooth: number, dLen: number) {
  const raw = rolling(c.length, kLen, (a, b) => { let hh = -Infinity, ll = Infinity; for (let i = a; i <= b; i++) { hh = Math.max(hh, c[i]!.high); ll = Math.min(ll, c[i]!.low); } return hh === ll ? 50 : (100 * (c[b]!.close - ll)) / (hh - ll); });
  const k = smaNaN(raw, smooth); return { k, d: smaNaN(k, dLen) };
}
/** Simple average that skips the NaN warm-up at the start. */
function smaNaN(v: number[], len: number) { const s = v.findIndex((x) => Number.isFinite(x)); const out = new Array<number>(v.length).fill(NaN); if (s < 0) return out; sma(v.slice(s), len).forEach((x, i) => { out[s + i] = x; }); return out; }
export function cci(c: Candle[], len: number) {
  const tp = c.map((x) => (x.high + x.low + x.close) / 3), m = sma(tp, len);
  return tp.map((v, i) => { if (!Number.isFinite(m[i]!)) return NaN; let dev = 0; for (let j = i - len + 1; j <= i; j++) dev += Math.abs(tp[j]! - m[i]!); dev /= len; return dev ? (v - m[i]!) / (0.015 * dev) : 0; });
}
export function donchian(c: Candle[], len: number) {
  const up = rolling(c.length, len, (a, b) => { let h = -Infinity; for (let i = a; i <= b; i++) h = Math.max(h, c[i]!.high); return h; }), lo = rolling(c.length, len, (a, b) => { let l = Infinity; for (let i = a; i <= b; i++) l = Math.min(l, c[i]!.low); return l; });
  return { up, lo, mid: up.map((u, i) => (u + lo[i]!) / 2) };
}

/** The lines and bars of one study over these candles. */
export function compute(s: Study, c: Candle[], priceDigits = 2): Output {
  const d = studyDef(s.id), p = (k: string) => s.params[k] ?? d.params.find((q) => q.key === k)!.def, col = (k: string) => s.colors[k] ?? d.plots.find((q) => q.key === k)!.color;
  const closes = c.map((x) => x.close), plot = (key: string, values: number[], extra: Partial<Plot> = {}): Plot => ({ key, label: d.plots.find((q) => q.key === key)!.label, color: col(key), kind: d.plots.find((q) => q.key === key)!.kind ?? 'line', values: nz(values), ...extra });
  const out = (plots: Plot[], digits = 2, note?: string): Output => ({ plots, levels: d.levels ?? [], digits: !d.pane || s.id === 'macd' || s.id === 'atr' ? Math.max(digits, priceDigits) : digits, ...(note ? { note } : {}) });
  if (d.calc) {
    if (d.vol && !c.some((x) => (x.volume ?? 0) > 0)) return { plots: [], levels: [], digits: 0, note: 'This market\'s feed has no volume' };
    if (d.intraday && c.length > 1 && c[1]!.time - c[0]!.time >= 86_400_000) return { plots: [], levels: [], digits: 0, note: 'Works below 1 day' };
    const v = d.calc(c, p), digits = d.digits ?? (!d.pane || d.price ? priceDigits : 2);
    return { digits, levels: d.levels ?? [], plots: d.plots.map((q) => plot(q.key, v[q.key]!, { ...(d.gaps ? { gaps: true } : {}), ...(d.rise && q.kind === 'hist' ? { barColors: v[q.key]!.map((x, i, a) => `rgba(${x >= (a[i - 1] ?? 0) ? '62,207,142' : '255,107,107'},.7)`) } : {}) })) };
  }
  switch (s.id) {
    case 'ema': return out([plot('v', ema(closes, p('length')))]);
    case 'sma': return out([plot('v', sma(closes, p('length')))]);
    case 'vwap': { const has = c.some((x) => (x.volume ?? 0) > 0); return out([plot('v', vwap(c))], 2, has ? undefined : 'No volume in this feed: equal weights'); }
    case 'bb': { const b = bollinger(closes, p('length'), p('mult')); return out([plot('mid', b.mid), plot('up', b.up), plot('lo', b.lo)]); }
    case 'donchian': { const b = donchian(c, p('length')); return out([plot('up', b.up), plot('mid', b.mid), plot('lo', b.lo)]); }
    case 'volume': {
      const has = c.some((x) => (x.volume ?? 0) > 0); if (!has) return out([], 0, 'This market\'s feed has no volume');
      // The candle still forming from live prices has no volume yet: leave it blank rather than draw a zero.
      const v = c.map((x) => x.volume ?? 0), miss = c.map((x, i) => x.volume === undefined || (i === c.length - 1 && x.volume === 0)), ma = sma(v, p('length')).map((m, i) => (miss[i] ? NaN : m));
      return out([plot('v', v.map((x, i) => (miss[i] ? NaN : x)), { barColors: c.map((x) => (x.close >= x.open ? 'rgba(255,255,255,0.5)' : 'rgba(119,119,119,0.5)')) }), plot('ma', ma)], 0);
    }
    case 'rsi': return out([plot('v', rsi(closes, p('length')))]);
    case 'macd': { const m = macd(closes, p('fast'), p('slow'), p('signal')); return out([plot('hist', m.hist, { barColors: m.hist.map((h, i) => (h >= 0 ? (h >= (m.hist[i - 1] ?? 0) ? 'rgba(62,207,142,0.8)' : 'rgba(62,207,142,0.4)') : (h <= (m.hist[i - 1] ?? 0) ? 'rgba(255,107,107,0.8)' : 'rgba(255,107,107,0.4)'))) }), plot('macd', m.macd), plot('signal', m.signal)], 3); }
    case 'stoch': { const k = stochastic(c, p('k'), p('smooth'), p('d')); return out([plot('k', k.k), plot('d', k.d)]); }
    case 'cci': return out([plot('v', cci(c, p('length')))]);
    case 'atr': return out([plot('v', atr(c, p('length')))]);
    case 'adx': return out([plot('v', adx(c, p('length')))]);
  }
  return out([]);
}

/** Saved studies, read safely (unknown ones and bad settings dropped). */
export function parseStudies(raw: unknown): Study[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x): Study[] => {
    if (!x || typeof x !== 'object') return []; const s = x as Study; if (s.id === 'script') return typeof s.code === 'string' && s.code.length <= 60_000 ? [{ uid: String(s.uid ?? makeStudy('sma').uid).slice(0, 40), id: 'script', params: {}, colors: {}, code: s.code, name: String(s.name ?? 'Script').slice(0, 60), own: s.own === true, ...(s.inputs && typeof s.inputs === 'object' ? { inputs: Object.fromEntries(Object.entries(s.inputs).filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v)).slice(0, 200)) } : {}), ...(s.hidden ? { hidden: true } : {}) }] : []; const d = STUDIES.find((q) => q.id === s.id); if (!d) return [];
    const colors = Object.fromEntries(d.plots.map((q) => [q.key, typeof s.colors?.[q.key] === 'string' && /^#[0-9a-f]{3,8}$/i.test(s.colors[q.key]!) ? s.colors[q.key]! : q.color]));
    return [{ uid: typeof s.uid === 'string' ? s.uid.slice(0, 40) : makeStudy(d.id).uid, id: d.id, params: Object.fromEntries(d.params.map((q) => [q.key, clampParam(q, Number(s.params?.[q.key] ?? q.def))])), colors, ...(s.hidden ? { hidden: true } : {}) }];
  }).slice(0, MAX_STUDIES);
}
