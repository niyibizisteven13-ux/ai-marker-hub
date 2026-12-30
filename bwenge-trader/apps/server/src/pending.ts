import { randomBytes } from 'node:crypto';
import { specOf } from '@bwenge/data';
import type { BreakoutPlan, Ref, Side } from './breakout.js';
import type { BotDesk, BrokerApi } from './broker.js';
import type { TradeContext } from './lessons.js';
import { tagOf } from './orders.js';
import type { PaperBook } from './paper.js';
import type { Mine, Size } from './risk.js';

/**
 * Where the bot's buy stops and sell stops live after the decision. One desk, two ways to carry an order out: the paper book, or the owner's own
 * MetaTrader. A plan belongs to one of them for its whole life. A real order's state is only ever what the broker reported: nothing is filled,
 * closed or cancelled here by guessing, and an order whose answer got lost is looked for, never sent again.
 */
export type Mode = 'paper' | 'real';
export type LegState = 'sending' | 'waiting' | 'removing' | 'open' | 'closed' | 'cancelled' | 'expired' | 'refused' | 'unsure';
const NEXT: Record<LegState, LegState[]> = {
  sending: ['waiting', 'open', 'closed', 'refused', 'unsure', 'cancelled', 'expired'], unsure: ['waiting', 'open', 'closed', 'cancelled', 'expired', 'refused'], waiting: ['removing', 'open', 'closed', 'cancelled', 'expired'],
  removing: ['waiting', 'open', 'closed', 'cancelled', 'expired'], open: ['closed'], closed: [], cancelled: [], expired: [], refused: [],
};
export interface Leg {
  side: Side; entry: number; stop: number; target: number; lots: number; /** Money lost at the stop. */ risk: number; state: LegState; /** The paper order, or the order on its way to MetaTrader. */ ref: string; note: string; /** The broker's number. */ ticket?: string; tag?: string;
  fill?: number; exit?: number; /** In the account's money, costs included. */ pnl?: number; openedAt?: number; endedAt?: number; /** Why it has to go, until it is gone. */ drop?: string; /** When the broker was last asked to take it off or close it. */ asked?: number; /** First seen missing at the broker. */ gone?: number; warned?: boolean;
}
export interface Where { user: string; account: string; label: string; demo: boolean; currency: string }
export interface Setup { id: string; plan: string; mode: Mode; where?: Where; symbol: string; /** The market's name at the broker. */ name?: string; ref: Ref; oco: boolean; at: number; expires: number; holdMs: number; why: string; legs: Leg[]; /** Part of the usual risk each order takes. Below 1 there are many of them, so only fills with real money are told. */ part?: number }
export interface LegView extends Leg { /** Profit or loss right now. */ now: number | null }
export type SetupView = Omit<Setup, 'legs' | 'where'> & { legs: LegView[]; account?: string; demo?: boolean };
export interface RealScore { trades: number; wins: number; net: number; today: number; currency: string }

const ENDED: LegState[] = ['closed', 'cancelled', 'expired', 'refused'], WAITS: LegState[] = ['sending', 'waiting', 'removing', 'unsure'], KEEP = 600, LATE = 'It expired.', r2 = (n: number) => Math.round(n * 100) / 100;
export const over = (l: Leg) => ENDED.includes(l.state);
/** Moves a leg on, or leaves it alone when that step is not possible. A finished leg never comes back. */
export function step(l: Leg, to: LegState, more: Partial<Leg> = {}): boolean { if (l.state === to || !NEXT[l.state].includes(to)) return false; l.state = to; delete l.gone; Object.assign(l, more); return true; }

export interface DeskOptions {
  book: PaperBook; broker: BrokerApi; setups: Setup[]; save(): void; now?: () => number; /** The owner allowed real accounts on this server. */ real: () => boolean;
  /** A line in the bot's log. */ note(symbol: string, text: string, own: boolean): void; /** A message: about real money it goes to `user` alone. */ tell(title: string, body: string, tag: string, user?: string): void;
  /** The risk manager in front of real orders. Null: the owner has not switched it on. It can only make an order smaller or hold it back. */ hold?(d: BotDesk, mine: Mine[], x: { symbol: string; sides: Array<'long' | 'short'>; percent: number }): Size | null;
}
export function createPendingDesk(o: DeskOptions) {
  const now = o.now ?? Date.now, all = o.setups, px = (s: Setup, n: number) => n.toFixed(specOf(s.symbol).decimals), live = (s: Setup) => s.legs.some((l) => !over(l)), word = (l: Leg) => (l.side === 'buy' ? 'Buy stop' : 'Sell stop');
  const money = (n: number, cur = 'USD') => `${n < 0 ? '−' : '+'}${cur === 'USD' ? '$' : ''}${Math.abs(n).toFixed(2)}${cur === 'USD' ? '' : ` ${cur}`}`, place = (s: Setup) => (s.mode === 'paper' ? 'Paper money' : s.where!.demo ? 'MetaTrader demo' : 'Real money');
  const say = (s: Setup, text: string) => o.note(s.symbol, text, s.mode === 'real'), push = (s: Setup, title: string, body: string, tag: string) => { if ((s.part ?? 1) === 1 || s.mode === 'real') o.tell(title, body, tag, s.where?.user); };
  const said = (s: Setup, l: Leg) => {
    const name = specOf(s.symbol).name, id = `stops-${s.id}-${l.side}-${l.state}`;
    if (l.state === 'open') { const t = `${word(l)} filled at ${px(s, l.fill ?? l.entry)}, stop ${px(s, l.stop)}, target ${px(s, l.target)}`; say(s, `${t}.`); push(s, `${name}: ${l.side === 'buy' ? 'bought' : 'sold'} at ${px(s, l.fill ?? l.entry)}`, `${place(s)}. Stop ${px(s, l.stop)}, target ${px(s, l.target)}.`, id); }
    else if (l.state === 'closed') { if (s.mode === 'real') { const t = l.pnl === undefined ? 'closed at the broker, result not known' : `closed, ${money(l.pnl, s.where!.currency)}`; say(s, `${l.side === 'buy' ? 'Buy' : 'Sell'} ${t}.`); push(s, `${name}: ${t}`, `${place(s)}, ${s.where!.label}.`, id); } }
    else if (l.state === 'cancelled' || l.state === 'expired') say(s, `${word(l)} ${px(s, l.entry)} ${l.state === 'expired' ? 'expired' : 'cancelled'}. ${l.note}`.trim());
    else if (l.state === 'refused') { say(s, `${word(l)} refused. ${l.note}`); if (s.mode === 'real') push(s, `${name}: order refused`, l.note, id); }
    else if (l.state === 'unsure') { say(s, `${word(l)}: no answer from the broker yet. Looking for it; it is not sent again.`); push(s, `${name}: an order needs a look`, 'The broker did not answer. Check MetaTrader.', id); }
  };
  const go = (s: Setup, l: Leg, to: LegState, more: Partial<Leg> = {}) => { if (!step(l, to, more)) return false; said(s, l); return true; };
  const trim = () => { if (all.length > KEEP) { const old = all.filter((s) => !live(s)); for (const s of old.slice(0, all.length - KEEP)) all.splice(all.indexOf(s), 1); } };

  // ── Paper money: the book fills, this only reads.
  const readPaper = (s: Setup) => {
    let moved = false; for (const l of s.legs) {
      if (over(l)) continue; const x = o.book.account('bot').orders.find((y) => y.id === l.ref); if (!x) { moved = go(s, l, 'cancelled', { note: 'The paper account was started again.', endedAt: now() }) || moved; continue; }
      if (x.stop?.filledAt && l.state !== 'open') moved = go(s, l, 'open', { fill: x.signal.entryPrice, openedAt: x.stop.filledAt, risk: x.riskAmount }) || moved;
      if (x.status === 'closed' && x.outcome !== 'expired') moved = go(s, l, 'closed', { pnl: x.pnl ?? 0, exit: x.stop?.exit, endedAt: x.closedAt, note: x.outcome === 'tp' ? 'Target' : x.outcome === 'sl' ? 'Stop' : x.outcome === 'timeout' ? 'Time is up' : 'Closed' }) || moved;
      else if (x.status === 'closed') moved = go(s, l, 'expired', { note: 'The price never came.', endedAt: x.closedAt }) || moved; else if (x.status === 'cancelled') moved = go(s, l, 'cancelled', { note: x.note ? `${x.note}.` : '', endedAt: x.closedAt }) || moved;
    } return moved;
  };

  // ── Real money: every state comes from what the add-on saw at the broker.
  const askOff = (s: Setup, l: Leg) => { const t = now(); if (!l.ticket || (l.asked && t - l.asked < 12_000)) return; const r = o.broker.pend(s.where!.user, s.where!.account, { do: 'remove', name: s.name!, ticket: l.ticket, tag: l.tag! }, true); l.asked = t; if (typeof r !== 'string') { if (l.state === 'waiting') step(l, 'removing'); } };
  const readReal = (s: Setup, d: BotDesk) => {
    let moved = false; const t = now(), w = s.where!;
    for (const l of s.legs) {
      if (over(l)) continue; const sent = l.state === 'sending' || l.state === 'unsure' ? o.broker.found(w.user, l.ref) : null, mine = (x: { id: string; tag?: string }) => (l.ticket ? x.id === l.ticket : false) || x.tag === l.tag;
      if (l.state === 'sending' && !sent) moved = go(s, l, 'unsure', { gone: t }) || moved;
      if (sent) { if (sent.got && !l.ticket) l.ticket = sent.got; if (sent.state === 'refused' || sent.state === 'late') { moved = go(s, l, 'refused', { note: sent.note, endedAt: t }) || moved; continue; } if (sent.state === 'unknown') moved = go(s, l, 'unsure', { gone: t }) || moved; else if (sent.state === 'done') moved = go(s, l, 'waiting') || moved; }
      const open = d.open.find(mine), wait = d.wait.find(mine), done = d.done.find(mine);
      if (open) { l.ticket = open.id; moved = go(s, l, 'open', { fill: open.entry, lots: open.lots, openedAt: open.time || t }) || moved; if (!open.sl && !l.warned) { l.warned = true; moved = true; say(s, 'The open trade has no stop at the broker. Set one in MetaTrader now.'); push(s, `${specOf(s.symbol).name}: no stop`, 'The open trade has no stop at the broker. Set one in MetaTrader now.', `stops-${s.id}-${l.side}-nostop`); } }
      else if (done) { l.ticket ??= done.id; if (l.state !== 'open') { step(l, 'open', { openedAt: l.openedAt ?? done.time }); } moved = go(s, l, 'closed', { pnl: done.net, endedAt: done.time, note: t - (l.openedAt ?? t) >= s.holdMs ? 'Time is up' : 'Closed at the broker' }) || moved; }
      else if (wait) { l.ticket = wait.id; delete l.gone; if (l.state === 'sending' || l.state === 'unsure') moved = go(s, l, 'waiting') || moved; if (l.state === 'removing' && l.asked && t - l.asked > 30_000) step(l, 'waiting'); }
      else if (l.state !== 'sending') {
        // It is nowhere. A snapshot can be older than the last step, so it has to be missing for a while before that counts.
        l.gone ??= t; const long = d.at - l.gone; if ((l.state === 'waiting' || l.state === 'removing') && long >= 6_000) moved = go(s, l, (!l.drop || l.drop === LATE) && t >= s.expires - 60_000 ? 'expired' : 'cancelled', { note: (l.drop === LATE ? undefined : l.drop) ?? (t >= s.expires - 60_000 ? 'The price never came.' : 'Taken off at the broker.'), endedAt: t }) || moved;
        else if (l.state === 'unsure' && long >= 45_000) moved = go(s, l, 'cancelled', { note: 'The broker has no such order.', endedAt: t }) || moved; else if (l.state === 'open' && long >= 600_000) moved = go(s, l, 'closed', { note: 'The result did not arrive', endedAt: t }) || moved;
      }
    }
    const hit = s.legs.find((l) => l.openedAt); // filled now or before
    for (const l of s.legs) {
      if (s.oco && hit && hit !== l && WAITS.includes(l.state)) l.drop ??= 'The other order filled.'; if (t >= s.expires && WAITS.includes(l.state)) l.drop ??= LATE; if (l.drop && (l.state === 'waiting' || l.state === 'removing')) askOff(s, l);
      if (l.state === 'open' && l.ticket && t - (l.openedAt ?? t) >= s.holdMs && (!l.asked || t - l.asked > 30_000)) { l.asked = t; const r = o.broker.pend(w.user, w.account, { do: 'close', ticket: l.ticket, tag: l.tag! }, true); say(s, typeof r === 'string' ? `Time is up, but it could not be closed: ${r}` : 'Time is up. Closing it at the broker.'); }
    } return moved;
  };

  const desk = {
    /** Places a plan. Answers with the setup, or with why nothing was placed. */
    open(p: BreakoutPlan, how: { mode: Mode; percent: number; lots?: number; maxPending: number; /** How many trades may be open on one market while the next orders wait. */ stack?: number; /** Widest spread to get in at. */ maxSpread: number; price: number; where?: Where; slip?: number; ctx?: TradeContext }): Setup | string {
      if (all.some((s) => s.plan === p.id && s.mode === how.mode)) return 'This range was already used.'; if (desk.full(p.symbol, how.mode, how.stack)) return 'Orders are already placed on this market.'; const n = desk.waiting(how.mode); if (n + p.legs.length > how.maxPending) return `Your limit is ${how.maxPending} waiting orders, and ${n ? `${n} wait already` : `this needs ${p.legs.length}`}.`;
      const id = randomBytes(4).toString('hex'), s: Setup = { id, plan: p.id, mode: how.mode, symbol: p.symbol, ref: p.ref, oco: p.oco, at: now(), expires: p.expires, holdMs: p.holdMs, why: p.why.slice(0, 600), legs: [], ...(p.part ? { part: p.part } : {}) }, wrong: string[] = [];
      if (how.mode === 'paper') {
        for (const l of p.legs) {
          const x = o.book.waitStop('bot', { side: l.side, entry: l.entry, stop: l.stop, target: l.target, ...(how.lots !== undefined ? { lots: how.lots } : {}), mult: p.mult, symbol: p.symbol, timeframe: p.ref.tf, why: s.why, tag: 'stops', setup: id, oco: p.oco, expires: p.expires, holdMs: p.holdMs, spread: p.spread, slip: how.slip ?? specOf(p.symbol).slippage, ...(p.part ? { part: p.part } : {}) }, now(), how.ctx);
          if (typeof x === 'string') wrong.push(x === 'full' ? 'Too many open paper trades.' : x === 'too_big' ? 'The size does not fit the account.' : 'Already placed.'); else s.legs.push({ side: l.side, entry: l.entry, stop: l.stop, target: l.target, lots: x.lots, risk: x.riskAmount, state: 'waiting', ref: x.id, note: '' });
        }
      } else {
        const w = how.where; if (!w) return 'No account is chosen.'; const d = o.broker.bot(w.user, w.account); if (!d) return 'The account is not connected.'; if (!d.can) return d.why; if (!d.demo && !o.real()) return 'Real accounts are not open on this server.';
        const q = o.broker.price(w.user, w.account, p.symbol); if (!q) return 'No price from your broker yet.'; const gap = (q.bid + q.ask) / 2 - how.price; if (Math.abs(gap) > how.price * 0.01) return 'The price at your broker is too far from ours.'; s.where = w; s.name = q.name;
        const held = o.hold?.(d, desk.mine(w.account), { symbol: p.symbol, sides: p.legs.map((l) => (l.side === 'buy' ? 'long' : 'short')), percent: how.percent * p.mult * (p.oco ? 1 : p.legs.length) }) ?? null; if (held && !held.percent) return `Risk manager: ${held.why}`;
        // Under the risk manager the size always comes from the risk, also when a fixed size is set.
        const size = held ? { percent: held.percent / (p.oco ? 1 : p.legs.length) } : { ...(how.lots !== undefined ? { lots: how.lots } : {}), percent: how.percent * p.mult };
        for (const l of p.legs) {
          const tag = tagOf(id, l.side === 'buy', p.oco, p.expires), r = o.broker.pend(w.user, w.account, { do: 'place', name: q.name, long: l.side === 'buy', price: l.entry + gap, sl: l.stop + gap, tp: l.target + gap, ...size, tag, until: p.expires, spread: how.maxSpread }, o.real());
          if (typeof r === 'string') wrong.push(`${word(l as Leg)}: ${r}`); else s.legs.push({ side: l.side, entry: r.price, stop: r.sl, target: r.tp, lots: r.lots, risk: r.risk, state: 'sending', ref: r.id, note: '', tag });
        }
      }
      if (!s.legs.length) return wrong.join(' '); all.push(s); trim(); o.save(); const name = specOf(p.symbol).name, text = s.legs.map((l) => `${word(l)} ${px(s, l.entry)}`).join(', ');
      say(s, `${text}. ${wrong.length ? `${wrong.join(' ')} ` : ''}${p.why}`); if (!p.part) push(s, `${name}: ${text}`, `${place(s)}. ${p.why}`.slice(0, 220), `stops-${id}`); return s;
    },
    /** What the bot has at risk in this account: open trades, and orders that wait or are on their way. Of two orders where one takes the other off, only the bigger counts. */
    mine: (account: string): Mine[] => all.filter((s) => s.mode === 'real' && s.where!.account === account).flatMap((s) => { const l = s.legs.filter((x) => !over(x)), as = (x: Leg, risk = x.risk): Mine => ({ symbol: s.symbol, side: x.side === 'buy' ? 'long' : 'short', risk, ...(x.ticket ? { ticket: x.ticket } : {}), ...(x.tag ? { tag: x.tag } : {}) }); return s.oco && l.length === 2 ? l.map((x) => as(x, Math.max(...l.map((y) => y.risk)) / 2)) : l.map((x) => as(x)); }),
    /** How the bot's real orders ended, for each 1 at risk. */ results: (): Array<{ at: number; end: number; symbol: string; side: 'long' | 'short'; r: number }> => all.filter((s) => s.mode === 'real').flatMap((s) => s.legs.flatMap((l) => (l.state === 'closed' && l.pnl !== undefined && l.risk > 0 ? [{ at: l.openedAt ?? s.at, end: l.endedAt ?? s.at, symbol: s.symbol, side: l.side === 'buy' ? 'long' as const : 'short' as const, r: l.pnl / l.risk }] : []))),
    /** Is there anything alive on this market in this account? */
    busy: (symbol: string, mode: Mode) => all.some((s) => s.symbol === symbol && s.mode === mode && live(s)), used: (plan: string, mode: Mode) => all.some((s) => s.plan === plan && s.mode === mode),
    /** No room for new orders here: something waits already, or enough trades are open. */
    full: (symbol: string, mode: Mode, stack = 1) => { const l = all.filter((s) => s.symbol === symbol && s.mode === mode && live(s)); return l.length >= stack || l.some((s) => s.legs.some((x) => WAITS.includes(x.state))); },
    /** The side that is open on this market, if any. */ side: (symbol: string, mode: Mode): Side | null => all.filter((s) => s.symbol === symbol && s.mode === mode).flatMap((s) => s.legs).find((l) => l.state === 'open')?.side ?? null,
    waiting: (mode: Mode, symbol?: string) => all.filter((s) => s.mode === mode && (!symbol || s.symbol === symbol)).reduce((n, s) => n + s.legs.filter((l) => WAITS.includes(l.state)).length, 0), opened: (mode: Mode) => all.filter((s) => s.mode === mode).reduce((n, s) => n + s.legs.filter((l) => l.state === 'open').length, 0),
    /** Takes waiting orders off. Trades that are open stay, with their stop and target. Returns how many were waiting. */
    cancel(mode: Mode, why: string, symbol?: string): number {
      let n = 0; for (const s of all) { if (s.mode !== mode || (symbol && s.symbol !== symbol)) continue; for (const l of s.legs) { if (!WAITS.includes(l.state)) continue; n++; if (mode === 'paper') o.book.takeOff('bot', l.ref, why.replace(/\.$/, '')); else { l.drop ??= why; if (l.state === 'waiting') askOff(s, l); } } if (mode === 'paper') readPaper(s); } if (n) o.save(); return n;
    },
    /** One price: paper orders fill or end here. */
    tick(symbol: string, mid: number, at: number, spread?: number) { if (!o.book.tick(symbol, mid, at, spread).length) return; desk.sync(); },
    /** Reads both accounts and moves every order on. Called every few seconds. */
    sync() { let moved = false; for (const s of all) { if (!live(s)) continue; if (s.mode === 'paper') moved = readPaper(s) || moved; else { const d = o.broker.bot(s.where!.user, s.where!.account); if (d?.live) { const was = JSON.stringify(s.legs); readReal(s, d); if (JSON.stringify(s.legs) !== was) moved = true; } } } if (moved) o.save(); },
    /** The setups of one account as the app shows them: the live ones, then the latest finished ones. */
    view(mode: Mode, price: (symbol: string) => number | null): SetupView[] {
      const rows = all.filter((s) => s.mode === mode), pick = [...rows.filter(live).reverse(), ...rows.filter((s) => !live(s)).slice(-8).reverse()];
      return pick.map(({ where, legs, ...s }) => { const d = where ? o.broker.bot(where.user, where.account) : null, p = price(s.symbol); return { ...s, ...(where ? { account: where.label, demo: where.demo } : {}), legs: legs.map((l) => ({ ...l, now: l.state !== 'open' ? null : where ? d?.open.find((x) => x.id === l.ticket)?.profit ?? null : ((x) => (x && p !== null ? r2(((p - (l.side === 'buy' ? 1 : -1) * (x.stop!.spread / 2) - x.signal.entryPrice) * (l.side === 'buy' ? 1 : -1) * x.riskAmount) / (Math.abs(x.signal.entryPrice - x.signal.stopLoss) || 1)) : null))(o.book.account('bot').orders.find((y) => y.id === l.ref)) })) }; });
    },
    /** What the bot made at the broker, from the broker's own results. Kept apart from the paper account. */
    score(account?: string): RealScore { const day = Math.floor(now() / 86_400_000) * 86_400_000, done = all.filter((s) => s.mode === 'real' && (!account || s.where!.account === account)).flatMap((s) => s.legs.filter((l) => l.state === 'closed' && l.pnl !== undefined).map((l) => ({ l, cur: s.where!.currency }))), sum = (x: typeof done) => r2(x.reduce((a, y) => a + y.l.pnl!, 0)); return { trades: done.length, wins: done.filter((x) => x.l.pnl! > 0).length, net: sum(done), today: sum(done.filter((x) => (x.l.endedAt ?? 0) >= day)), currency: done.at(-1)?.cur ?? 'USD' }; },
    /** Today's real result in parts of the risk taken, for the daily stop. */
    todayR(): number { const day = Math.floor(now() / 86_400_000) * 86_400_000; return r2(all.filter((s) => s.mode === 'real').flatMap((s) => s.legs.map((l) => ({ l, part: s.part ?? 1 }))).filter(({ l }) => l.state === 'closed' && l.pnl !== undefined && (l.endedAt ?? 0) >= day && l.risk > 0).reduce((a, { l, part }) => a + (l.pnl! / l.risk) * part, 0)); },
    forget(mode: Mode) { for (let i = all.length - 1; i >= 0; i--) if (all[i]!.mode === mode) all.splice(i, 1); o.save(); }, all: () => all,
  };
  return desk;
}
export type PendingDesk = ReturnType<typeof createPendingDesk>;
