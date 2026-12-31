import { atr as atrOf, closedIndex, findSwings, prepareTf, TF_MS, trendAt, type Candle, type Timeframe, type Trend } from '@bwenge/engine';
import { specOf } from '@bwenge/data';
import type { Decision, Frame, Leg } from '@bwenge/core';
import { BREAKS } from './breaks.js';

/**
 * The facts of one market, worked out once for a question. Every answer of the assistant reads its trends, its verdict and its levels from here, so two
 * parts of one answer cannot disagree. Only closed candles count, and the trend rule is the one of engine/regime.ts.
 */
export type Verdict1 = 'Buy' | 'Sell' | 'No trade';
export interface Setup1 { side: 'buy' | 'sell'; frame: Timeframe; /** A closed candle beyond this starts it. */ trigger: number; stop: number; target: number }
export interface TwoWays { up: Setup1; down: Setup1; /** Neither counts after this moment. */ until: number; /** The costs as a part of what is at risk. */ costs: number }
/** Why a price moved, as somebody reported it. Without a source and a time it does not exist. */
export interface Reported { why: string; source: string; at: number; sure: 'likely' | 'possible'; /** How the price went then. */ way: 'up' | 'down' }
export interface FactsInput {
  symbol: string; now: number; open: boolean; /** The last price, and when it was made. */ price: number | null; priceAt: number | null; /** Oldest first. A candle that still runs may be in it. */ sets: Partial<Record<Timeframe, Candle[]>>;
  /** What the person has on their chart. */ chart: Timeframe; /** Where the prices come from, in words. */ source: string; /** The tested decision. Left out: there is none. */ tested?: { decision: Decision; frame: Frame; why: string; legs: Leg[]; /** A method passed its test on this market. */ passed: boolean } | null;
  /** The method was not worked out in time: that is not the same as having none. */ loading?: boolean;
  cause?: Reported | null; /** It moved together with this market. */ with?: string | null;
}
export interface Facts {
  symbol: string; name: string; at: number; open: boolean; price: number | null; priceAt: number | null; stale: boolean; chart: Timeframe; source: string;
  /** Biggest first. */ trends: Array<{ tf: Timeframe; way: Trend }>; today: { pct: number; from: number; /** Coins have no close: there it is the last 24 hours. */ day: boolean; /** Against the size of a usual day. */ size: number } | null;
  verdict: Verdict1; /** Two sentences. */ reason: string; /** The orders of a tested method. */ tested: { frame: Frame; legs: Leg[]; waits: boolean; /** The method works here, with or without orders now. */ passed: boolean }; ways: TwoWays | null; cause: Reported | null; with: string | null; /** The candles of the chart did not come in time. */ loading: boolean;
}
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, /** A price older than this is not the price of now. */ OLD = 30 * MIN;
/** The candle whose turns are read besides the chart's own. */
export const ABOVE: Record<Timeframe, Timeframe | null> = { M1: 'M5', M2: 'M5', M3: 'M15', M5: 'M15', M10: 'M30', M15: 'H1', M30: 'H1', M45: 'H4', H1: 'H4', H2: 'H4', H3: 'D1', H4: 'D1', H6: 'D1', H12: 'D1', D1: null, W1: null };
/** The candles needed for a chart. */
export const framesFor = (chart: Timeframe): Timeframe[] => [...new Set<Timeframe>(['D1', 'H4', 'H1', 'M15', chart, ...(ABOVE[chart] ? [ABOVE[chart]!] : [])])];
export const TF_NAME = (t: Timeframe): string => (t === 'D1' ? 'day' : t === 'W1' ? 'week' : t[0] === 'M' ? `${t.slice(1)}-minute` : `${t.slice(1)}-hour`);
const WAY: Record<Trend, string> = { up: 'up', down: 'down', range: 'sideways' };
const listed = (a: string[]) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0] ?? ''), closedOf = (c: Candle[] | undefined, tf: Timeframe, now: number) => (c ?? []).filter((x) => x.time + TF_MS[tf] <= now);

/** The rule for a break on the chart's own candles. Stop and target were chosen on the years before 2025 only: see breakLab.ts. */
export const BREAK = { look: 100, near: 0.25, stop: BREAKS.stop, pays: BREAKS.pays, wait: 24, hold: 96 };
/** The nearest turns above and below the price, and what a break of each would look like. Both sides always, by the same rule. */
export function twoWays(chart: Timeframe, own: Candle[], above: Candle[], price: number, now: number, cost: number, pick: { stop: number; pays: number } = BREAK): TwoWays | null {
  const c = own.slice(-BREAK.look), a = atrOf(own.slice(-60), 14).at(-1); if (c.length < 30 || !a || !Number.isFinite(a) || !(price > 0)) return null;
  const from = c[0]!.time, turns = [...findSwings(c), ...findSwings(above.filter((x) => x.time >= from))], last = c.slice(-20), gap = BREAK.near * a;
  const up = Math.min(...turns.filter((s) => s.type === 'high' && s.price > price + gap).map((s) => s.price)), down = Math.max(...turns.filter((s) => s.type === 'low' && s.price < price - gap).map((s) => s.price));
  const high = Number.isFinite(up) ? up : Math.max(price + gap, ...last.map((x) => x.high)), low = Number.isFinite(down) ? down : Math.min(price - gap, ...last.map((x) => x.low)), risk = pick.stop * a, make = (side: 'buy' | 'sell', at: number, s: number): Setup1 => ({ side, frame: chart, trigger: at, stop: at - s * risk, target: at + s * pick.pays * risk });
  const down1 = make('sell', low, -1); if (down1.target <= 0) return null; return { up: make('buy', high, 1), down: down1, until: now + BREAK.wait * TF_MS[chart], costs: cost / risk };
}

export function factsOf(i: FactsInput): Facts {
  const sp = specOf(i.symbol), stale = i.price === null || i.priceAt === null || (i.open && i.now - i.priceAt > OLD), trends = framesFor(i.chart).sort((a, b) => TF_MS[b] - TF_MS[a]).flatMap((tf) => {
    const c = i.sets[tf] ?? []; if (c.length < 30) return []; const s = prepareTf(c, tf), k = closedIndex(s, i.now); return k < 20 ? [] : [{ tf, way: trendAt(s, k) }]; });
  const days = closedOf(i.sets.D1, 'D1', i.now), hours = closedOf(i.sets.H1, 'H1', i.now), always = sp.hours === 'always', at = i.priceAt ?? i.now, day0 = Math.floor(at / DAY) * DAY, back = always ? hours.filter((x) => x.time + HOUR <= at - DAY).at(-1) : undefined, before = always ? (back && at - back.time < 26 * HOUR ? back : undefined) : [...days].reverse().find((x) => x.time < day0), usual = atrOf(days.slice(-60), 14).at(-1);
  const today = i.price && before ? { pct: ((i.price - before.close) / before.close) * 100, from: before.close, day: !always, size: usual ? Math.abs(i.price - before.close) / usual : 0 } : null;
  const t = i.tested;
  const verdict: Verdict1 = !stale && i.open && t?.passed && t.legs.length === 1 && (t.decision === 'buy' || t.decision === 'sell') ? (t.decision === 'buy' ? 'Buy' : 'Sell') : 'No trade';
  /** The second sentence: how the longer trends stand to each other and to today. The trends themselves are listed below it. */
  const stand = (() => {
    if (!trends.length) return 'There are too few candles to read a trend.'; const long = trends.filter((x) => TF_MS[x.tf] >= 4 * HOUR), use = long.length ? long : trends, ways1 = [...new Set(use.map((x) => x.way))], name = long.length ? 'longer trend' : 'trend', day = !today || Math.abs(today.pct) < 0.05 ? null : today.pct > 0 ? 'up' : 'down';
    if (ways1.length > 1) return `The ${listed(use.map((x) => TF_NAME(x.tf)))} trends do not agree.`; const way = ways1[0]!; if (way === 'range') return `The ${name} is sideways.`;
    if (day && day !== way) return `The ${name} is ${way}, while ${today!.day ? 'today' : 'the last 24 hours'} went ${day}.`; return trends.every((x) => x.way === way) ? `Every trend I read is ${way}.` : `The ${name} is ${way}, and the shorter ones do not all agree.`;
  })();
  const first = i.price === null ? `I have no price for ${sp.name} now.` : !i.open ? `${sp.name} is closed.` : stale ? `The newest price is from ${clock(i.priceAt!, i.now)}, so it is too old to trade on.` : i.loading ? `The prices of ${sp.name} are still loading, so there is no decision yet.` : t?.decision === 'hold' ? t.why.replace(/ is open\. The stop is at ([\d.]+) and only moves towards the profit\.$/, ' is open with its stop at $1, so I open nothing new.') : t?.passed ? /^.*?[.!?](?=\s|$)/.exec(t.why)?.[0] ?? t.why : `No method has passed a test on ${sp.name}.`;
  const own = closedOf(i.sets[i.chart], i.chart, i.now), up1 = ABOVE[i.chart], ways = stale || i.loading || !i.open || !i.price || t?.passed || !own.length || i.now - (own.at(-1)!.time + TF_MS[i.chart]) > Math.max(OLD, 2 * TF_MS[i.chart]) ? null : twoWays(i.chart, own, up1 ? closedOf(i.sets[up1], up1, i.now) : [], i.price, i.now, sp.spread + 2 * sp.slippage);
  const sure = i.cause && i.cause.sure === 'likely' && i.cause.source.trim() && Number.isFinite(i.cause.at) && i.now - i.cause.at < 2 * DAY && (!today || Math.sign(today.pct) === (i.cause.way === 'up' ? 1 : -1)) ? i.cause : null;
  return { symbol: i.symbol, name: sp.name, at: i.now, open: i.open, price: i.price, priceAt: i.priceAt, stale, chart: i.chart, source: i.source, trends, today, verdict, reason: `${/[.!?]$/.test(first) ? first : `${first}.`} ${stand}`, tested: { frame: t?.frame ?? 'D1', legs: !stale && i.open && t?.passed ? t.legs : [], waits: t?.decision === 'wait', passed: !!t?.passed }, ways, cause: sure, with: i.with ?? null, loading: !!i.loading || (i.open && !stale && !t?.passed && !own.length) };
}

/** A time in UTC, with the day when it is not today. */
export const clock = (t: number, now: number): string => { const x = new Date(t), d = x.toISOString().slice(0, 10) === new Date(now).toISOString().slice(0, 10); return `${d ? '' : `${x.getUTCDate()} ${x.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })} `}${x.toISOString().slice(11, 16)} UTC`; };
const priceOf = (x: Facts) => { const d = specOf(x.symbol).decimals; return (n: number) => n.toFixed(d); };
/** The trends as the answers write them. `long`: from the hour up only. */
export const trendWords = (x: Facts, which: 'long' | 'short' | 'all' = 'all'): string => x.trends.filter((t) => (which === 'all' ? true : (TF_MS[t.tf] >= 4 * HOUR) === (which === 'long'))).map((t) => `${TF_NAME(t.tf)} ${WAY[t.way]}`).join(', ');
export const todayWords = (x: Facts): string => { const t = x.today, f = priceOf(x); if (!t || x.price === null) return ''; const p = Math.abs(t.pct) < 0.05 ? 'flat' : `${t.pct > 0 ? 'up' : 'down'} ${Math.abs(t.pct).toFixed(1)}%`; return `${p}, from ${f(t.from)} to ${f(x.price)}`; };
/** The verdict, why in two sentences, the longer trend and the move of today. */
export function headOf(x: Facts): string {
  const long = trendWords(x, 'long'), short = trendWords(x, 'short'), day = todayWords(x);
  return [`**${x.verdict}: ${x.name}**\n${x.reason}`, [long ? `- Longer trend: ${long}` : '', short ? `- Shorter trend: ${short}` : '', day ? `- ${x.open ? (x.today!.day ? 'Today' : 'Last 24 hours') : 'Last session'}: ${day}` : ''].filter(Boolean).join('\n')].filter(Boolean).join('\n\n');
}
/** What a break on candles like these did on old prices. */
export function breakTest(symbol: string, chart: Timeframe): { n: number; r: number; give: number } | null { const g = (BREAKS.results as Record<string, Record<string, { n: number; r: number; give: number }>>)[chart], t = g?.[symbol]; return t && t.n >= 30 ? t : null; }
/** What may be said about the setups on these candles: the same word everywhere. */
export const labelOf = (x: Facts): string => (breakTest(x.symbol, x.chart) ? 'tested, did not pass' : 'untested');
/** Every setup in full: the candle, what starts it, the stop, the target and what cancels it. */
export function setupsOf(x: Facts): string {
  const f = priceOf(x); if (x.tested.legs.length) {
    const tf = TF_NAME(x.tested.frame), w = x.tested.waits, row = (l: Leg) => `- **${l.side === 'buy' ? 'Buy' : 'Sell'}** ${w ? `if price ${l.side === 'buy' ? 'rises to' : 'falls to'} ${f(l.entry)}` : `the break of ${f(l.entry)}`}. Stop ${f(l.stop)}, target ${f(l.target)}`;
    return `**${w ? 'What would change it' : 'The trade'} (tested, ${tf} candles)**\n${x.tested.legs.map(row).join('\n')}\n- ${w ? `Cancelled when the other side breaks first. The levels move with each new ${tf} candle` : `Cancelled if price is back at ${f(x.tested.legs[0]!.stop)} before you are in\n- The target is far on purpose: the stop follows the price`}`;
  }
  const w = x.ways; if (!w) return x.loading ? `The ${TF_NAME(x.chart)} candles are still loading, so I give no levels yet. Ask me again in a moment.` : ''; const tf = TF_NAME(w.up.frame), t = breakTest(x.symbol, x.chart), row = (s: Setup1) => `- **${s.side === 'buy' ? 'Buy' : 'Sell'}** if a ${tf} candle closes ${s.side === 'buy' ? 'above' : 'below'} ${f(s.trigger)}. Stop ${f(s.stop)}, target ${f(s.target)}`;
  return `**Two ways it can go (${labelOf(x)}, ${tf} candles)**\n${row(w.up)}\n${row(w.down)}\n- Cancelled when the other side starts first, or at ${clock(w.until, x.at)}\n- Costs take ${Math.max(1, Math.round(100 * w.costs))}% of the risk${t ? (t.r < 0 ? `. Since 2025, breaks like these lost ${Math.abs(t.r).toFixed(2)} for each 1 at risk` : '. Breaks like these lost before 2025 and made a little since, too little to count on') : ''}`;
}
export function causeOf(x: Facts): string { const c = x.cause; return c ? `Why it moves: ${c.why.replace(/[.\s]+$/, '')} (${c.source}, ${clock(c.at, x.at)}). Reported, not proven.` : `${x.with ? `It moved together with ${x.with}. ` : ''}I found no confirmed reason for the move.`; }
export const sourceOf1 = (x: Facts): string => `Prices: ${x.source}${x.priceAt ? `, ${clock(x.priceAt, x.at)}` : ''}. Trends from closed candles.`;
/** Is the move big enough that a person would ask why? */
export const moved = (x: Facts): boolean => !!x.today && x.today.size >= 0.7;
/** The whole answer, written by code. */
export const sayFacts = (x: Facts, o: { why?: boolean } = {}): string => [headOf(x), setupsOf(x), o.why || moved(x) ? causeOf(x) : '', sourceOf1(x)].filter(Boolean).join('\n\n');
/** The same for an AI, which may explain it and never change it. */
export const factFor = (x: Facts): string => `CHECKED FACTS of ${x.name}. They are the only truth about its trend, verdict, levels and reasons:\n- VERDICT: ${x.verdict}. ${x.reason}\n- TRENDS: ${x.trends.map((t) => `${TF_NAME(t.tf)} is ${t.way === 'range' ? 'sideways' : t.way}`).join('; ') || 'not known'}.\n${x.today ? `- ${x.today.day ? 'TODAY' : 'LAST 24 HOURS'}: ${todayWords(x)}.\n` : ''}${setupsOf(x) ? `- SETUPS: ${setupsOf(x).replace(/\*\*/g, '').replace(/\n-? ?/g, ' ')}\n` : ''}- WHY IT MOVED: ${x.cause ? causeOf(x) : `no confirmed reason was found${x.with ? `, it moved together with ${x.with}` : ''}. Say that when asked, and never give one.`}\n- ${sourceOf1(x)}`;
