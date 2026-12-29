import { actText, EASY, partOf, type AppAct } from '@bwenge/core';
import { isSymbolId, specOf, type SymbolId } from '@bwenge/data';
import { PALETTE } from './tools.js';
import { BRICKS, setLook, type ChartScale, type ChartType } from './look.js';
import { makeStudy, MAX_STUDIES, studyDef, type Study } from './studies.js';

/** What the page lets a command do. The page fills it in anew on every draw, so it is always the state of now. */
export interface Hands {
  /** The phone's own layout: some panels are only on a computer. */ phone: boolean; live: boolean; symbol: SymbolId; tfs: readonly string[]; studies: Study[]; compared: SymbolId[]; starred: SymbolId[]; replaying: boolean; alerts: number; trades: number;
  open(id: string): boolean; close(): void; market(symbol?: SymbolId, tf?: string): void; has(symbol: SymbolId): boolean; step(by: 1 | -1): void; setStudies(l: Study[]): void; grid(id: string): boolean; compare(symbol: SymbolId): void; star(symbol: SymbolId): void;
  replay(on: boolean, at?: number): void; play(on: boolean): void; span(id: string): void; date(at: number): void; full(on: boolean): void; drawings(on: boolean): void; wipe(): void; undo(): void; redo(): void; magnet(on: boolean): void; tool(id: string): void;
  zone(id: string): void; save(as: 'image' | 'copy' | 'csv' | 'memory'): void; settings(p: { riskPercent?: number; accountSize?: number }): void; mail(what: 'signals' | 'moves' | 'both' | 'plans', on: boolean): Promise<string | null>; noAlerts(): Promise<string | null>; noTrades(): Promise<string | null>;
  sure(question: string): boolean; wait(): Promise<void>;
}
const LINES = new Set(['ema', 'sma', 'wma', 'hma', 'rma', 'dema', 'tema', 'vwma']);
/** Three averages in one colour cannot be told apart: the next of the same kind takes the next free colour. */
const inOwnColour = (s: Study, list: Study[]): Study => { const key = Object.keys(s.colors)[0], used = new Set(list.filter((x) => LINES.has(x.id)).map((x) => Object.values(x.colors)[0])); if (!LINES.has(s.id) || !key || !used.has(s.colors[key]!)) return s; const free = PALETTE.find((c) => c !== '#ffffff' && !used.has(c)); return free ? { ...s, colors: { ...s.colors, [key]: free } } : s; };
/** The list with an indicator added or taken away, or a sentence that says why not. */
export function withStudy(list: Study[], a: Extract<AppAct, { do: 'study' }>): Study[] | string {
  const def = studyDef(a.id), params = Object.fromEntries((a.nums ?? []).slice(0, def.params.length).map((n, i) => [def.params[i]!.key, n])), first = def.params[0]?.key, same = (s: Study) => s.id === a.id && s.code === undefined && (!LINES.has(a.id) || !a.nums?.length || !first || s.params[first] === a.nums[0]);
  if (!a.on) return list.some(same) ? list.filter((s) => !same(s)) : `${def.short}${a.nums?.length ? ` ${a.nums[0]}` : ''} is not on the chart.`;
  const have = list.find(same); if (have) { if (!have.hidden && !a.nums?.length) return `${def.short} is already on the chart.`; return list.map((s) => (s === have ? { ...makeStudy(a.id, { ...s.params, ...params }), uid: s.uid, colors: s.colors } : s)); }
  return list.length >= MAX_STUDIES ? `${MAX_STUDIES} indicators is the most a chart can have.` : [...list, inOwnColour(makeStudy(a.id, params), list)];
}
const nameOf = (s: string) => specOf(s).name, PC = 'That is only on a computer.', LIVE = 'That needs live prices.';

/** Does one thing. Null when it worked, else why not. */
async function one(a: AppAct, h: Hands): Promise<string | null> {
  const mk = (s?: string): SymbolId => (s && isSymbolId(s) ? s : h.symbol);
  switch (a.do) {
    case 'open': if (a.id === 'compare' || a.id === 'screener' || a.id === 'alert') { if (!h.live) return LIVE; } return h.open(a.id) ? null : h.phone ? `${partOf(a.id)?.name ?? 'That'} is only on a computer.` : 'That is not available here.';
    case 'close': h.close(); return null;
    case 'market': if (a.symbol && (!isSymbolId(a.symbol) || !h.has(a.symbol))) return `There is no live price for ${nameOf(a.symbol)} here.`; if (a.tf && !h.tfs.includes(a.tf)) return 'That timeframe is not available here.'; h.market(a.symbol as SymbolId | undefined, a.tf); return null;
    case 'step': h.step(a.by); return null; case 'type': setLook({ type: a.id as ChartType, ...(BRICKS.has(a.id as ChartType) ? { scale: 'normal' as const } : {}) }); return null; case 'scale': setLook({ scale: a.id as ChartScale }); return null; case 'profile': setLook({ profile: a.on }); return null; case 'tint': setLook({ tint: a.on }); return null;
    case 'grid': return a.id !== '1' && !h.live ? LIVE : h.grid(a.id) ? null : PC;
    case 'compare': { if (!h.live) return LIVE; const s = mk(a.symbol); if (s === h.symbol && a.on) return null; if (!h.has(s)) return `There is no live price for ${nameOf(s)} here.`; if (h.compared.includes(s) !== a.on) h.compare(s); return null; }
    case 'nocompare': h.compared.forEach((s) => h.compare(s)); return null;
    case 'star': { const s = mk(a.symbol); if (h.starred.includes(s) !== a.on) h.star(s); return null; }
    case 'replay': if (!a.on && !h.replaying) return 'No replay is running.'; h.replay(a.on, a.at); return null; case 'play': if (!h.replaying) return 'No replay is running.'; h.play(a.on); return null;
    case 'span': h.span(a.id); return null; case 'date': h.date(a.at); return null; case 'full': if (h.phone) return 'The chart already fills the phone.'; h.full(a.on); return null; case 'drawings': h.drawings(a.on); return null; case 'wipe': h.wipe(); return null; case 'undo': h.undo(); return null; case 'redo': h.redo(); return null; case 'magnet': h.magnet(a.on); return null; case 'tool': h.tool(a.id); return null;
    case 'zone': h.zone(a.id); return null; case 'save': if (a.as === 'memory' && !h.live) return LIVE; h.save(a.as); return null; case 'risk': h.settings({ riskPercent: a.percent }); return null; case 'account': h.settings({ accountSize: a.size }); return null; case 'mail': return h.mail(a.what, a.on);
    case 'noalerts': if (!h.alerts) return 'You have no alerts waiting.'; return h.sure(h.alerts === 1 ? 'Cancel your alert?' : `Cancel your ${h.alerts} alerts?`) ? h.noAlerts() : 'Nothing was cancelled.';
    case 'nopaper': if (!h.trades) return 'No paper trades are open. Trades at a broker are closed under Broker.'; return h.sure(h.trades === 1 ? 'Close your paper trade?' : `Close your ${h.trades} paper trades?`) ? h.noTrades() : 'Nothing was closed.';
    default: return null;
  }
}
/**
 * Does what a command asks, in order, and says for each what happened. `typed`: the person's own words were read here. What the AI chose for them is asked
 * about first when it is more than a view of the chart.
 */
export async function runActs(acts: AppAct[], hands: () => Hands, typed: boolean): Promise<Array<{ ok: boolean; text: string }>> {
  const out: Array<{ ok: boolean; text: string }> = []; let list = hands().studies, touched = false; const flush = () => { if (touched) hands().setStudies(list); touched = false; };
  // "Compare gold and silver" while bitcoin is open: gold becomes the chart.
  const cmp = acts.filter((a) => a.do === 'compare' && a.on && a.symbol), now = hands().symbol; if (cmp.length > 1 && !cmp.some((a) => 'symbol' in a && a.symbol === now)) acts = [{ do: 'market', symbol: (cmp[0] as { symbol: string }).symbol }, ...acts.filter((a) => a !== cmp[0])];
  for (const a of acts) {
    if (!typed && !EASY.has(a.do) && a.do !== 'noalerts' && a.do !== 'nopaper' && !hands().sure(`The AI wants to change this:\n${actText(a, nameOf)}`)) { out.push({ ok: false, text: 'Left as it was.' }); continue; }
    if (a.do === 'study' || a.do === 'nostudies') { const next = a.do === 'nostudies' ? (list.length ? [] : 'There are no indicators on the chart.') : withStudy(list, a); if (typeof next === 'string') out.push({ ok: false, text: next }); else { list = next; touched = true; out.push({ ok: true, text: actText(a, nameOf) }); } continue; }
    flush(); const no = await one(a, hands()); out.push({ ok: no === null, text: no ?? actText(a, nameOf) }); if ((a.do === 'market' || a.do === 'risk' || a.do === 'account' || a.do === 'step') && acts.length > 1) { await hands().wait(); list = hands().studies; }
  }
  flush(); return out;
}
