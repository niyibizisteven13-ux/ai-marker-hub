import { atr as atrOf, type Candle, type CandleSet } from '@bwenge/engine';
import type { CalEvent } from './news.js';

const WEEK = 7 * 86_400_000;
/** The market's week: gold's starts when it reopens (Sunday 23:00 UTC); a market that never closes (bitcoin) starts its week on Monday 00:00 UTC. */
export function weekStartOf(now: number, always = false): number {
  const d = new Date(now); let t = always ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7)) : Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - d.getUTCDay(), 23); if (t > now) t -= WEEK; return t;
}
export interface Level { label: string; price: number }
export interface Brief {
  /** Which market (absent on older stored briefs: gold). */ symbol?: string;
  weekStart: number; builtAt: number; price: number | null; weekOpen: number | null; gap: number | null;
  priorWeek: { open: number; high: number; low: number; close: number } | null; rangeSoFar: { high: number; low: number } | null; dailyAtr: number | null;
  trends: Record<string, string>; levels: Level[]; events: Array<{ time: number; title: string; forecast?: string; previous?: string }>; text: string;
}
const span = (c: Candle[]) => (c.length ? { open: c[0]!.open, high: Math.max(...c.map((x) => x.high)), low: Math.min(...c.map((x) => x.low)), close: c[c.length - 1]!.close } : null);

/** The week in numbers, from real candles only: last week's range, where this week opened (and the gap), key levels, daily ATR, trends and the week's big US events. No opinions. */
export function buildBrief(sets: CandleSet, trends: Record<string, string>, events: CalEvent[], now: number, market: { symbol: string; name: string; always: boolean; digits?: number; /** Currencies whose events count (the dollar when left out). */ events?: string[] } = { symbol: 'XAUUSD', name: 'Gold', always: false }): Brief {
  const r2 = (n: number) => Number(n.toFixed(market.digits ?? 2)), ws = weekStartOf(now, market.always), h1 = sets.H1 ?? [], d1 = sets.D1 ?? [];
  const prior = span(h1.filter((c) => c.time >= ws - WEEK && c.time < ws)), thisWeek = h1.filter((c) => c.time >= ws), open = thisWeek[0]?.open ?? null;
  const so = span(thisWeek), price = (sets.M15?.at(-1) ?? h1.at(-1))?.close ?? null, a = atrOf(d1, 14), dailyAtr = a.length ? a[a.length - 1]! : null;
  const closedD1 = d1.filter((c) => c.time + 86_400_000 <= now), pd = closedD1.at(-1);
  const levels: Level[] = []; const add = (label: string, price: number | null | undefined) => { if (price !== null && price !== undefined && Number.isFinite(price)) levels.push({ label, price: r2(price) }); };
  add('Last week high', prior?.high); add('Last week low', prior?.low); add('Week open', open); add('Yesterday high', pd?.high); add('Yesterday low', pd?.low);
  const evs = events.filter((e) => (market.events ?? ['USD']).includes(e.country) && e.impact === 'high' && e.time >= ws && e.time < ws + WEEK).slice(0, 10).map((e) => ({ time: e.time, title: e.title, ...(e.forecast ? { forecast: e.forecast } : {}), ...(e.previous ? { previous: e.previous } : {}) }));
  const gap = open !== null && prior && !market.always ? r2(open - prior.close) : null; // a market that never closes has no weekend gap
  const fmt = (t: number) => new Date(t).toISOString().slice(5, 16).replace('T', ' ');
  const lines = [`${market.name.toUpperCase()} WEEK from ${fmt(ws)} UTC.`, prior ? `Last week: open ${r2(prior.open)}, high ${r2(prior.high)}, low ${r2(prior.low)}, close ${r2(prior.close)}.` : 'Last week: not enough data.', open !== null ? `This week opened ${r2(open)}${gap !== null ? ` (gap ${gap >= 0 ? '+' : ''}${gap})` : ''}; range so far ${so ? `${r2(so.low)}-${r2(so.high)}` : 'n/a'}; price ${price !== null ? r2(price) : 'n/a'}.` : 'The week has not opened yet.', dailyAtr !== null ? `Daily ATR(14): ${r2(dailyAtr)}.` : '', `Trends: ${Object.entries(trends).map(([k, v]) => `${k} ${v}`).join(', ') || 'n/a'}.`, levels.length ? `Key levels: ${levels.map((l) => `${l.label} ${l.price}`).join('; ')}.` : '', evs.length ? `Big events this week: ${evs.map((e) => `${fmt(e.time)} ${e.title}`).join('; ')}.` : 'No big events listed this week.'].filter(Boolean);
  return { symbol: market.symbol, weekStart: ws, builtAt: now, price: price !== null ? r2(price) : null, weekOpen: open !== null ? r2(open) : null, gap, priorWeek: prior ? { open: r2(prior.open), high: r2(prior.high), low: r2(prior.low), close: r2(prior.close) } : null, rangeSoFar: so ? { high: r2(so.high), low: r2(so.low) } : null, dailyAtr: dailyAtr !== null ? r2(dailyAtr) : null, trends, levels, events: evs, text: lines.join('\n') };
}
