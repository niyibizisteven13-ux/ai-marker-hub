import { randomBytes } from 'node:crypto';

/**
 * Orders a person confirmed on the site, and the waiting orders of the AI bot when its owner chose real money, on their way to their own MetaTrader. Three rules hold everywhere here:
 * an order is handed over once and never repeated, it goes only to the account it was made for, and when the outcome is not known the app says so.
 */
export type OrderDo = 'open' | 'close' | 'change' | 'place' | 'remove';
/** What only a bot's order has. The tag travels as the order's comment, so it can be recognised at the broker even when an answer got lost. */
export interface BotPart { tag: string; until: number; spread: number }
/** waiting: not taken yet. sent: MetaTrader has it. unknown: MetaTrader had it and never answered. late: nobody took it, so nothing happened. */
export type OrderState = 'waiting' | 'sent' | 'done' | 'refused' | 'unknown' | 'late';
export interface Order { id: string; account: string; mark: string; do: OrderDo; real: boolean; name: string; long: boolean; lots: number; price: number; slip: number; sl: number; tp: number; ticket: string; risk: number; at: number; sentAt: number | null; state: OrderState; note: string; filled: number | null; /** Where the receipt goes. */ to?: string; bot?: BotPart; /** The broker's number for a waiting order that was placed. */ got?: string }
/** A market as the person's own broker has it, for one ticket. `worth` is what one tick on one lot costs, in the account's money. */
export interface Quote { name: string; bid: number; ask: number; digits: number; tick: number; worth: number; step: number; least: number; most: number; gap: number; at: number }
export interface Limits { risk: number; day: number; open: number }
export interface OrderAsk { do: OrderDo; name?: string; long?: boolean; lots?: number; sl?: number | null; tp?: number | null; price?: number; ticket?: string }
interface Held { id: string; name: string; side: 'long' | 'short'; lots: number; price: number; sl: number | null; tp: number | null }

export const TAKE_MS = 9_000, ANSWER_MS = 25_000, QUOTE_MS = 6_000, KEEP = 60;
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e9 ? v : null);

/** Money lost when price goes from one level to the other. */
export const lossAt = (q: Quote, lots: number, from: number, to: number) => (Math.abs(from - to) / q.tick) * q.worth * lots;

/** Builds an order from what was asked, or says in plain words why not. The add-on checks the same limits again on the person's own computer. */
export function makeOrder(a: OrderAsk, o: { account: string; mark: string; real: boolean; equity: number; limits: Limits; open: Held[]; quote: Quote | null; now: number }): Order | string {
  const base = { id: randomBytes(8).toString('hex'), account: o.account, mark: o.mark, real: o.real, at: o.now, sentAt: null, state: 'waiting' as const, note: '', filled: null };
  if (a.do === 'close' || a.do === 'change') {
    const p = o.open.find((x) => x.id === a.ticket); if (!p) return 'That trade is no longer open.'; const long = p.side === 'long';
    if (a.do === 'close') return { ...base, do: 'close', name: p.name, long, lots: p.lots, price: p.price, slip: p.price * 0.002, sl: 0, tp: 0, ticket: p.id, risk: 0 };
    const sl = num(a.sl), tp = a.tp ? num(a.tp) : null; if (!sl) return 'Keep a stop on every trade.'; if (a.tp && !tp) return 'That target is not a price.';
    if (long ? sl >= p.price : sl <= p.price) return `The stop must be ${long ? 'below' : 'above'} the price now.`; if (tp && (long ? tp <= p.price : tp >= p.price)) return `The target must be ${long ? 'above' : 'below'} the price now.`;
    return { ...base, do: 'change', name: p.name, long, lots: p.lots, price: p.price, slip: 0, sl, tp: tp ?? 0, ticket: p.id, risk: 0 };
  }
  const q = o.quote; if (!q || q.name !== a.name || o.now - q.at > QUOTE_MS) return 'No fresh price from your broker. Try again.';
  if (typeof a.long !== 'boolean') return 'Pick buy or sell.'; const long = a.long, price = long ? q.ask : q.bid, sl = num(a.sl), tp = a.tp ? num(a.tp) : null, lots = num(a.lots), seen = num(a.price);
  if (!sl) return 'Set a stop first.'; if (a.tp && !tp) return 'That target is not a price.'; if (!lots) return 'Set a size first.';
  if (long ? sl >= q.bid - q.gap : sl <= q.ask + q.gap) return `The stop must be ${long ? 'below' : 'above'} the price${q.gap > 0 ? ', and not too close to it' : ''}.`;
  if (tp && (long ? tp <= q.ask + q.gap : tp >= q.bid - q.gap)) return `The target must be ${long ? 'above' : 'below'} the price${q.gap > 0 ? ', and not too close to it' : ''}.`;
  if (lots < q.least - 1e-9 || lots > q.most + 1e-9 || Math.abs(lots / q.step - Math.round(lots / q.step)) > 1e-6) return `Your broker takes sizes from ${q.least} to ${q.most}, in steps of ${q.step}.`;
  // A tenth of the way to the stop: further than that, it is no longer the trade that was confirmed.
  const slip = Math.abs(price - sl) * 0.1; if (!seen || Math.abs(seen - price) > slip) return 'The price moved. Check the numbers and confirm again.';
  const risk = lossAt(q, lots, price, sl); if (!(risk > 0) || !(o.equity > 0)) return 'The risk could not be worked out, so nothing was sent.';
  if (risk > (o.equity * o.limits.risk) / 100 * 1.02) return `This risks ${((risk / o.equity) * 100).toFixed(1)}% of the account. Your limit is ${o.limits.risk}%.`;
  if (o.limits.open > 0 && o.open.length >= o.limits.open) return `You already have ${o.open.length} trades open. Your limit is ${o.limits.open}.`;
  return { ...base, do: 'open', name: q.name, long, lots: Math.round(lots * 1e8) / 1e8, price, slip, sl, tp: tp ?? 0, ticket: '', risk: Math.round(risk * 100) / 100 };
}

/** Moves orders on with time. Returns true when something changed. */
export function ageOrders(list: Order[], now: number): boolean {
  let changed = false;
  for (const x of list) {
    if (x.state === 'waiting' && now - x.at > TAKE_MS) { x.state = 'late'; x.note = 'MetaTrader did not take it in time. Nothing was sent.'; changed = true; }
    if (x.state === 'sent' && now - (x.sentAt ?? x.at) > ANSWER_MS) { x.state = 'unknown'; x.note = 'No answer came back. Look in MetaTrader before you try again.'; changed = true; }
  }
  return changed;
}
export const busyOrder = (list: Order[], account: string) => list.some((x) => !x.bot && x.account === account && (x.state === 'waiting' || x.state === 'sent'));
const plain = (n: number) => n.toFixed(10).replace(/\.?0+$/, '') || '0';
/** The line the add-on reads. It holds the account's mark, so a terminal that is on another account drops it. */
export const orderLine = (x: Order) => `O|${x.id}|${x.mark}|${x.do}|${x.name}|${x.long ? 'B' : 'S'}|${plain(x.lots)}|${plain(x.price)}|${plain(x.slip)}|${plain(x.sl)}|${plain(x.tp)}|${x.ticket || '0'}\n`;

/** The size whose loss at the stop is this share of the account, rounded down to the broker's step. 0 when even the least size loses more. */
export function sizeOf(q: Quote, equity: number, percent: number, entry: number, stop: number): number { const one = lossAt(q, 1, entry, stop); if (!(one > 0) || !(equity > 0)) return 0; const lots = Math.min(q.most, Math.round(Math.floor((equity * percent) / 100 / one / q.step + 1e-7) * q.step * 1e8) / 1e8); return lots < q.least - 1e-9 ? 0 : lots; }
/** FXO: one fills, the other goes. FXI: on its own. Then the plan, the side, and the minute it ends, so the add-on can look after it alone. */
export const TAG = /^FX[OI]-[0-9a-f]{8}-[BS]-\d{6,9}$/;
export const tagOf = (setup: string, buy: boolean, oco: boolean, until: number) => `FX${oco ? 'O' : 'I'}-${setup}-${buy ? 'B' : 'S'}-${Math.ceil(until / 60_000)}`;
export type BotAsk = { do: 'place'; name: string; long: boolean; price: number; sl: number; tp: number; lots?: number; percent: number; tag: string; until: number; spread: number } | { do: 'remove'; name: string; ticket: string; tag: string } | { do: 'close'; ticket: string; tag: string };
/** A buy stop or sell stop of the bot, fitted to this broker: its ticks, its sizes, its distances. Or why not. The add-on checks it all again. */
export function makePending(a: BotAsk, o: { account: string; mark: string; real: boolean; equity: number; limits: Limits; open: Held[]; quote: Quote | null; now: number }): Order | string {
  const base = { id: randomBytes(8).toString('hex'), account: o.account, mark: o.mark, real: o.real, at: o.now, sentAt: null, state: 'waiting' as const, note: '', filled: null, slip: 0, risk: 0 }; if (!TAG.test(a.tag)) return 'Bad order.'; const bot = { tag: a.tag, until: 0, spread: 0 };
  if (a.do === 'remove') return /^\d{1,20}$/.test(a.ticket) ? { ...base, do: 'remove', name: a.name, long: true, lots: 0, price: 0, sl: 0, tp: 0, ticket: a.ticket, bot } : 'That order is not known.';
  if (a.do === 'close') { const p = o.open.find((x) => x.id === a.ticket); return p ? { ...base, do: 'close', name: p.name, long: p.side === 'long', lots: p.lots, price: p.price, sl: 0, tp: 0, ticket: p.id, bot } : 'That trade is no longer open.'; }
  const q = o.quote; if (!q || q.name !== a.name || o.now - q.at > QUOTE_MS) return 'No fresh price from your broker.'; if (q.ask - q.bid > a.spread) return `The spread at your broker is ${(q.ask - q.bid).toFixed(q.digits)}, more than your limit.`;
  // Outward to the broker's tick, so an order never waits inside the range.
  const s = a.long ? 1 : -1, fit = (n: number, up: boolean) => Number(((up ? Math.ceil(n / q.tick - 1e-6) : Math.floor(n / q.tick + 1e-6)) * q.tick).toFixed(q.digits)), price = fit(a.price, a.long), sl = fit(a.sl, !a.long), tp = fit(a.tp, !a.long);
  if (a.long ? price <= q.ask + q.gap : price >= q.bid - q.gap) return `The price is already too close to the ${a.long ? 'buy' : 'sell'} stop.`; if (s * (price - sl) <= q.gap || sl <= 0) return 'The stop is too close for your broker.'; if (s * (tp - price) <= q.gap || tp <= 0) return 'The target is too close for your broker.';
  const lots = a.lots ?? sizeOf(q, o.equity, a.percent, price, sl); if (!(lots > 0)) return `The smallest size at your broker risks more than ${a.percent}%.`; if (lots < q.least - 1e-9 || lots > q.most + 1e-9 || Math.abs(lots / q.step - Math.round(lots / q.step)) > 1e-6) return `Your broker takes sizes from ${q.least} to ${q.most}, in steps of ${q.step}.`;
  const risk = lossAt(q, lots, price, sl); if (!(risk > 0)) return 'The risk could not be worked out.'; if (risk > (o.equity * o.limits.risk) / 100 * 1.02) return `This risks ${((risk / o.equity) * 100).toFixed(1)}% of the account. The add-on allows ${o.limits.risk}%.`; if (o.limits.open > 0 && o.open.length >= o.limits.open) return `There are already ${o.open.length} trades open. The add-on allows ${o.limits.open}.`;
  if (!(a.until > o.now + 60_000)) return 'It would expire at once.'; return { ...base, do: 'place', name: q.name, long: a.long, lots: Math.round(lots * 1e8) / 1e8, price, sl, tp, ticket: '', risk: Math.round(risk * 100) / 100, bot: { tag: a.tag, until: a.until, spread: a.spread } };
}
/** P | id | mark | place, remove or close | market | B or S | lots | level | stop | target | ticket | tag | widest spread */
export const botLine = (x: Order) => `P|${x.id}|${x.mark}|${x.do}|${x.name}|${x.long ? 'B' : 'S'}|${plain(x.lots)}|${plain(x.price)}|${plain(x.sl)}|${plain(x.tp)}|${x.ticket || '0'}|${x.bot!.tag}|${plain(x.bot!.spread)}\n`;
