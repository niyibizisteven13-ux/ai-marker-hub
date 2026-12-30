import type { TechRead } from './technical.js';
import { trendOf } from './structure.js';
import type { Candle, Trend } from './types.js';

/** One reason for a trade: is it there now? `on` null: this chart cannot say. */
export interface Check { id: 'week' | 'day' | 'h4' | 'structure' | 'zone' | 'candle' | 'momentum' | 'fib' | 'session'; name: string; on: boolean | null; why: string }
export interface Checklist { side: 'buy' | 'sell'; checks: Check[]; have: number; of: number }

/** The weekly trend, from daily candles. Null when there are too few weeks to say. */
export function weekTrend(d1: Candle[]): Trend | null {
  const WEEK = 604_800_000, MONDAY = 345_600_000, out: Candle[] = []; for (const c of d1) { const t = Math.floor((c.time - MONDAY) / WEEK) * WEEK + MONDAY, l = out.at(-1); if (l && l.time === t) { l.high = Math.max(l.high, c.high); l.low = Math.min(l.low, c.low); l.close = c.close; } else out.push({ ...c, time: t }); }
  return out.length >= 26 ? trendOf(out) : null;
}

/** London and New York, from London's opening to the end of New York's morning, on a working day. Summer time moves this by an hour, so the edges are rough. */
export const busyHours = (now: number) => { const d = new Date(now), h = d.getUTCHours(), w = d.getUTCDay(); return w > 0 && w < 6 && h >= 7 && h < 17; };

/** The side the big charts allow: the day decides, then the 4 hours. Null when both are sideways, and then there is nothing to count. */
export const sideFrom = (t: TechRead): 'buy' | 'sell' | null => { for (const k of ['D1', 'H4']) { const d = t.tfs.find((r) => r.tf === k)?.trend; if (d === 'up') return 'buy'; if (d === 'down') return 'sell'; } return null; };

/**
 * The steps from the big chart to the entry, counted by code so that no model has to count. It says what is there, not that a trade will win.
 * `day` is the daily trend when the read has none of its own.
 */
export function checklist(t: TechRead, side: 'buy' | 'sell', now: number, day?: 'up' | 'down' | 'range'): Checklist {
  const up = side === 'buy', want = up ? 'up' : 'down', bull = up ? 'bullish' : 'bearish', tf = (k: string) => t.tfs.find((r) => r.tf === k), d = tf('D1')?.trend ?? day, h4 = tf('H4'), h1 = tf('H1'), m15 = tf('M15'), atr = h1?.atr ?? 0, say = (x?: string) => (x === 'range' ? 'sideways' : x ?? 'not known');
  const near = t.levels.filter((l) => l.kind === (up ? 'support' : 'resistance')).find((l) => Math.abs(t.price - l.price) <= 0.5 * atr), a = t.fib?.levels[1]?.price, b = t.fib?.levels[2]?.price, inFib = t.fib && a !== undefined && b !== undefined && t.fib.direction === want && t.price >= Math.min(a, b) - 0.25 * atr && t.price <= Math.max(a, b) + 0.25 * atr;
  const zone = !!near || !!inFib, turn = [...(h1?.patterns ?? []), ...(m15?.patterns ?? [])].find((p) => p.startsWith(bull) && !/inside/.test(p)), brk = h1?.lastBreak, rsi = h1?.rsi, push = !!h1 && rsi !== undefined && (up ? h1.macdRising && rsi > 40 && rsi < 70 : !h1.macdRising && rsi < 60 && rsi > 30);
  const checks: Check[] = [
    { id: 'week', name: 'Weekly trend', on: t.week ? t.week === want : null, why: say(t.week ?? undefined) },
    { id: 'day', name: 'Daily trend', on: d ? d === want : null, why: say(d) }, { id: 'h4', name: 'H4 trend', on: h4 ? h4.trend === want : null, why: say(h4?.trend) },
    { id: 'structure', name: 'H1 structure', on: brk ? brk.direction === want : null, why: brk ? `${brk.kind} ${brk.direction} at ${brk.level}` : 'no break yet' },
    { id: 'zone', name: up ? 'At support' : 'At resistance', on: zone, why: near ? `${near.price} is close` : inFib ? 'inside the pullback zone' : 'price is between levels' },
    { id: 'candle', name: 'Candle at the zone', on: zone && !!turn, why: turn ? (zone ? turn : `${turn}, but not at a zone`) : 'none yet' },
    { id: 'momentum', name: 'Momentum', on: h1 ? push : null, why: h1 ? `RSI ${rsi}, MACD ${h1.macdRising ? 'rising' : 'falling'}` : 'not known' },
    { id: 'fib', name: 'Fibonacci 50 to 61.8%', on: t.fib ? !!inFib : null, why: !t.fib ? 'no clear swing' : t.fib.direction !== want ? 'the last swing goes the other way' : inFib ? 'price is there' : 'price is not there' },
    { id: 'session', name: 'Busy hours', on: busyHours(now), why: busyHours(now) ? 'London or New York' : 'quiet hours' },
  ];
  return { side, checks, have: checks.filter((c) => c.on).length, of: checks.filter((c) => c.on !== null).length };
}
/** The list in one short line of facts. */
export const checklistLine = (c: Checklist) => { const names = (on: boolean) => c.checks.filter((x) => x.on === on).map((x) => x.name.toLowerCase().replace(/^h(?=[14])/, 'H').replace('fib', 'Fib')).join(', ') || 'nothing'; return `Reasons for a ${c.side}: ${c.have} of ${c.of}. There: ${names(true)}. Missing: ${names(false)}.`; };
