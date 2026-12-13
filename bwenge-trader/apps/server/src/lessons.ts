import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { specOf } from '@bwenge/data';
import type { TechRead, Trend } from '@bwenge/engine';

/**
 * The trade memory: every finished paper trade (gold and bitcoin, AI, engine and manual) with the market conditions at the moment it was planned,
 * how it ended and why. The agent reads it before planning so it can see which conditions have really worked and which keep failing.
 * Everything here is measured from candles and the technical read; nothing is a guess.
 */

/** The market when a trade was planned or opened. */
export interface TradeContext { price?: number; bias?: TechRead['bias']['label']; biasScore?: number; regime?: TechRead['regime']; trends?: Partial<Record<string, Trend>>; session?: string; atr?: number; why?: string }
export type Alignment = 'aligned' | 'mixed' | 'against' | 'unknown';
export interface TradeLike { symbol: string; direction: 'long' | 'short'; entry: number; stop: number; target?: number; outcome: 'tp' | 'sl' | 'expired' | 'manual' | 'cancelled' | 'timeout'; r?: number | null; /** Candles it was open (time exits). */ bars?: number; best?: number; nearest?: number; ctx?: TradeContext }
export interface JournalEntry extends TradeLike { id: string; user: string; source: string; rr?: number; openedAt: number; closedAt: number; why: string; align: Alignment; reconstructed?: boolean }

const r2 = (n: number) => Math.round(n * 100) / 100;
const pct = (w: number, n: number) => (n ? Math.round((w / n) * 100) : 0);
const TFS = ['M15', 'H1', 'H4', 'D1'];

/** The trading session of a time (UTC hours). */
export function sessionOf(t: number): string { const h = new Date(t).getUTCHours(); return h < 7 ? 'Asia' : h < 13 ? 'London' : h < 21 ? 'New York' : 'late'; }

/** What the market looked like, from the technical read and the engine's trends. */
export function contextOf(read: TechRead | null | undefined, trends: Partial<Record<string, Trend>> | undefined, now: number, atr?: number, why?: string): TradeContext {
  return { ...(read ? { price: read.price, bias: read.bias.label, biasScore: read.bias.score, regime: read.regime } : {}), ...(trends && Object.keys(trends).length ? { trends: { ...trends } } : read?.tfs.length ? { trends: Object.fromEntries(read.tfs.map((x) => [x.tf, x.trend])) } : {}), session: sessionOf(now), ...(atr ? { atr: r2(atr) } : {}), ...(why ? { why: why.slice(0, 160) } : {}) };
}

/** Did the trend and the bias agree with the direction? "aligned" is the "everything looked good" case. */
export function alignmentOf(direction: 'long' | 'short', ctx?: TradeContext): Alignment {
  if (!ctx || (!ctx.bias && !ctx.trends)) return 'unknown';
  const want = direction === 'long' ? 'up' : 'down', opp = direction === 'long' ? 'down' : 'up', wantBias = direction === 'long' ? 'bullish' : 'bearish', oppBias = direction === 'long' ? 'bearish' : 'bullish';
  let plus = 0, minus = 0;
  if (ctx.bias === wantBias) plus++; else if (ctx.bias === oppBias) minus++;
  for (const tf of ['H1', 'H4']) { const t = ctx.trends?.[tf]; if (t === want) plus++; else if (t === opp) minus++; }
  return minus === 0 && plus >= 2 ? 'aligned' : minus >= 2 ? 'against' : 'mixed';
}

/** The conditions at entry that were against the trade, in plain words. */
export function causesOf(direction: 'long' | 'short', ctx?: TradeContext): string[] {
  if (!ctx) return []; const out: string[] = [], opp = direction === 'long' ? 'down' : 'up', oppBias = direction === 'long' ? 'bearish' : 'bullish';
  const against = TFS.filter((tf) => ctx.trends?.[tf] === opp); if (against.length) out.push(`the ${against.join(' and ')} trend${against.length > 1 ? 's were' : ' was'} ${opp}`);
  if (ctx.bias === oppBias) out.push(`the technical bias was ${oppBias}${ctx.biasScore !== undefined ? ` (${ctx.biasScore})` : ''}`);
  if (ctx.regime === 'ranging') out.push('the market was ranging (no trend to carry it)'); else if (ctx.regime === 'volatile') out.push('the market was volatile and choppy');
  return out;
}

/** Why a trade ended the way it did, from what was measured. Never invented. */
export function explainOutcome(t: TradeLike): string {
  const long = t.direction === 'long', sign = long ? 1 : -1, risk = Math.abs(t.entry - t.stop), R = (p: number) => (risk > 0 ? r2((sign * (p - t.entry)) / risk) : 0);
  const causes = causesOf(t.direction, t.ctx), r = t.r ?? 0;
  if (t.outcome === 'expired') return `It never filled: the price did not reach the entry ${t.entry}${t.nearest !== undefined ? ` (the closest it got was ${t.nearest})` : ''} before the order expired, so nothing was lost.`;
  if (t.outcome === 'cancelled') return 'Cancelled before it finished.';
  if (t.outcome === 'manual') return `Closed by you at ${r}R.`;
  if (t.outcome === 'timeout') return `Neither the stop nor the target was hit within ${t.bars ?? 'the'} candles (the time limit the model was trained with), so it was closed at the market for ${r}R.${r < 0 && causes.length ? ` Against the trade at entry: ${causes.join('; ')}.` : ''}`;
  if (t.outcome === 'tp') return `It reached the target${t.target !== undefined ? ` ${t.target}` : ''} for ${r}R.${causes.length ? ` It won even though ${causes.join('; ')}.` : ''}`;
  const parts = [`It filled at ${t.entry} and hit the stop ${t.stop} (${r}R).`];
  if (t.best !== undefined) { const b = R(t.best); parts.push(b < 0.25 ? `It never moved in its favour (best ${t.best}, ${b}R): the price kept going the other way right after the entry.` : b >= 1 ? `It was ${b}R in profit first (best ${t.best}); taking part or moving the stop to the entry would have saved it.` : `At best it reached ${t.best} (${b}R) before turning.`); }
  parts.push(causes.length ? `Against the trade at entry: ${causes.join('; ')}.` : t.ctx ? 'The trend and bias at entry agreed with the trade, so this loss looks like normal variance rather than a broken rule.' : 'The market conditions at entry were not recorded.');
  return parts.join(' ');
}

interface Bucket { n: number; wins: number; sumR: number }
const add = (b: Bucket | undefined, r: number): Bucket => ({ n: (b?.n ?? 0) + 1, wins: (b?.wins ?? 0) + (r > 0 ? 1 : 0), sumR: (b?.sumR ?? 0) + r });
const show = (label: string, b: Bucket | undefined) => (b ? `${label}: ${b.n} trade${b.n === 1 ? '' : 's'}, ${b.wins} won (${pct(b.wins, b.n)}%), avg ${r2(b.sumR / b.n)}R${b.n < 5 ? ' (too few to judge)' : ''}` : `${label}: no trades yet`);
const ALIGN_TEXT: Record<Alignment, string> = { aligned: 'Everything looked good (bias, H1 and H4 trend all agreed)', mixed: 'Mixed (some agreed, some did not)', against: 'Against the trend and bias', unknown: 'Conditions not recorded' };

export class TradeJournal {
  private entries: JournalEntry[] = [];
  constructor(private file: string, private max = 5000) {
    try { if (existsSync(file)) { const j = JSON.parse(readFileSync(file, 'utf8')) as { entries?: JournalEntry[] }; if (Array.isArray(j?.entries)) this.entries = j.entries; } } catch { this.entries = []; }
  }
  private save() { try { mkdirSync(dirname(this.file), { recursive: true }); const tmp = `${this.file}.tmp`; writeFileSync(tmp, JSON.stringify({ entries: this.entries }), { mode: 0o600 }); renameSync(tmp, this.file); } catch { /* kept in memory */ } }
  has(id: string) { return this.entries.some((e) => e.id === id); }
  size() { return this.entries.length; }
  all(): readonly JournalEntry[] { return this.entries; }
  /** Records a finished trade once. Returns the stored entry, or null if it was already there. */
  add(e: Omit<JournalEntry, 'why' | 'align'> & { why?: string }): JournalEntry | null {
    if (this.has(e.id)) return null; const full: JournalEntry = { ...e, why: e.why ?? explainOutcome(e), align: alignmentOf(e.direction, e.ctx) };
    this.entries.push(full); if (this.entries.length > this.max) this.entries = this.entries.slice(-this.max); this.save(); return full;
  }
  forUser(user: string, n = 6) { return this.entries.filter((e) => e.user === user).slice(-n).reverse(); }

  /** Trades in conditions like these (same market, direction and alignment; the same regime when known). */
  similar(symbol: string, direction: 'long' | 'short', ctx?: TradeContext): Bucket | undefined {
    const align = alignmentOf(direction, ctx); let b: Bucket | undefined;
    for (const e of this.filled(symbol)) if (e.direction === direction && e.align === align && (!ctx?.regime || !e.ctx?.regime || e.ctx.regime === ctx.regime)) b = add(b, e.r!);
    return b;
  }
  /** A warning when trades like this one have mostly lost (5 or more of them), else null. Evidence, not a ban. */
  warnFor(symbol: string, direction: 'long' | 'short', ctx?: TradeContext): string | null {
    const s = this.similar(symbol, direction, ctx); if (s && s.n >= 5 && s.sumR < 0 && s.wins / s.n < 0.4) return `TRADE MEMORY WARNING: ${s.n} past ${direction === 'long' ? 'buys' : 'sells'} on ${specOf(symbol).name} in these conditions (${ALIGN_TEXT[alignmentOf(direction, ctx)].toLowerCase()}${ctx?.regime ? `, ${ctx.regime}` : ''}) won only ${s.wins} (avg ${r2(s.sumR / s.n)}R).`;
    return null;
  }
  private filled(symbol: string) { return this.entries.filter((e) => e.symbol === symbol && (e.outcome === 'tp' || e.outcome === 'sl' || e.outcome === 'manual' || e.outcome === 'timeout') && typeof e.r === 'number'); }

  /** The memory as text for the agent: what worked, what failed and why, and how trades in conditions like now have ended. */
  lessons(symbol: string, now?: TradeContext): string {
    const name = specOf(symbol).name, filled = this.filled(symbol), unfilled = this.entries.filter((e) => e.symbol === symbol && e.outcome === 'expired').length;
    if (!filled.length) return `TRADE MEMORY (${name}): no finished trades yet${unfilled ? `, ${unfilled} never filled` : ''}. It grows with every paper trade, so there is no evidence from your own trades yet.`;
    let all: Bucket | undefined; const by = { align: new Map<string, Bucket>(), regime: new Map<string, Bucket>(), session: new Map<string, Bucket>(), dir: new Map<string, Bucket>(), source: new Map<string, Bucket>() };
    const put = (m: Map<string, Bucket>, k: string | undefined, r: number) => { if (k) m.set(k, add(m.get(k), r)); };
    for (const e of filled) { const r = e.r!; all = add(all, r); put(by.align, e.align, r); put(by.regime, e.ctx?.regime, r); put(by.session, e.ctx?.session, r); put(by.dir, e.direction === 'long' ? 'Buys' : 'Sells', r); put(by.source, e.source.toUpperCase(), r); }
    const lines = [`TRADE MEMORY (${name}, from finished paper trades; evidence, not a promise): ${show('all', all)}. ${unfilled} more never filled.`,
      `By conditions at entry: ${(['aligned', 'mixed', 'against'] as Alignment[]).map((a) => show(ALIGN_TEXT[a], by.align.get(a))).join(' | ')}.`,
      `By regime: ${[...by.regime].map(([k, b]) => show(k, b)).join(' | ') || 'not recorded'}.`, `By session: ${[...by.session].map(([k, b]) => show(k, b)).join(' | ') || 'not recorded'}.`,
      `By direction: ${[...by.dir].map(([k, b]) => show(k, b)).join(' | ')}. By who planned it: ${[...by.source].map(([k, b]) => show(k, b)).join(' | ')}.`];
    if (now) for (const d of ['long', 'short'] as const) { const s = this.similar(symbol, d, now); lines.push(`Like now for a ${d === 'long' ? 'buy' : 'sell'} (${ALIGN_TEXT[alignmentOf(d, now)].toLowerCase()}${now.regime ? `, ${now.regime}` : ''}): ${s ? show('similar', s) : 'no similar trades yet'}.${this.warnFor(symbol, d, now) ? ' MOSTLY LOST.' : ''}`); }
    const losses = filled.filter((e) => e.outcome === 'sl').slice(-4).reverse();
    if (losses.length) lines.push(`Latest losses and why: ${losses.map((e) => `${e.direction === 'long' ? 'buy' : 'sell'} ${e.entry} (${new Date(e.closedAt).toISOString().slice(0, 10)}): ${e.why}`).join(' || ')}`);
    return lines.join('\n');
  }
}
