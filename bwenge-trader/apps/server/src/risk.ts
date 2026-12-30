/**
 * The risk manager: fixed rules between an idea and an order. It never picks a side and never makes a trade bigger, it only gives a size or says no.
 * Plain arithmetic, so no model can talk its way around it. The same function sizes ideas on paper and, once it has passed and the owner switched it on,
 * holds back the bot's own real orders.
 */
import type { BotDesk } from './broker.js';

export const DAY = 86_400_000;
/** All in percent of the account. */
export const RISK = {
  /** At risk in one trade. */ trade: 0.5, /** At risk in trades that are really the same bet. */ bet: 1, /** Lost in a day, counting what could still be lost in open trades. */ day: 2, /** The same in a week. */ week: 5,
  /** Below this a trade is not worth its costs. */ least: 0.1, /** Closed trades before a way of trading can be paused for losing. */ judge: 100, /** Its latest trades that count. */ latest: 200, /** How sure a leak has to be, in standard errors. */ leak: 3,
  /** What a way has to show before it may use real money: closed trades that got a size, whole weeks, how clearly the usual week is above zero (in standard errors), and the deepest fall. */ pass: { trades: 200, weeks: 12, clear: 2.5, drop: 10 },
};
export type Rules = typeof RISK;
export interface Idea { id: string; /** The way of trading it comes from. Each has a record of its own. */ way: string; symbol: string; side: 'long' | 'short'; at: number }
export interface Kept extends Idea { /** What it may lose at the stop, in percent of the account. 0: left out. */ percent: number; why: string; end?: number; /** The result for each 1 at risk, costs in. */ r?: number }
export interface Size { percent: number; why: string }
/** Money at risk right now, and what was made or lost since the day and the week began, in percent. */
export interface Account { open: Array<{ symbol: string; side: 'long' | 'short'; percent: number }>; today: number; week: number }
/** How much two markets move together, -1 to 1. */
export type Alike = (a: string, b: string) => number;

/** Monday is the first day of the week. All days are UTC. */
export const dayOf = (t: number) => Math.floor(t / DAY), weekOf = (t: number) => Math.floor((dayOf(t) + 3) / 7);
const WEEKDAY = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
export const partOf = (t: number) => { const h = new Date(t).getUTCHours(); return h < 7 ? 'Asian hours' : h < 13 ? 'London hours' : h < 21 ? 'New York hours' : 'late hours'; };
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / (v.length || 1);

/** The size of a new trade when only the account counts: one trade, one bet, the day and the week. */
export function room(a: Account, x: { symbol: string; side: 'long' | 'short' }, alike: Alike, k: Rules = RISK, want = k.trade): Size {
  const risk = a.open.reduce((s, o) => s + o.percent, 0), same = a.open.reduce((s, o) => s + o.percent * Math.max(0, (o.side === x.side ? 1 : -1) * alike(o.symbol, x.symbol)), 0);
  const all: Size[] = [{ percent: Math.min(k.trade, want), why: '' }, { percent: k.bet - same, why: 'Trades that move together are at their limit.' }, { percent: k.day + Math.min(0, a.today) - risk, why: a.today <= -k.day ? 'The day’s loss limit is reached.' : 'With the open trades, the day’s loss limit is full.' }, { percent: k.week + Math.min(0, a.week) - risk, why: a.week <= -k.week ? 'The week’s loss limit is reached.' : 'With the open trades, the week’s loss limit is full.' }];
  const s = all.reduce((p, q) => (q.percent < p.percent ? q : p)), percent = Math.floor(s.percent * 100 + 1e-6) / 100; return percent < k.least ? { percent: 0, why: s.why || 'Too small to be worth its costs.' } : { percent, why: s.why && percent < want ? `Smaller. ${s.why}` : '' };
}

export interface Leak { what: string; n: number; r: number }
const spots = (x: Idea) => [WEEKDAY[new Date(x.at).getUTCDay()]!, partOf(x.at), x.symbol];
/** Where the closed trades clearly lose: a weekday, a part of the day or a market. Many places are looked at, so only a loss that is very unlikely to be bad luck counts. It is told, not acted on: on five years of coins, staying out of such places made the result worse. */
export function leaks(done: Kept[], k: Rules = RISK): Leak[] {
  const by = new Map<string, Map<number, number[]>>(); for (const x of done) if (x.r !== undefined) for (const s of spots(x)) { const m = by.get(s) ?? new Map<number, number[]>(), d = dayOf(x.at); by.set(s, m); m.set(d, [...(m.get(d) ?? []), x.r]); }
  // Trades of one day end together, so a day counts once.
  return [...by].flatMap(([what, m]) => { const all = [...m.values()].flat(), days = [...m.values()].map(mean), a = mean(days), sd = Math.sqrt(mean(days.map((v) => (v - a) ** 2))); return all.length >= k.judge && days.length >= 30 && a + (k.leak * sd) / Math.sqrt(days.length) < 0 ? [{ what, n: all.length, r: mean(all) }] : []; });
}
/** Has this way of trading lost over its latest trades? Every idea keeps being followed, so a paused way can earn its place back. */
export function paused(done: Kept[], k: Rules = RISK): boolean { const v = done.filter((x) => x.r !== undefined); return v.length >= k.judge && mean(v.slice(-k.latest).map((x) => x.r!)) < 0; }

/** The size for an idea, from everything that was known at that moment. */
export function sizeOf(book: Kept[], x: Idea, alike: Alike, k: Rules = RISK): Size {
  const done = book.filter((y) => y.end !== undefined && y.end <= x.at), mine = done.filter((y) => y.way === x.way).sort((a, b) => a.end! - b.end!); if (paused(mine, k)) return { percent: 0, why: 'This way of trading lost over its latest trades, so it is paused.' };
  const sum = (f: (t: number) => number) => done.filter((y) => y.percent && f(y.end!) === f(x.at)).reduce((a, y) => a + y.percent * y.r!, 0);
  return room({ open: book.filter((y) => y.percent > 0 && y.at <= x.at && !(y.end !== undefined && y.end <= x.at)), today: sum(dayOf), week: sum(weekOf) }, x, alike, k);
}

export interface Result { n: number; won: number; /** For each 1 at risk. */ r: number; /** The account since the start, in percent. */ gain: number; /** The deepest fall from a top, in percent. */ drop: number; worstDay: number; worstWeek: number }
/** What an account that took these sizes made. */
export function resultOf(list: Array<{ end: number; r: number; percent: number }>): Result {
  let v = 100, top = 100, drop = 0; const days = new Map<number, number>(), weeks = new Map<number, number>(), t = list.filter((x) => x.percent > 0).sort((a, b) => a.end - b.end), add = (m: Map<number, number>, k: number, n: number) => m.set(k, (m.get(k) ?? 0) + n);
  for (const x of t) { const p = x.percent * x.r; v *= 1 + p / 100; top = Math.max(top, v); drop = Math.max(drop, 100 * (1 - v / top)); add(days, dayOf(x.end), p); add(weeks, weekOf(x.end), p); }
  return { n: t.length, won: t.filter((x) => x.r > 0).length, r: mean(t.map((x) => x.r)), gain: v - 100, drop, worstDay: Math.min(0, ...days.values()), worstWeek: Math.min(0, ...weeks.values()) };
}

export interface Exam { ok: boolean; steps: Array<{ what: string; ok: boolean; now: string }> }
/** May this way of trading use real money? Judged week by week, because trades of one week win and lose together. In a test on old prices with every edge taken out, pure luck passed 0 of 32 times in two years. */
export function examOf(kept: Kept[], now: number, k: Rules = RISK): Exam {
  const done = kept.filter((x) => x.percent > 0 && x.r !== undefined && x.end !== undefined).sort((a, b) => a.end! - b.end!), res = resultOf(done.map((x) => ({ end: x.end!, r: x.r!, percent: x.percent }))), from = done.length ? weekOf(Math.min(...done.map((x) => x.at))) : weekOf(now), weeks = done.length ? weekOf(now) - from : 0;
  const by = new Map<number, number>(); for (const x of done) by.set(weekOf(x.end!), (by.get(weekOf(x.end!)) ?? 0) + x.percent * x.r!); const v = Array.from({ length: weeks }, (_, i) => by.get(from + i) ?? 0), m = mean(v), sd = v.length > 1 ? Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / (v.length - 1)) : Infinity, clear = v.length > 1 && m - (k.pass.clear * sd) / Math.sqrt(v.length) > 0, fresh = done.length > 0 && now - done.at(-1)!.end! < 30 * DAY;
  const steps = [{ what: `${k.pass.trades} closed trades`, ok: done.length >= k.pass.trades, now: `${done.length}` }, { what: `${k.pass.weeks} weeks`, ok: weeks >= k.pass.weeks, now: `${weeks}` }, { what: 'A clear profit, not luck', ok: done.length >= k.pass.trades && weeks >= k.pass.weeks && clear, now: done.length ? `${res.gain >= 0 ? '+' : ''}${res.gain.toFixed(1)}%` : '–' }, { what: `Never more than ${k.pass.drop}% down`, ok: done.length > 0 && res.drop <= k.pass.drop, now: done.length ? `${res.drop.toFixed(1)}%` : '–' }, { what: 'A trade in the last 30 days', ok: fresh, now: fresh ? 'Yes' : 'No' }];
  return { ok: steps.every((s) => s.ok), steps };
}

/** An order or trade of the bot that is not over: its two sides together lose only one risk when one takes the other off. */
export interface Mine { symbol: string; side: 'long' | 'short'; /** In the account's money. */ risk: number; ticket?: string; tag?: string }
/** The whole account at the broker, the person's own trades too. A sentence when the risk of something on it cannot be known: then nothing new may open. */
export function accountOf(d: Pick<BotDesk, 'balance' | 'equity' | 'open' | 'wait' | 'done'>, mine: Mine[], now: number): Account | string {
  const worth = Math.min(d.balance, d.equity); if (!(worth > 0)) return 'The balance of the account is not known.'; const open: Account['open'] = [], add = (symbol: string | null, side: 'long' | 'short', money: number) => open.push({ symbol: symbol ?? '?', side, percent: (100 * money) / worth }), known = (x: { id: string; tag?: string }) => mine.some((m) => m.ticket === x.id || (!!m.tag && m.tag === x.tag));
  for (const m of mine) { if (!(m.risk > 0)) return 'The risk of an open order is not known.'; add(m.symbol, m.side, m.risk); }
  for (const t of d.open) { if (known(t)) continue; if (!t.sl) return `An open trade on ${t.name} has no stop, so its risk is not known.`; const s = t.side === 'long' ? 1 : -1, away = s * (t.entry - t.sl), moved = s * (t.price - t.entry); if (away <= 0) continue; const unit = moved ? t.profit / moved : NaN; if (!(unit > 0)) return `The risk of an open trade on ${t.name} is not known yet.`; add(t.symbol, t.side, unit * away); }
  const other = d.wait.find((w) => !known(w)); if (other) return `An order that is not the bot’s waits on ${other.name}, so its risk is not known.`;
  const sum = (f: (t: number) => number) => (100 * d.done.filter((x) => f(x.time) === f(now)).reduce((a, x) => a + x.net, 0)) / worth; return { open, today: sum(dayOf), week: sum(weekOf) };
}
