import { randomBytes } from 'node:crypto';

/**
 * Orders a person confirmed on the site, on their way to their own MetaTrader. Three rules hold everywhere here:
 * an order is handed over once and never repeated, it goes only to the account it was made for, and when the outcome is not known the app says so.
 */
export type OrderDo = 'open' | 'close' | 'change';
/** waiting: not taken yet. sent: MetaTrader has it. unknown: MetaTrader had it and never answered. late: nobody took it, so nothing happened. */
export type OrderState = 'waiting' | 'sent' | 'done' | 'refused' | 'unknown' | 'late';
export interface Order { id: string; account: string; mark: string; do: OrderDo; real: boolean; name: string; long: boolean; lots: number; price: number; slip: number; sl: number; tp: number; ticket: string; risk: number; at: number; sentAt: number | null; state: OrderState; note: string; filled: number | null; /** Where the receipt goes. */ to?: string }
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
export const busyOrder = (list: Order[], account: string) => list.some((x) => x.account === account && (x.state === 'waiting' || x.state === 'sent'));
const plain = (n: number) => n.toFixed(10).replace(/\.?0+$/, '') || '0';
/** The line the add-on reads. It holds the account's mark, so a terminal that is on another account drops it. */
export const orderLine = (x: Order) => `O|${x.id}|${x.mark}|${x.do}|${x.name}|${x.long ? 'B' : 'S'}|${plain(x.lots)}|${plain(x.price)}|${plain(x.slip)}|${plain(x.sl)}|${plain(x.tp)}|${x.ticket || '0'}\n`;
