import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { CHAMPION, SEED_CHALLENGERS, advanceShadow, isBase, mutate, openShadow, pickSide, rng, type ShadowPos, type ShadowResult, type Variant } from './shadow.js';
import type { Outlook } from './predict.js';
import type { MemRecord } from './memory.js';

/**
 * The learning loop. Every finished trade, the bot's real demo trades and every shadow trade of the challengers, becomes a LESSON: what the market looked like, how the trade
 * ended, and WHY it lost when it lost (measured, never guessed). From the lessons it builds:
 *   - a rulebook: conditions that keep losing (or winning) with real statistical weight become filters (or a bigger size), and are dropped again if they stop being true;
 *   - a tournament: the champion's real trades are compared with many challengers measured the same way, and a clearly better one takes over;
 *   - training data: the bot's own results count more than old history when the model is refitted;
 *   - a diary: "what I learned today", every day.
 * Nothing here touches real money. It only changes how a demo account trades.
 */
export type Align = 'aligned' | 'mixed' | 'against' | 'unknown';
export type Cause = 'reversed_after_working' | 'stopped_fast' | 'against_trend' | 'mixed_trend' | 'no_follow_through' | 'tight_stop' | 'volatile_market';
export const CAUSE_TEXT: Record<Cause, string> = {
  reversed_after_working: 'it was nearly at the target, then reversed (the exit may be too greedy)', stopped_fast: 'it was stopped within two candles without ever working (entry timing or a sudden move)',
  against_trend: 'it went against the higher-timeframe trend', mixed_trend: 'the timeframes disagreed', no_follow_through: 'the price drifted and never followed through', tight_stop: 'the stop was tighter than one ATR (normal noise reached it)', volatile_market: 'the market was in a volatile regime',
};
export interface Lesson {
  id: string; at: number; symbol: string; variant: string; /** True for the real demo account's trades, false for shadow trades. */ real: boolean; direction: 'long' | 'short'; outcome: 'tp' | 'sl' | 'timeout' | 'other'; /** Result in R after costs. */ r: number; bars: number;
  /** How far in the trade's favour it got, in R (1 = reached 1R). */ mfeR: number; session: string; regime?: string; bias?: string; align: Align; stopAtr?: number; /** Followed the exits the model was trained on, so it may teach the model and the rulebook. */ base: boolean; causes: Cause[]; vec?: number[];
}
export interface TradeInput { direction: 'long' | 'short'; entry: number; stop: number; best?: number; outcome: Lesson['outcome']; r: number; bars: number; atr?: number; regime?: string; align: Align }

const r2 = (n: number) => Math.round(n * 100) / 100;
export const mfeOf = (t: Pick<TradeInput, 'direction' | 'entry' | 'stop' | 'best'>): number => { const risk = Math.abs(t.entry - t.stop); if (!(risk > 0) || t.best === undefined) return 0; return Math.max(0, r2(((t.direction === 'long' ? t.best - t.entry : t.entry - t.best)) / risk)); };
/** Why a losing trade lost, from what was measured. A winner has no causes. */
export function diagnose(t: TradeInput): Cause[] {
  if (!(t.r < 0)) return []; const out: Cause[] = [], mfe = mfeOf(t), stopAtr = t.atr && t.atr > 0 ? Math.abs(t.entry - t.stop) / t.atr : undefined;
  if (t.outcome === 'sl' && mfe >= 0.8) out.push('reversed_after_working');
  if (t.outcome === 'sl' && t.bars <= 2 && mfe < 0.3) out.push('stopped_fast');
  if (t.align === 'against') out.push('against_trend'); else if (t.align === 'mixed') out.push('mixed_trend');
  if (t.outcome === 'timeout' && Math.abs(t.r) < 0.5) out.push('no_follow_through');
  if (stopAtr !== undefined && stopAtr < 1 && t.outcome === 'sl') out.push('tight_stop');
  if (t.regime === 'volatile') out.push('volatile_market');
  return out;
}
export const lessonOf = (t: TradeInput, m: { id: string; at: number; symbol: string; variant: string; real: boolean; base: boolean; session: string; bias?: string; vec?: number[] }): Lesson => ({
  id: m.id, at: m.at, symbol: m.symbol, variant: m.variant, real: m.real, direction: t.direction, outcome: t.outcome, r: r2(t.r), bars: t.bars, mfeR: mfeOf(t), session: m.session, ...(t.regime ? { regime: t.regime } : {}), ...(m.bias ? { bias: m.bias } : {}),
  align: t.align, ...(t.atr && t.atr > 0 ? { stopAtr: r2(Math.abs(t.entry - t.stop) / t.atr) } : {}), base: m.base, causes: diagnose(t), ...(m.base && m.vec ? { vec: m.vec.map((v) => Math.round(v * 1000) / 1000) } : {}),
});

export interface Stat { n: number; avgR: number; sd: number; winRate: number; lo90: number; hi90: number }
export function summarize(rs: number[]): Stat {
  const n = rs.length; if (!n) return { n: 0, avgR: 0, sd: 0, winRate: 0, lo90: 0, hi90: 0 }; const avg = rs.reduce((a, x) => a + x, 0) / n, sd = n > 1 ? Math.sqrt(rs.reduce((a, x) => a + (x - avg) ** 2, 0) / (n - 1)) : 0, h = n > 1 ? (1.645 * sd) / Math.sqrt(n) : 0;
  return { n, avgR: r2(avg), sd: r2(sd), winRate: r2(rs.filter((x) => x > 0).length / n), lo90: r2(avg - h), hi90: r2(avg + h) };
}

// ── The rulebook ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
type Cond = Pick<Lesson, 'direction' | 'session' | 'regime' | 'align' | 'symbol'>;
/** The facts of a trade that rules can be about: each alone, and a few pairs that make sense together. */
export function keysOf(c: Cond): string[] {
  const dir = `dir:${c.direction}`, sess = `sess:${c.session}`, reg = c.regime ? `regime:${c.regime}` : null, al = c.align !== 'unknown' ? `align:${c.align}` : null, sym = `sym:${c.symbol}`;
  const single = [dir, sess, reg, al, sym].filter(Boolean) as string[], pairs: string[] = [];
  const pair = (a: string | null, b: string | null) => { if (a && b) pairs.push(`${a}+${b}`); }; pair(al, dir); pair(al, sess); pair(reg, dir); pair(sess, dir); pair(sym, dir); pair(sym, sess);
  return [...single, ...pairs];
}
const WORDS: Record<string, (v: string) => string> = { dir: (v) => (v === 'long' ? 'buys' : 'sells'), sess: (v) => `in the ${v} session`, regime: (v) => `in a ${v} market`, align: (v) => (v === 'against' ? 'against the higher-timeframe trend' : v === 'aligned' ? 'with the higher-timeframe trend' : 'when the timeframes disagree'), sym: (v) => (v === 'BTCUSD' ? 'on Bitcoin' : v === 'XAUUSD' ? 'on gold' : `on ${v}`) };
export const describeKey = (key: string) => key.split('+').map((p) => { const [k, v] = p.split(':'); return WORDS[k!]?.(v!) ?? p; }).join(' ');
export interface Rule extends Stat { key: string; kind: 'avoid' | 'favour'; text: string; since: number }
/**
 * Conditions that are reliably bad (or good). A rule needs at least `minN` trades, a 90% interval that stays on one side of a small margin, and the same sign in the older half and
 * the newer half of the trades (so one lucky or unlucky stretch cannot make a rule). At most `maxRules` are kept, strongest first; a pair is dropped when one of its parts already says it.
 */
export function buildRules(lessons: Lesson[], now: number, o: { minN?: number; maxRules?: number } = {}): Rule[] {
  const minN = o.minN ?? 25, maxRules = o.maxRules ?? 12, by = new Map<string, Lesson[]>();
  for (const l of lessons) { if (!l.base) continue; for (const k of keysOf(l)) { const a = by.get(k); if (a) a.push(l); else by.set(k, [l]); } }
  const out: Rule[] = [];
  for (const [key, ls] of by) {
    if (ls.length < minN) continue; ls.sort((a, b) => a.at - b.at); const s = summarize(ls.map((l) => l.r)), half = Math.floor(ls.length / 2), a = summarize(ls.slice(0, half).map((l) => l.r)), b = summarize(ls.slice(half).map((l) => l.r));
    const kind = s.hi90 < -0.05 && a.avgR < 0 && b.avgR < 0 ? 'avoid' : s.lo90 > 0.05 && a.avgR > 0 && b.avgR > 0 ? 'favour' : null; if (!kind || a.n < 8 || b.n < 8) continue;
    out.push({ ...s, key, kind, since: now, text: kind === 'avoid' ? `Skip ${describeKey(key)}: ${s.n} trades averaged ${s.avgR}R and won ${Math.round(s.winRate * 100)}%.` : `Favour ${describeKey(key)}: ${s.n} trades averaged +${s.avgR}R and won ${Math.round(s.winRate * 100)}%.` });
  }
  const kept = out.filter((r) => !r.key.includes('+') || !r.key.split('+').some((p) => out.some((x) => x.key === p && x.kind === r.kind)));
  return kept.sort((x, y) => Math.abs(y.avgR) * Math.sqrt(y.n) - Math.abs(x.avgR) * Math.sqrt(x.n)).slice(0, maxRules);
}
/** What the rulebook says about a trade that is about to be made: a reason to skip it, or a bigger size. */
export function checkRules(rules: Rule[], c: Cond): { block: Rule | null; mult: number; favoured: Rule[] } {
  const keys = new Set(keysOf(c)), hit = rules.filter((r) => keys.has(r.key)), block = hit.find((r) => r.kind === 'avoid') ?? null, favoured = hit.filter((r) => r.kind === 'favour');
  return { block, favoured, mult: block ? 1 : 1 + 0.25 * Math.min(2, favoured.length) };
}

// ── The tournament ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface VariantRow { variant: Variant; stat: Stat; open: number }
export interface TournamentEvent { at: number; kind: 'promoted' | 'retired' | 'added'; text: string }
/** Compares the variants on their most recent trades. Pure: returns what should change. */
export function tournament(variants: Variant[], lessons: Lesson[], champion: Variant, o: { window?: number; minN?: number; margin?: number } = {}): { promote: Variant | null; retire: string[]; rows: Array<{ id: string; stat: Stat }> } {
  const window = o.window ?? 120, minN = o.minN ?? 40, margin = o.margin ?? 0.1, rows = variants.map((v) => ({ id: v.id, stat: summarize(lessons.filter((l) => l.variant === v.id).sort((a, b) => b.at - a.at).slice(0, window).map((l) => l.r)) }));
  const twin = rows.find((r) => r.id === 'twin')?.stat, cand = variants.filter((v) => v.id !== 'twin' && !v.control && v.id !== champion.id).map((v) => ({ v, s: rows.find((r) => r.id === v.id)!.stat })).filter((x) => x.s.n >= minN && x.s.lo90 > 0).sort((a, b) => b.s.avgR - a.s.avgR);
  const best = cand[0], promote = best && twin && twin.n >= minN && best.s.avgR > twin.avgR + margin ? best.v : best && (!twin || twin.n < minN) && best.s.lo90 > 0.1 ? best.v : null;
  const retire = variants.filter((v) => v.id !== 'twin' && !v.control && v.id !== 'loose').filter((v) => { const s = rows.find((r) => r.id === v.id)!.stat; return s.n >= 60 && s.hi90 < 0; }).map((v) => v.id);
  return { promote, retire, rows };
}

// ── The diary ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface DiaryEntry { day: string; headline: string; lines: string[] }
/** "What I learned today", from the day's lessons and what changed in the rulebook and the tournament. Plain facts only. */
export function buildDiary(day: string, today: Lesson[], rulesBefore: Rule[], rulesAfter: Rule[], events: TournamentEvent[]): DiaryEntry {
  const real = today.filter((l) => l.real), sh = today.filter((l) => !l.real), net = (ls: Lesson[]) => r2(ls.reduce((a, l) => a + l.r, 0)), lines: string[] = [];
  lines.push(real.length ? `The demo account finished ${real.length} trade${real.length > 1 ? 's' : ''}: ${net(real) >= 0 ? '+' : ''}${net(real)}R (${real.filter((l) => l.r > 0).length} won).` : 'The demo account finished no trades today (it only trades when its rules and limits allow).');
  if (sh.length) lines.push(`The ${new Set(sh.map((l) => l.variant)).size} challengers finished ${sh.length} paper trades between them: ${net(sh) >= 0 ? '+' : ''}${net(sh)}R.`);
  const lost = today.filter((l) => l.r < 0), causes = new Map<Cause, number>(); for (const l of lost) for (const c of l.causes) causes.set(c, (causes.get(c) ?? 0) + 1);
  const top = [...causes.entries()].sort((a, b) => b[1] - a[1])[0]; if (lost.length && top) lines.push(`Why trades lost: ${lost.length} lost, most often because ${CAUSE_TEXT[top[0]]} (${top[1]} of them).`);
  const had = new Set(rulesBefore.map((r) => `${r.kind}:${r.key}`)), has = new Set(rulesAfter.map((r) => `${r.kind}:${r.key}`));
  for (const r of rulesAfter) if (!had.has(`${r.kind}:${r.key}`)) lines.push(`New rule: ${r.text}`); for (const r of rulesBefore) if (!has.has(`${r.kind}:${r.key}`)) lines.push(`Rule dropped (no longer holds): ${r.text.replace(/^(Skip|Favour) /, '')}`);
  for (const e of events) lines.push(e.text);
  const changed = lines.some((l) => /^(New rule|Rule dropped|The champion)/.test(l)), tomorrow = rulesAfter.filter((r) => r.kind === 'avoid').slice(0, 2).map((r) => describeKey(r.key));
  if (tomorrow.length) lines.push(`Tomorrow: it will skip ${tomorrow.join(' and ')}.`);
  return { day, headline: today.length === 0 ? 'Quiet day: nothing finished.' : changed ? 'Learned something new today.' : net(real) < 0 ? 'A losing day, and the lessons are written down.' : 'No change to the rules today.', lines };
}

// ── The store ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
interface State { v: 1; lessons: Lesson[]; rules: Rule[]; rulesAt: number; champion: Variant; variants: Variant[]; shadows: ShadowPos[]; pendingVec: Record<string, number[]>; diary: DiaryEntry[]; lastDiaryDay: string; events: TournamentEvent[]; seed: number; nextId: number; lastTournament: number }
const MAX_LESSONS = 3000, MAX_SHADOWS = 80;
export class Learning {
  private s: State;
  constructor(private file?: string, private now: () => number = Date.now) {
    this.s = { v: 1, lessons: [], rules: [], rulesAt: 0, champion: { ...CHAMPION }, variants: SEED_CHALLENGERS.map((v) => ({ ...v })), shadows: [], pendingVec: {}, diary: [], lastDiaryDay: '', events: [], seed: 1, nextId: 1, lastTournament: 0 };
    try { if (file && existsSync(file)) { const j = JSON.parse(readFileSync(file, 'utf8')) as Partial<State>; if (j.v === 1) this.s = { ...this.s, ...j, champion: { ...CHAMPION, ...j.champion }, variants: Array.isArray(j.variants) && j.variants.length ? j.variants : this.s.variants }; } } catch { /* start fresh */ }
  }
  private save() { if (!this.file) return; try { mkdirSync(dirname(this.file), { recursive: true }); const tmp = `${this.file}.tmp`; writeFileSync(tmp, JSON.stringify(this.s), { mode: 0o600 }); renameSync(tmp, this.file); } catch { /* kept in memory */ } }
  champion(): Variant { return this.s.champion; } variants(): Variant[] { return this.s.variants; } rules(): Rule[] { return this.s.rules; } lessons(): Lesson[] { return this.s.lessons; } diary(): DiaryEntry[] { return this.s.diary; } events(): TournamentEvent[] { return this.s.events; } shadows(): ShadowPos[] { return this.s.shadows; }
  /** Remembers the market's numbers when a real trade opens, so its lesson can teach the model when it finishes. */
  rememberVec(orderId: string, vec: number[]) { this.s.pendingVec[orderId] = vec; const keys = Object.keys(this.s.pendingVec); if (keys.length > 200) for (const k of keys.slice(0, keys.length - 200)) delete this.s.pendingVec[k]; }
  takeVec(orderId: string): number[] | undefined { const v = this.s.pendingVec[orderId]; delete this.s.pendingVec[orderId]; return v; }
  add(l: Lesson) { if (this.s.lessons.some((x) => x.id === l.id)) return; this.s.lessons.push(l); if (this.s.lessons.length > MAX_LESSONS) this.s.lessons.splice(0, this.s.lessons.length - MAX_LESSONS); this.save(); }
  /** Rebuilds the rulebook from the lessons (cheap; done after finished trades and once an hour). */
  refreshRules(): Rule[] { const t = this.now(), prev = new Map(this.s.rules.map((r) => [`${r.kind}:${r.key}`, r.since])), next = buildRules(this.s.lessons, t).map((r) => ({ ...r, since: prev.get(`${r.kind}:${r.key}`) ?? t })); this.s.rules = next; this.s.rulesAt = t; this.save(); return next; }
  /** Rebuilds the rulebook if it is older than `maxAgeMs`. */
  refreshRulesIfStale(maxAgeMs = 3_600_000): void { if (this.now() - this.s.rulesAt > maxAgeMs) this.refreshRules(); }
  check(c: Cond) { return checkRules(this.s.rules, c); }
  /** The bot's own results as training rows: they count three times as much as one row of old history. Only trades that followed the model's own exits can teach it. */
  liveRecords(weight = 3, symbol?: string): MemRecord[] { return this.s.lessons.filter((l) => l.base && l.vec && l.vec.length && (!symbol || l.symbol === symbol)).map((l) => ({ id: `live-${l.id}`, time: l.at, direction: l.direction, strategy: 'zones' as const, session: l.session, outcome: l.outcome, r: l.r, won: l.r > 0, entry: 0, stop: 0, target: 0, vec: l.vec!, weight, source: 'live' as const, reason: 'The bot\'s own trade' })); }
  /** Opens the shadow trades of every challenger (and the champion's twin) for this closed candle. The champion's own trade is the real demo account, not a shadow. */
  openShadows(m: { symbol: string; price: number; atr: number; time: number; outlook: Outlook | null; ctx: { session: string; regime?: string; bias?: string }; align: (d: 'long' | 'short') => Align; vec?: number[]; rules: (d: 'long' | 'short') => { block: Rule | null } }): ShadowPos[] {
    const opened: ShadowPos[] = [], rnd = rng(this.s.seed++ ^ (m.time >>> 3));
    for (const v of this.s.variants) {
      if (this.s.shadows.some((p) => p.variant === v.id && p.symbol === m.symbol)) continue; const dir = pickSide(m.outlook, v, rnd()); if (!dir) continue;
      if (v.useRules && m.rules(dir).block) continue; const p = openShadow(v, m.symbol, dir, m.price, m.atr, m.time, { ...m.ctx, align: m.align(dir) }, m.vec); if (p && this.s.shadows.length < MAX_SHADOWS) { this.s.shadows.push(p); opened.push(p); }
    }
    if (opened.length) this.save(); return opened;
  }
  /** Moves every shadow trade of a market forward by one closed candle; finished ones become lessons. */
  advanceShadows(symbol: string, c: { time: number; open: number; high: number; low: number; close: number }): ShadowResult[] {
    const done: ShadowResult[] = [], keep: ShadowPos[] = [];
    for (const p of this.s.shadows) { if (p.symbol !== symbol) { keep.push(p); continue; } const r = advanceShadow(p, c, c.time + 900_000); if (r) done.push(r); else keep.push(p); }
    this.s.shadows = keep;
    for (const r of done) this.add(lessonOf({ direction: r.pos.direction, entry: r.pos.entry, stop: r.pos.stop, best: r.pos.best, outcome: r.outcome, r: r.r, bars: r.bars, atr: r.pos.atr, regime: r.pos.regime, align: r.pos.align }, { id: r.pos.id, at: r.closedAt, symbol, variant: r.pos.variant, real: false, base: r.pos.base, session: r.pos.session, bias: r.pos.bias, vec: r.pos.vec }));
    if (done.length) this.save(); return done;
  }
  /** Compares the variants; promotes a clearly better one to champion, retires the confidently losing ones and adds mutations of the best. Returns what happened. */
  runTournament(): TournamentEvent[] {
    const t = this.now(), ev: TournamentEvent[] = []; if (t - this.s.lastTournament < 6 * 3_600_000) return ev; this.s.lastTournament = t;
    const res = tournament(this.s.variants, this.s.lessons, this.s.champion);
    if (res.promote) { const old = this.s.champion, p = res.promote; this.s.lessons = this.s.lessons.map((l) => (l.variant === 'twin' ? { ...l, variant: 'twin-old' } : l)); this.s.champion = { ...p, id: 'champion', label: 'Champion', useRules: true }; this.s.variants = this.s.variants.map((v) => (v.id === 'twin' ? { ...this.s.champion, id: 'twin', label: 'Champion twin (measured the same way)' } : v)).filter((v) => v.id !== p.id);
      this.s.variants.push({ ...old, id: `prev-${this.s.nextId++}`, label: `Former champion (${old.stopAtr} ATR stop, ${old.rr}R target)`, useRules: false });
      ev.push({ at: t, kind: 'promoted', text: `The champion changed: "${p.label}" beat the old champion over its last ${res.rows.find((r) => r.id === p.id)?.stat.n} trades (it now trades the demo account with a ${p.stopAtr} ATR stop, ${p.rr}R target, up to ${p.maxBars} candles${p.requireUseful ? '' : ', without waiting for the model\'s own test'}).` }); }
    for (const id of res.retire) { const v = this.s.variants.find((x) => x.id === id); if (!v) continue; this.s.variants = this.s.variants.filter((x) => x.id !== id); ev.push({ at: t, kind: 'retired', text: `Retired "${v.label}": it kept losing (${res.rows.find((r) => r.id === id)?.stat.avgR}R over ${res.rows.find((r) => r.id === id)?.stat.n} trades).` }); }
    const live = this.s.variants.filter((v) => !v.control && v.id !== 'twin'); while (this.s.variants.length < 8 && live.length) {
      const best = [...live].sort((a, b) => (res.rows.find((r) => r.id === b.id)?.stat.avgR ?? -9) - (res.rows.find((r) => r.id === a.id)?.stat.avgR ?? -9))[0]!, id = `m${this.s.nextId++}`, child = mutate(best, rng(this.s.seed++), id);
      this.s.variants.push(child); ev.push({ at: t, kind: 'added', text: `New challenger "${child.label}" (stop ${child.stopAtr} ATR, target ${child.rr}R, hold ${child.maxBars} candles).` });
    }
    this.s.events = [...this.s.events, ...ev].slice(-40); this.save(); return ev;
  }
  /** Writes yesterday's diary entry once the UTC day has changed. */
  maybeDiary(): DiaryEntry | null {
    const day = new Date(this.now()).toISOString().slice(0, 10); if (!this.s.lastDiaryDay) { this.s.lastDiaryDay = day; this.save(); return null; } if (this.s.lastDiaryDay === day) return null;
    const done = this.s.lastDiaryDay, before = this.s.rules, after = this.refreshRules(), ev = this.runTournament(), today = this.s.lessons.filter((l) => new Date(l.at).toISOString().slice(0, 10) === done);
    const entry = buildDiary(done, today, before, after, ev); this.s.diary = [entry, ...this.s.diary].slice(0, 30); this.s.lastDiaryDay = day; this.save(); return entry;
  }
  /** A summary for the bot page and the agent. */
  summary() {
    const rows = this.s.variants.map((v) => ({ id: v.id, label: v.label, stopAtr: v.stopAtr, rr: v.rr, maxBars: v.maxBars, control: !!v.control, stat: summarize(this.s.lessons.filter((l) => l.variant === v.id).sort((a, b) => b.at - a.at).slice(0, 120).map((l) => l.r)), open: this.s.shadows.filter((p) => p.variant === v.id).length }));
    const real = this.s.lessons.filter((l) => l.real), causes: Record<string, number> = {}; for (const l of this.s.lessons.filter((x) => x.r < 0)) for (const c of l.causes) causes[c] = (causes[c] ?? 0) + 1;
    return { champion: this.s.champion, championStat: summarize(real.filter((l) => l.variant === 'champion').map((l) => l.r)), variants: rows, rules: this.s.rules, diary: this.s.diary.slice(0, 7), events: this.s.events.slice(-8).reverse(), causes, lessons: this.s.lessons.length, taught: this.s.lessons.filter((l) => l.base && l.vec).length, recent: this.s.lessons.slice(-12).reverse().map((l) => ({ at: l.at, symbol: l.symbol, variant: l.variant, real: l.real, direction: l.direction, r: l.r, outcome: l.outcome, causes: l.causes })) };
  }
}
