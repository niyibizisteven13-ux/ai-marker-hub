import { specOf, type SymbolId } from '@bwenge/data';
import { AiError } from './claude.js';
import { readWhole, writeWhole } from './file.js';

const DAY = 86_400_000, HOUR = 3_600_000, dayOf = (t: number) => Math.floor(t / DAY), r3 = (n: number) => Math.round(n * 1000) / 1000;
/** One day of study by one brain on one market (or on all of them). The last lesson of the day counts. */
export interface Step { at: number; /** For example `patterns:XAUUSD`, or `trend`. */ id: string; /** How good it was on candles it had not studied, 0 to 1. Null while there are too few to judge. */ score: number | null; /** What it has to beat: guessing, or the simple way. */ base: number; /** How much it has studied. */ n: number; /** It got better, and the new version was kept. */ better: boolean }
/** The person stopped it, or asked too much: that says nothing about the AI. */
const PERSONAL = /^(Stopped\.|Your last question|That is all|Ask a question|Lite is busy)/;
export type Which = 'lite' | 'main';
export interface Check { at: number; ok: boolean | null; /** Until the whole answer was there. */ ms: number; text: string }
interface Saved { steps: Step[]; checks: Partial<Record<Which, Check>> }
interface Side { verdict: string; auc: number }
/** The skill of a buy side and a sell side together. Only sides with enough candles count. */
export const skill = (q: { buy: Side; sell: Side } | null | undefined): number | null => { const v = [q?.buy, q?.sell].flatMap((s) => (s && s.verdict !== 'too_few' ? [s.auc] : [])); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };

export interface BrainFacts { id: string; on: boolean; /** Numbers in it. */ size?: number; /** Of those, grown here. */ grown?: number; /** Its markets, when it studies each on its own. */ markets?: Array<{ symbol: string; n: number; at: number; score: number | null; note?: string }>; n: number; at: number; score: number | null; base: number }
export interface ModelsOptions {
  file: string; brains: () => BrainFacts[]; /** What the trade lessons came to. */ rules?: () => { on: boolean; lessons: number; rules: number; tested: number; best: string; events: Array<{ at: number; text: string }> };
  /** Asks one real question, the same way a person's question goes. Missing: that AI is not set up. */ ask: Partial<Record<Which, (onText: (t: string) => void) => Promise<string>>>;
  /** What the AI is. */ name: Partial<Record<Which, string>>; live?: () => { up: boolean; running: number; waiting: number } | null;
  runs: () => Array<{ at: number; ms: number; error?: string; user: string; usage?: { model: string } }>; /** The free AI stopped answering, or is back. */ onChange?: (ok: boolean, why: string) => void; /** An email can reach the owner. */ mails?: boolean; /** How the chances of the next day did. */ chances?: () => ReturnType<import('./marketMind.js').MarketMind['record']>; /** How the AI's own sides did. */ own?: () => ReturnType<import('./standing.js').Standing['record']>; /** The rules over the AI's own trades, and what they are worth. */ risk?: () => ReturnType<import('./riskDesk.js').Risk['view']>; /** What the movement specialist sees, and how it did. */ moves?: () => ReturnType<import('./movementDesk.js').Movement['record']>; /** The days, newest first. */ days?: () => import('./dayReport.js').DayReport[]; now?: () => number; log?: (m: string) => void;
}
export type Models = ReturnType<typeof createModels>;

/** Watches the models for the owner: does each one answer, and does each brain get better. */
export function createModels(o: ModelsOptions) {
  const now = o.now ?? Date.now, log = o.log ?? (() => {}), had = readWhole<Saved>(o.file, log), s: Saved = { steps: had?.steps ?? [], checks: had?.checks ?? {} }, busy: Partial<Record<Which, Check>> = {}; let bad = 0, told = false;
  const save = () => { try { writeWhole(o.file, JSON.stringify(s)); } catch (e) { log(`models: could not save, ${(e as Error).message}`); } };
  /** Writes down a lesson: one line a day for each brain and market, a year of them. */
  const note = (x: Omit<Step, 'at'> & { at?: number }) => {
    const step: Step = { ...x, at: x.at ?? now(), score: x.score === null ? null : r3(x.score), base: r3(x.base) }, i = s.steps.findIndex((p) => p.id === step.id && dayOf(p.at) === dayOf(step.at));
    if (i >= 0) { if (s.steps[i]!.at > step.at) return; step.better ||= s.steps[i]!.better; s.steps.splice(i, 1); } s.steps = [...s.steps, step].filter((p) => now() - p.at < 366 * DAY).sort((a, b) => a.at - b.at); save();
  };
  const answered = (w: Which) => o.runs().filter((r) => r.user !== 'system' && now() - r.at < DAY && !PERSONAL.test(r.error ?? '') && (r.usage?.model === 'lite') === (w === 'lite') && (r.usage || w === 'main'));
  /** Asks now, and keeps the answer. One at a time for each AI. */
  const check = async (w: Which): Promise<Check | null> => {
    const ask = o.ask[w]; if (!ask) return null; if (busy[w]) return busy[w]!; const t0 = now(), c: Check = { at: t0, ok: null, ms: 0, text: '' }; busy[w] = c;
    try { const full = await ask((t) => { c.text = (c.text + t).slice(0, 1500); }); c.text = full.slice(0, 1500); c.ok = full.trim().length > 1; } catch (e) { c.ok = false; c.text = e instanceof AiError ? e.message : 'It could not answer.'; log(`models: the ${w} AI did not answer, ${(e as Error).message}`); }
    c.ms = now() - t0; delete busy[w]; s.checks[w] = c; save(); if (w === 'lite') heard(c.ok, c.text); return c;
  };
  /** Once is a hiccup; twice in a row is news. */
  const heard = (ok: boolean, why: string) => { if (ok) { bad = 0; if (told) { told = false; o.onChange?.(true, why); } } else if (++bad >= 2 && !told) { told = true; o.onChange?.(false, why); } };
  /** The last sign of life: a person's answer or our own check, whichever is newer. */
  const last = (w: Which) => { const c = s.checks[w], r = answered(w).at(-1); return r && (!c || r.at + r.ms > c.at + c.ms) ? { at: r.at, ok: !r.error, ms: r.ms, text: r.error ?? '', person: true } : c ? { ...c, person: false } : null; };
  /** Every few minutes: nobody asked for an hour, so ask. After a failure, ask again at once. */
  const tick = async () => { if (!o.ask.lite) return; const l = last('lite'); if (l?.ok && now() - l.at < HOUR) return; await check('lite'); };
  const line = (id: string) => {
    const mine = s.steps.filter((p) => (p.id === id || p.id.startsWith(`${id}:`)) && p.score !== null), days = [...new Set(mine.map((p) => dayOf(p.at)))].sort((a, b) => a - b), at = new Map<string, Step>(); let i = 0;
    // Markets are studied on different days: each one keeps its last score until its next lesson.
    return days.map((d) => { while (i < mine.length && dayOf(mine[i]!.at) <= d) { at.set(mine[i]!.id, mine[i]!); i++; } const v = [...at.values()], mean = (k: 'score' | 'base') => r3(v.reduce((a, p) => a + p[k]!, 0) / v.length); return { day: d, score: mean('score'), base: mean('base'), of: v.length }; });
  };
  return {
    note, check, tick, last, steps: () => s.steps,
    view() {
      const one = (w: Which) => { const day = answered(w), good = day.filter((r) => !r.error); return { set: !!o.ask[w], name: o.name[w] ?? '', answers: good.length, failed: day.length - good.length, usual: good.length ? good.map((r) => r.ms).sort((a, b) => a - b)[good.length >> 1]! : null, last: last(w), now: busy[w] ? { ...busy[w]!, ms: now() - busy[w]!.at } : null, ...(w === 'lite' ? { live: o.live?.() ?? null } : {}) }; };
      const brains = o.brains().map((b) => { const mine = s.steps.filter((p) => p.id === b.id || p.id.startsWith(`${b.id}:`)), marks = b.markets?.map((m) => ({ ...m, score: m.score === null ? null : r3(m.score), name: specOf(m.symbol as SymbolId).name, better: mine.filter((p) => p.id === `${b.id}:${m.symbol}` && p.better).length })); const drawn = line(b.id), end = drawn.at(-1), score = end?.score ?? b.score; return { ...b, score: score === null ? null : r3(score), base: r3(end?.base ?? b.base), ...(marks ? { markets: marks } : {}), better: mine.filter((p) => p.better).length, lessons: mine.length, line: drawn }; });
      return { at: now(), days: o.days?.() ?? [], chances: o.chances?.() ?? [], own: o.own?.() ?? null, risk: o.risk?.() ?? null, moves: o.moves?.() ?? null, mails: !!o.mails, ai: { lite: one('lite'), main: one('main') }, brains, rules: o.rules?.() ?? null, steps: s.steps.slice(-40).reverse().map((p) => { const [id, sym] = p.id.split(':'); return { ...p, id: id!, market: sym ? specOf(sym as SymbolId).name : null }; }) };
    },
  };
}
