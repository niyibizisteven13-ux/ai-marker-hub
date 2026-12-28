import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { Candle, Drawing } from '@bwenge/engine';
import { specOf } from '@bwenge/data';

/** Why a chart was kept: an AI analysis, an order placed, an order finished, an order refused, or saved by the person. */
export type SnapKind = 'analysis' | 'entry' | 'exit' | 'refused' | 'saved';
export interface SnapTrade { orderId: string; direction: 'long' | 'short'; entry: number; stop: number; target: number; /** Candle time the order started from (to draw it where it began). */ time?: number; outcome?: string; r?: number; pnl?: number; source?: string }
export interface ChartSnap {
  id: string; user: string; at: number; kind: SnapKind; symbol: string; tf: string; price: number | null; title: string; why?: string; note?: string; question?: string;
  /** The candles at that moment, compact: [time, open, high, low, close]. */ candles: Array<[number, number, number, number, number]>;
  drawings: Drawing[]; plan?: { direction: 'long' | 'short'; entry: number; stop: number; targets: number[]; rr: number; reason?: string } | null; trade?: SnapTrade;
}
export interface PersonNote { at: number; text: string; /** What it is about, when it was noticed in a sentence. */ topic?: string }
export interface Talk { at: number; symbol: string; question: string; answer: string; /** Part of a conversation, and not a button. */ chat?: true; /** The AI wrote first: there is no question. */ first?: true }
export interface SnapFilter { symbol?: string; kind?: SnapKind; show?: 'all' | 'failed' | 'wins' | 'trades' | 'analyses'; q?: string; limit?: number; before?: number }
interface Store { snaps: ChartSnap[]; notes: Record<string, PersonNote[]>; talks: Record<string, Talk[]>; /** When each person started their newest conversation. */ since?: Record<string, number> }

const COMMON = new Set('the and for you your was were are what when did does that this with about have has had said say tell told from can could would should last time earlier yesterday before again remember remind talk talked me my our'.split(' '));
const MAX_CANDLES = 160, MAX_DRAWINGS = 60, MAX_NOTES = 40, MAX_TALKS = 600;
const at = (symbol: string) => (n: number) => Number(n.toFixed(specOf(symbol).decimals));
export const isFailed = (s: ChartSnap) => s.kind === 'refused' || (s.kind === 'exit' && ((s.trade?.r ?? 0) < 0 || s.trade?.outcome === 'expired' || s.trade?.outcome === 'sl'));
export const isWin = (s: ChartSnap) => s.kind === 'exit' && (s.trade?.r ?? 0) > 0;

/**
 * Everything the platform remembers about one person, kept on the server so it follows them across devices: the chart at every AI analysis,
 * every order placed, finished or refused (with its candles and drawings, so it can be redrawn exactly), the notes the AI was asked to keep,
 * and every question and answer. Nobody sees another person's memory.
 */
export class PersonMemory {
  private s: Store = { snaps: [], notes: {}, talks: {} };
  private timer: NodeJS.Timeout | null = null;
  constructor(private file: string, private opts: { perUser?: number; now?: () => number } = {}) {
    try { if (existsSync(file)) { const j = JSON.parse(readFileSync(file, 'utf8')) as Partial<Store>; this.s = { snaps: j.snaps ?? [], notes: j.notes ?? {}, talks: j.talks ?? {}, since: j.since ?? {} }; } } catch { /* start empty */ }
  }
  private now() { return this.opts.now?.() ?? Date.now(); }
  /** Writes soon (several saves in one moment become one write), atomically. */
  private save() { if (this.timer) return; this.timer = setTimeout(() => { this.timer = null; this.flush(); }, 200); this.timer.unref?.(); }
  flush() { try { mkdirSync(dirname(this.file), { recursive: true }); const tmp = `${this.file}.tmp`; writeFileSync(tmp, JSON.stringify(this.s)); renameSync(tmp, this.file); } catch { /* kept in memory */ } }

  /** Keeps a chart. Entry and exit snapshots are kept once per order. */
  add(x: Omit<ChartSnap, 'id' | 'at' | 'candles' | 'drawings'> & { at?: number; candles?: Candle[]; drawings?: Drawing[] }): ChartSnap | null {
    if ((x.kind === 'entry' || x.kind === 'exit') && x.trade && this.s.snaps.some((s) => s.user === x.user && s.kind === x.kind && s.trade?.orderId === x.trade!.orderId)) return null;
    const r2 = at(x.symbol), snap: ChartSnap = { ...x, price: x.price === null ? null : r2(x.price), id: randomBytes(6).toString('hex'), at: x.at ?? this.now(), title: x.title.slice(0, 160), ...(x.why ? { why: x.why.slice(0, 400) } : {}), ...(x.note ? { note: x.note.slice(0, 400) } : {}), ...(x.question ? { question: x.question.slice(0, 300) } : {}),
      candles: (x.candles ?? []).slice(-MAX_CANDLES).map((c) => [c.time, r2(c.open), r2(c.high), r2(c.low), r2(c.close)] as [number, number, number, number, number]), drawings: (x.drawings ?? []).slice(-MAX_DRAWINGS) };
    this.s.snaps.push(snap);
    const cap = this.opts.perUser ?? 800, mine = this.s.snaps.filter((s) => s.user === x.user);
    if (mine.length > cap) { // drop the oldest analyses first; trades are the valuable part of the memory
      const extra = mine.length - cap, soft = mine.filter((s) => s.kind === 'analysis' || s.kind === 'saved'), drop = new Set((soft.length >= extra ? soft : mine).slice(0, extra).map((s) => s.id));
      this.s.snaps = this.s.snaps.filter((s) => !drop.has(s.id));
    }
    this.save(); return snap;
  }
  /** A finished trade updates its entry snapshot's result too, so the list shows how each entry ended. */
  settle(user: string, orderId: string, t: Pick<SnapTrade, 'outcome' | 'r' | 'pnl'>) { let n = 0; for (const s of this.s.snaps) if (s.user === user && s.trade?.orderId === orderId) { s.trade = { ...s.trade, ...t }; n++; } if (n) this.save(); }
  list(user: string, f: SnapFilter = {}): ChartSnap[] {
    const q = f.q?.trim().toLowerCase();
    return this.s.snaps.filter((s) => s.user === user && (!f.symbol || s.symbol === f.symbol) && (!f.kind || s.kind === f.kind) && (!f.before || s.at < f.before)
      && (!f.show || f.show === 'all' || (f.show === 'failed' ? isFailed(s) : f.show === 'wins' ? isWin(s) : f.show === 'trades' ? !!s.trade : s.kind === 'analysis'))
      && (!q || `${s.title} ${s.why ?? ''} ${s.note ?? ''} ${s.question ?? ''}`.toLowerCase().includes(q))).sort((a, b) => b.at - a.at).slice(0, Math.min(f.limit ?? 50, 200));
  }
  get(user: string, id: string) { return this.s.snaps.find((s) => s.user === user && s.id === id) ?? null; }
  remove(user: string, id: string) { const n = this.s.snaps.length; this.s.snaps = this.s.snaps.filter((s) => !(s.user === user && s.id === id)); if (this.s.snaps.length !== n) this.save(); return this.s.snaps.length !== n; }
  count(user: string) { const mine = this.s.snaps.filter((s) => s.user === user); return { charts: mine.length, failed: mine.filter(isFailed).length, wins: mine.filter(isWin).length, notes: (this.s.notes[user] ?? []).length, talks: (this.s.talks[user] ?? []).length }; }

  /** Something the person wants the AI to keep in mind ("I only trade London", "risk 0.5% max"). Repeats are not stored twice. */
  remember(user: string, text: string, topic?: string): PersonNote | null {
    const t = text.replace(/\s+/g, ' ').trim().slice(0, 300); if (t.length < 3) return null; const list = this.s.notes[user] ?? [];
    if (list.some((n) => n.text.toLowerCase() === t.toLowerCase())) return null; const note = { at: this.now(), text: t, ...(topic ? { topic } : {}) }; this.s.notes[user] = [...(topic ? list.filter((x) => x.topic !== topic) : list), note].slice(-MAX_NOTES); this.save(); return note;
  }
  /** Forgets the notes that contain this text (or all of them with "*"). Returns how many were removed. */
  forget(user: string, text: string) { const list = this.s.notes[user] ?? [], t = text.trim().toLowerCase(); const keep = t === '*' ? [] : list.filter((n) => !n.text.toLowerCase().includes(t)); this.s.notes[user] = keep; if (keep.length !== list.length) this.save(); return list.length - keep.length; }
  notes(user: string) { return [...(this.s.notes[user] ?? [])]; }

  /** Every question and answer, so the AI can find what it said days ago. */
  talk(user: string, t: Omit<Talk, 'at'> & { at?: number }) { const list = this.s.talks[user] ?? []; list.push({ at: t.at ?? this.now(), symbol: t.symbol, question: t.question.slice(0, 400), answer: t.answer.slice(0, 1400), ...(t.chat ? { chat: true as const } : {}), ...(t.first ? { first: true as const } : {}) }); this.s.talks[user] = list.slice(-MAX_TALKS); this.save(); }
  /** The conversation as it stands, so it goes on after a reload or on another device. A week old, it is over. */
  chat(user: string, after = 0, most = 20): Array<{ role: 'user' | 'assistant'; text: string; at: number; first?: true }> { const from = Math.max(this.s.since?.[user] ?? 0, this.now() - 7 * 86_400_000, after); return (this.s.talks[user] ?? []).filter((t) => t.chat && t.at > from && t.answer).slice(-most).flatMap((t) => [...(t.first ? [] : [{ role: 'user' as const, text: t.question, at: t.at }]), { role: 'assistant' as const, text: t.answer, at: t.at, ...(t.first ? { first: true as const } : {}) }]); }
  newChat(user: string) { this.s.since = { ...this.s.since, [user]: this.now() }; this.save(); }
  /** Past conversations nearest to the query. A rare word says more than one that is everywhere, and a newer talk more than an old one. */
  searchTalks(user: string, query: string, limit = 5): Talk[] {
    const list = this.s.talks[user] ?? [], split = (x: string) => x.toLowerCase().split(/[^\p{L}\p{N}.]+/u).map((w) => w.replace(/^\.+|\.+$/g, '')).filter((w) => w.length > 2 && !COMMON.has(w)), words = [...new Set(split(query))]; if (!words.length) return list.slice(-limit).reverse();
    const bags = list.map((t) => new Set(split(`${t.question} ${t.answer} ${specOf(t.symbol).name}`))), weight = new Map(words.map((w) => [w, Math.log(1 + list.length / (1 + bags.filter((b) => b.has(w)).length))])), now = this.now();
    return list.map((t, i) => ({ t, n: words.reduce((a, w) => a + (bags[i]!.has(w) ? weight.get(w)! : 0), 0) })).filter((x) => x.n > 0).map((x) => ({ ...x, n: x.n * (1 + 0.5 * Math.exp(-(now - x.t.at) / (14 * 86_400_000))) })).sort((a, b) => b.n - a.n || b.t.at - a.t.at).slice(0, limit).map((x) => x.t);
  }
}

const day = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
const short = (sym: string) => specOf(sym).short;
/** One line per saved chart, for the agent. */
export function snapLine(s: ChartSnap): string {
  const t = s.trade, res = t?.r !== undefined ? ` → ${t.outcome ?? ''} ${t.r >= 0 ? '+' : ''}${t.r}R` : t?.outcome ? ` → ${t.outcome}` : '';
  const lv = t ? ` ${t.direction === 'long' ? 'BUY' : 'SELL'} ${t.entry}, stop ${t.stop}, target ${t.target}` : s.plan ? ` plan ${s.plan.direction === 'long' ? 'BUY' : 'SELL'} ${s.plan.entry}, stop ${s.plan.stop}` : '';
  return `- ${day(s.at)} UTC ${short(s.symbol)} [${s.kind}]${lv}${res}. ${s.title}${s.why ? ` Why: ${s.why}` : ''}${s.question ? ` (asked: "${s.question.slice(0, 80)}")` : ''}`;
}
