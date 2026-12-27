import { useSyncExternalStore } from 'react';
import type { BrokerTrade } from './useBroker.js';

export interface Quote { name: string; bid: number; ask: number; digits: number; tick: number; worth: number; step: number; least: number; most: number; gap: number; at: number }
export interface Order { id: string; account: string; do: 'open' | 'close' | 'change'; real: boolean; name: string; long: boolean; lots: number; ticket: string; at: number; state: 'waiting' | 'sent' | 'done' | 'refused' | 'unknown' | 'late'; note: string; filled: number | null }
/** What a ticket starts from: a market, maybe with a live signal's levels in our own prices, or a trade that is already open. */
export interface Ticket { symbol: string; plan?: { long: boolean; stop: number; target: number; ref: number | null }; trade?: { account: string; now: BrokerTrade; do: 'close' | 'change' } }

let open: Ticket | null = null; const subs = new Set<() => void>();
export const openTicket = (t: Ticket | null) => { open = t; subs.forEach((f) => f()); };
export const useTicket = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => open);

/** The size whose loss at the stop is this share of the account, rounded down to the broker's step. `small` means even the least size risks more. */
export function sizeFor(q: Quote, equity: number, percent: number, entry: number, stop: number): { lots: number; loss: number; small: boolean } {
  const perLot = (Math.abs(entry - stop) / q.tick) * q.worth; if (!(perLot > 0) || !(equity > 0)) return { lots: 0, loss: 0, small: false };
  const steps = Math.floor((equity * percent) / 100 / perLot / q.step + 1e-7), lots = Math.min(q.most, Math.round(steps * q.step * 1e8) / 1e8);
  return lots < q.least ? { lots: 0, loss: q.least * perLot, small: true } : { lots, loss: lots * perLot, small: false };
}
/** Our prices and the broker's differ a little, so a signal's levels move by that gap. Further apart than 1%, it is not the same market. */
export function shiftPlan(p: NonNullable<Ticket['plan']>, q: Quote): { stop: number; target: number } | null {
  if (!p.ref) return null; const gap = (q.bid + q.ask) / 2 - p.ref; if (Math.abs(gap) > p.ref * 0.01) return null;
  const r = (n: number) => Number((n + gap).toFixed(q.digits)); return { stop: r(p.stop), target: r(p.target) };
}
/** What is wrong with the levels, or null. */
export function levelProblem(q: Quote, long: boolean, stop: number | null, target: number | null): string | null {
  if (!stop) return 'Set a stop to see the size.'; if (long ? stop >= q.bid - q.gap : stop <= q.ask + q.gap) return `The stop goes ${long ? 'below' : 'above'} the price.`;
  if (target && (long ? target <= q.ask + q.gap : target >= q.bid - q.gap)) return `The target goes ${long ? 'above' : 'below'} the price.`; return null;
}
