import type { Candle } from './types.js';

/**
 * Following a break of many days: buy when price passes the highest price of the last 20 days, sell when it passes the lowest, first stop two average
 * days away, and from then on the stop follows the last 10 days. A classic rule with its usual numbers: nothing in it was fitted to our prices.
 * The test on old prices (channelLab.ts) and the live plans use this file, so they cannot drift apart.
 */
export const CHANNEL = { enter: 20, leave: 10, stop: 2, /** Closed at this many times the risk, or after this many days. */ pays: 8, days: 90 } as const;
export interface ChannelLevels { /** A buy starts above this. */ high: number; /** A sell starts below this. */ low: number; /** The average day. */ day: number; /** Where the stop of an open buy goes. */ under: number; /** Where the stop of an open sell goes. */ over: number }
/** From closed days only, oldest first. Null while there are too few. */
export function channelOf(days: Candle[]): ChannelLevels | null {
  const n = days.slice(-CHANNEL.enter), x = days.slice(-CHANNEL.leave); if (n.length < CHANNEL.enter) return null;
  const top = (c: Candle[]) => Math.max(...c.map((d) => d.high)), low = (c: Candle[]) => Math.min(...c.map((d) => d.low)), day = n.reduce((s, d) => s + d.high - d.low, 0) / n.length; if (!(day > 0)) return null;
  return { high: top(n), low: low(n), day, under: low(x), over: top(x) };
}
export interface ChannelPlan { direction: 'long' | 'short'; entry: number; stop: number; target: number }
/** A price cannot fall below nothing, so a far target of a sell stays just above it. */
export const channelPlan = (l: ChannelLevels, direction: 'long' | 'short'): ChannelPlan => { const s = direction === 'long' ? 1 : -1, entry = s > 0 ? l.high : l.low, risk = CHANNEL.stop * l.day; return { direction, entry, stop: entry - s * risk, target: Math.max(entry * 0.01, entry + s * CHANNEL.pays * risk) }; };
/** The stop of an open trade after another day. It only ever moves towards the profit. */
export const channelStop = (l: ChannelLevels, direction: 'long' | 'short', stop: number) => (direction === 'long' ? Math.max(stop, l.under) : Math.min(stop, l.over));
