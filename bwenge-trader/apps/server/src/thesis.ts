import { TF_MS, atr as atrOf, channelOf, channelPlan, prepare, stateAt, straightness, type Candle, type ChannelLevels, type Chances, type MarketState, type Timeframe } from '@bwenge/engine';
import { specOf } from '@bwenge/data';
import { FRAMES, FRAME_NAME, type Check, type Frame, type Leg, type Method, type Report, type Scenario, type Thesis, type Way } from '@bwenge/core';
import type { Tested as Record1 } from './channelLab.js';

/**
 * The centre of the AI. One market goes in with everything known about it, one decision comes out, the same way for every market:
 * what it is, what each kind of evidence says, how it can go, which method is good enough for it, what speaks against the trade.
 * It never counts bulls against bears: only a method that passed its test on these markets may start a trade, and any failed question stops it.
 */
const DAY = 86_400_000, HOUR = 3_600_000;
/** A break that is this part of an average day away has left without us. */
const LATE = 0.25;
/** More than this many trades on the same kind of market is one big trade. */
export const SAME = 3;
/** The same rule on each size of candle: how it did in each group of markets. */
export type Methods = Partial<Record<Frame, Record<string, Record1>>>;
/** The 20 candles in words. */
export const SPAN: Record<Frame, string> = { D1: '20 days', H4: 'the last 20 candles of 4 hours', H1: 'the last 20 candles of 1 hour' };
/** The tested size of candle nearest to what a person asked for. */
export const frameNear = (tf: Timeframe): Frame => (TF_MS[tf] >= 12 * HOUR ? 'D1' : TF_MS[tf] >= 4 * HOUR ? 'H4' : 'H1');
export interface ThinkInput {
  symbol: string; now: number; price: number | null; open: boolean; /** Why the prices cannot be used now. */ problem?: string; sets: Partial<Record<Timeframe, Candle[]>>; methods: Methods; /** The candles to decide on. The day when nothing is said. */ frame?: Frame;
  /** Paid by buyers to sellers for a year, in percent, and the dollars held open. */ venue?: { funding: number; held: number; traded: number } | null;
  /** How closely other markets moved with this one, from -1 to 1, over 30 and 90 days. */ related?: Array<{ name: string; near: number; far: number }>;
  news?: Array<{ title: string; source: string; time: number }>; /** News that is moving it right now. */ fresh?: { label: string; way: 'up' | 'down' | null } | null; event?: { title: string; time: number } | null; /** False when the calendar did not load, so nobody knows what is coming. */ calendar?: boolean; /** Official figures, in words. */ figures?: string[]; chances?: Chances | null;
}
const pct = (n: number, d = 1) => `${n > 0 ? '+' : ''}${n.toFixed(d)}%`, WORD = { up: 'up', down: 'down', range: 'sideways' } as const, wayOf = (t?: string): Way => (t === 'up' || t === 'down' ? t : t ? 'flat' : 'unknown');
/** Good enough for paper money: clearly positive on the old years, and still positive on the time since. */
export const onTrial = (t?: Record1) => !!t && t.before.r - t.before.give > 0 && t.since.r > 0;
/** What the AI knows about its own methods on one market. */
export function methodsFor(symbol: string, m: Methods, frame: Frame = 'D1'): Method[] {
  const g = specOf(symbol).group, t = m[frame]?.[g], tried = t?.markets.includes(symbol), money = (r: number) => `${r < 0 ? 'lost' : 'made'} $${Math.abs(r * 10).toFixed(2)}`, name = `Break of ${SPAN[frame]}`;
  const breakout: Method = !t || !tried ? { id: 'breakout', name, status: 'untested', say: `Never tested on ${specOf(symbol).name}.` } : { id: 'breakout', name, status: onTrial(t) ? 'trial' : 'failed', before: t.before, since: t.since, say: `For each $10 at risk it ${money(t.before.r)} before 2025 and ${money(t.since.r)} since, over ${t.before.n + t.since.n} trades.${onTrial(t) ? ' The newest part can still be luck, so paper money only.' : ' Not good enough.'}` };
  return [breakout, { id: 'pullback', name: 'Buying dips in a trend', status: 'failed', say: 'No better than a coin flip, after 34,836 tested trades. Not used.' }];
}
const closed = (c: Candle[] | undefined, ms: number, now: number) => (c ?? []).filter((x) => x.time + ms <= now);
const rank = (all: number[], x: number) => (all.length ? all.filter((v) => v < x).length / all.length : 0.5);
/** The state in words a person uses, from how the four hours go, how straight, and how big the days are next to the last year. */
export function stateSays(s: MarketState, d: Candle[]): { way: Way; text: string; vol: string } {
  const line = straightness(d, d.length - 1, Math.min(20, d.length - 1)), a = atrOf(d, 14).map((x, i) => x / d[i]!.close).filter(Number.isFinite), r = rank(a.slice(-252), a.at(-1) ?? 0), strong = line >= 0.35 ? 'strong' : 'weak';
  const vol = a.length < 60 ? '' : r >= 0.8 ? 'Days are much bigger than usual' : r <= 0.2 ? 'Days are much smaller than usual' : 'Days have their usual size';
  if (s.regime === 'transition') return { way: 'flat', text: `Turning ${s.shift?.dir ?? ''}, not confirmed on the bigger chart`.replace('  ', ' '), vol }; if (s.regime === 'ranging') return { way: 'flat', text: 'Sideways', vol };
  return { way: s.regime === 'bullish' ? 'up' : 'down', text: `${strong === 'strong' ? 'Strong' : 'Weak'} ${s.regime === 'bullish' ? 'rise' : 'fall'}`, vol };
}
export function think(i: ThinkInput): Thesis {
  const sp = specOf(i.symbol), f = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: sp.decimals, maximumFractionDigits: sp.decimals }), price = i.price, frame = i.frame ?? 'D1', days = closed(i.sets.D1, DAY, i.now), bars = frame === 'D1' ? days : closed(i.sets[frame], TF_MS[frame], i.now), reports: Report[] = [], add = (r: Report) => reports.push(r), coin = sp.group === 'crypto', costs = sp.spread + 2 * sp.slippage;
  const facts = [{ crypto: 'Coin', forex: 'Currency pair', commodities: 'Commodity', indices: 'Stock index', stocks: 'Share' }[sp.group], sp.hours === 'always' ? 'open day and night' : sp.hours === 'us' ? 'open in New York hours' : 'open Sunday night to Friday night', ...(price ? [`a trade costs about ${((100 * costs) / price).toFixed(3)}% of its size`] : [])];
  const state = stateAt(prepare(i.sets), i.now), tf = state?.trends ?? {}, ways = (['D1', 'H4', 'H1', 'M15'] as const).filter((k) => tf[k]), big = tf.D1 ?? tf.H4;
  if (!state) add({ id: 'charts', title: 'Timeframes', way: 'unknown', says: ['Too few candles to read.'], quality: 'missing' });
  else {
    const against = ways.filter((k) => big && big !== 'range' && tf[k] !== big && tf[k] !== 'range'), name = { D1: 'Day', H4: '4 hours', H1: '1 hour', M15: '15 minutes' };
    add({ id: 'charts', title: 'Timeframes', way: wayOf(big), says: [ways.map((k) => `${name[k]} ${WORD[tf[k]!]}`).join(', ')], ...(against.length ? { but: [`${against.map((k) => name[k]).join(', ').replace(/, ([^,]*)$/, ' and $1')} point${against.length > 1 ? '' : 's'} the other way`] } : {}), quality: i.problem ? 'old' : 'good' });
    if (days.length > 20) { const s = stateSays(state, days); add({ id: 'state', title: 'State', way: s.way, says: [s.text, ...(s.vol ? [s.vol] : [])], quality: i.problem ? 'old' : 'good' }); }
    const h = state.shift; add({ id: 'swing', title: 'Structure', way: h ? h.dir : 'flat', says: h ? [`Broke ${f(h.level)} going ${h.dir}${h.confirmed === 'held' ? ', came back and held' : h.confirmed === 'ran' ? ', and ran on' : ', not confirmed'}`, ...(h.swept ? [`Took the stops ${h.dir === 'up' ? 'below' : 'above'} first`] : [])] : [`No break against the trend${state.above && state.below ? `. It matters above ${f(state.above)} and below ${f(state.below)}` : ''}`], ...(h && !h.agrees ? { but: ['The hour does not agree yet'] } : {}), quality: i.problem ? 'old' : 'good' });
  }
  const v = days.slice(-21).map((d) => d.volume ?? 0), avg = v.slice(0, -1).reduce((a, b) => a + b, 0) / Math.max(1, v.length - 1), last = days.at(-1);
  add(sp.group === 'forex' || v.length < 21 || !(avg > 0) || !last ? { id: 'volume', title: 'Volume', way: 'unknown', says: [sp.group === 'forex' ? 'Currencies have no shared volume.' : 'No volume history.'], quality: 'missing' } : { id: 'volume', title: 'Volume', way: 'flat', says: [`Yesterday traded ${(v.at(-1)! / avg).toFixed(1)} times the usual day, and closed ${last.close >= last.open ? 'up' : 'down'}`], quality: coin ? 'good' : 'part' });
  add(i.venue ? { id: 'positions', title: 'Positions', way: 'flat', says: [`${i.venue.funding >= 0 ? 'Buyers pay sellers' : 'Sellers pay buyers'} ${Math.abs(i.venue.funding).toFixed(1)}% a year`, `$${i.venue.held >= 1e9 ? `${(i.venue.held / 1e9).toFixed(1)} billion` : `${(i.venue.held / 1e6).toFixed(i.venue.held < 1e7 ? 1 : 0)} million`} held open on Hyperliquid`], ...(Math.abs(i.venue.funding) > 30 ? { but: [`Many are ${i.venue.funding > 0 ? 'buying' : 'selling'} already`] } : {}), quality: 'part' } : { id: 'positions', title: 'Positions', way: 'unknown', says: ['No free source for this market.'], quality: 'missing' });
  const near = [...(i.related ?? [])].sort((a, b) => Math.abs(b.near) - Math.abs(a.near)).slice(0, 3), tie = near.filter((r) => Math.abs(r.near) >= 0.5), broke = near.filter((r) => Math.abs(r.near - r.far) >= 0.4);
  add(near.length ? { id: 'related', title: 'Other markets', way: 'flat', says: tie.length ? tie.map((r) => `Moves ${r.near > 0 ? 'with' : 'against'} ${r.name} (${r.near.toFixed(2)} over 30 days)`) : ['Goes its own way over the last 30 days'], ...(broke.length ? { but: broke.map((r) => `The tie to ${r.name} changed: ${r.far.toFixed(2)} over 90 days`) } : {}), quality: 'good' } : { id: 'related', title: 'Other markets', way: 'unknown', says: ['Not enough days to compare.'], quality: 'missing' });
  const soon = i.event ? Math.round((i.event.time - i.now) / 60_000) : null;
  add({ id: 'news', title: 'News', way: i.fresh?.way ?? 'flat', says: [...(i.fresh ? [`Moving on news now: ${i.fresh.label}`] : []), ...(i.news ?? []).slice(0, 3).map((n) => `${n.title} (${n.source})`), ...(!i.fresh && !i.news?.length ? ['Nothing big in the last day'] : [])], ...(i.event && soon !== null ? { but: [`${i.event.title} ${soon <= 0 ? 'is out now' : soon < 90 ? `in ${soon} minutes` : `in ${Math.round(soon / 60)} hours`}`] } : {}), quality: 'good' });
  add(i.figures?.length ? { id: 'figures', title: 'Economy', way: 'unknown', says: i.figures, quality: 'good' } : { id: 'figures', title: sp.group === 'stocks' ? 'Company' : coin ? 'Network' : 'Economy', way: 'unknown', says: [sp.group === 'stocks' ? 'I do not read company accounts yet.' : coin ? 'I do not read the blockchain yet.' : 'No official figures now.'], quality: 'missing' });

  const methods = methodsFor(i.symbol, i.methods, frame), frames = FRAMES.flatMap((k) => { const m = methodsFor(i.symbol, i.methods, k)[0]!; return m.status === 'trial' ? [{ frame: k, since: m.since!.r }] : []; }), use = methods.find((m) => m.status === 'trial'), ch: ChannelLevels | null = channelOf(bars), over = ch?.high ?? state?.above ?? null, under = ch?.low ?? state?.below ?? null, c = i.chances?.map((x) => Math.round(x * 100));
  const legOf = (dir: 'long' | 'short'): Leg => { const p = channelPlan(ch!, dir), r = (n: number) => Number(n.toFixed(sp.decimals)); return { side: dir === 'long' ? 'buy' : 'sell', entry: r(p.entry), stop: r(p.stop), target: r(p.target) }; }, up = ch ? legOf('long') : null, down = ch ? legOf('short') : null;
  const scenarios: Scenario[] = !over || !under ? [] : [{ way: 'up', needs: `Price passes ${f(over)}`, ...(use && up ? { aim: 'The stop follows the rise' } : {}), ends: `Back below ${f(use && up ? up.stop : under)}`, ...(c ? { chance: c[0] } : {}) }, { way: 'down', needs: `Price falls through ${f(under)}`, ...(use && down && down.target > 0 ? { aim: 'The stop follows the fall' } : {}), ends: `Back above ${f(use && down ? down.stop : over)}`, ...(c ? { chance: c[1] } : {}) }, { way: 'flat', needs: `Price stays between ${f(under)} and ${f(over)}`, ends: 'Either side breaks', ...(c ? { chance: 100 - c[0]! - c[1]! } : {}) }];

  const checks: Check[] = [], ask = (q: string, ok: Check['ok'], say: string) => checks.push({ ask: q, ok, say });
  ask('Are the prices fresh?', i.problem || !price ? 'no' : 'yes', i.problem ?? (price ? 'Live' : 'No price now')); ask('Is the market open?', i.open ? 'yes' : 'no', i.open ? 'Open' : 'Closed'); ask('Did a method pass its test here?', use ? 'yes' : 'no', use ? use.say : methods[0]!.say);
  let legs: Leg[] = [], decision: Thesis['decision'] = 'none', why = '';
  const event = !!i.event && Math.abs(i.event.time - i.now) <= HOUR / 2; ask('Is big news about to come?', event ? 'no' : i.calendar === false ? 'note' : 'yes', event ? `${i.event!.title}: wait until it has passed` : i.calendar === false ? 'Not known: the calendar did not load' : 'Not in the next 30 minutes');
  if (use && ch && up && down && price) {
    const past = price > ch.high ? 'buy' : price < ch.low ? 'sell' : null, far = past === 'buy' ? price - ch.high : past === 'sell' ? ch.low - price : 0, late = far > LATE * ch.day; legs = past ? [past === 'buy' ? up : down] : [up, down].filter((l) => l.target > 0 && l.stop > 0).sort((a, b) => Math.abs(a.entry - price) - Math.abs(b.entry - price));
    const risk = 2 * ch.day; ask('Are the costs small?', costs <= 0.1 * risk ? 'yes' : 'no', `${((100 * costs) / risk).toFixed(1)}% of what is at risk`); ask('Is the stop outside the noise?', 'yes', `Two average ${frame === 'D1' ? 'days' : `candles of ${FRAME_NAME[frame]}`} away (${f(risk)})`); if (past) ask('Is it still early?', late ? 'no' : 'yes', late ? 'The break has already run too far' : 'Close to the break');
    const side = past ?? legs[0]?.side, agrees = !big || big === 'range' ? null : (big === 'up') === (side === 'buy'); ask('Does the day chart agree?', agrees === false ? 'note' : 'yes', agrees === false ? 'It points the other way. The method was tested without this rule, so it is only a remark' : agrees ? 'Yes' : 'It has no side');
    const no = checks.find((x) => x.ok === 'no'); if (!no) { decision = past ?? 'wait'; why = past ? `${sp.name} broke ${past === 'buy' ? 'above the highest' : 'below the lowest'} price of ${SPAN[frame]}.` : `${sp.name} is still between the highest and lowest price of ${SPAN[frame]}. I ${legs.length > 1 ? `buy above ${f(up.entry)} or sell below ${f(down.entry)}` : `act at ${f(legs[0]?.entry ?? 0)}`}, not before.`; } else { why = `${no.say.replace(/\.$/, '')}.`; if (past && late) legs = []; }
  } else { const no = checks.find((x) => x.ok === 'no'); why = no ? (no.ask.startsWith('Did') ? `No method has passed its test on ${sp.name}, so any trade would be a guess.` : `${no.say.replace(/\.$/, '')}.`) : `There are too few ${frame === 'D1' ? 'days' : 'hours'} of prices to judge.`; }
  if (decision === 'none') legs = []; return { symbol: i.symbol, name: sp.name, group: sp.group, at: i.now, price, decision, frame, frames, why, facts, reports, scenarios, methods, legs, checks };
}
/** Which size of candle to go by when nobody chose one: the day, whose test was the best, unless only the 4 hours break right now. The hour pays least for each trade, so it is used when it is asked for. */
export const choose = (all: Record<Frame, Thesis>): Thesis => (all.H4.decision === 'buy' || all.H4.decision === 'sell') && all.D1.decision === 'wait' ? all.H4 : all.D1;
/** The decision for somebody who looks at these candles: a break that counts now is told as it is, and otherwise the levels of the tested size nearest to their chart. */
export const forChart = (all: Record<Frame, Thesis>, chart: Timeframe): Thesis => {
  const base = choose(all); if (base.decision === 'buy' || base.decision === 'sell') return base; const far = (f: Frame) => Math.abs(Math.log(TF_MS[f] / TF_MS[chart])), near = base.frames.map((f) => f.frame).sort((a, b) => far(a) - far(b))[0]; return near ? all[near] : base;
};
/** The same decision for one person's demo account. The account can only stop a trade, never start one. */
export function forAccount(t: Thesis, a: { /** Their AI trades that are open or waiting. */ trades: Array<{ symbol: string; side: 'long' | 'short'; status: 'open' | 'pending'; stop: number }>; full: boolean; resting: boolean; /** Markets, with the candles used (BTCUSD|D1), where a break ended inside the candle of now. */ done?: string[] }): Thesis {
  const here = a.trades.filter((x) => x.symbol === t.symbol), f = (n: number) => n.toFixed(specOf(t.symbol).decimals), open = here.find((x) => x.status === 'open'); if (open) return { ...t, decision: 'hold', legs: [], why: `Your AI ${open.side === 'long' ? 'buy' : 'sell'} is open. The stop is at ${f(open.stop)} and only moves towards the profit.` };
  if (t.decision === 'none') return t; const kin = new Set(a.trades.filter((x) => x.symbol !== t.symbol && specOf(x.symbol).group === t.group).map((x) => x.symbol)).size, checks = [...t.checks], no: string[] = [], ask = (q: string, bad: boolean, yes: string, say: string) => { checks.push({ ask: q, ok: bad ? 'no' : 'yes', say: bad ? say : yes }); if (bad) no.push(say); };
  ask('Is there room next to your other trades?', !here.length && (kin >= SAME || a.full), `${kin} AI trades on similar markets`, kin >= SAME ? `You have ${kin} AI trades on markets that move together. One more is the same bet again` : 'Your demo account is full'); ask('Is the AI allowed to trade today?', a.resting, 'Yes', 'Three AI trades in a row lost today, so it rests until tomorrow');
  if (a.done?.includes(`${t.symbol}|${t.frame}`)) ask('Is it the first break of this candle?', true, '', `A break here ended ${t.frame === 'D1' ? 'today' : 'in this candle'} already, and the method takes one a ${t.frame === 'D1' ? 'day' : 'candle'}`);
  return no.length ? { ...t, checks, decision: 'none', legs: [], why: `${no[0]}.` } : { ...t, checks };
}
const HEAD: Record<Thesis['decision'], string> = { buy: 'Buy', sell: 'Sell', wait: 'Wait', hold: 'Hold', none: 'No trade' };
/** The thesis in a chat: the decision first, then what it rests on. `long` adds every finding. */
export function sayThesis(t: Thesis, long = false, waiting = false): string {
  const d = specOf(t.symbol).decimals, f = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }), out = [`**${HEAD[t.decision]}: ${t.name}**\n${t.why}`], good = t.reports.filter((r) => r.quality !== 'missing');
  if (t.legs.length) out.push(t.legs.map((l) => `- **${l.side === 'buy' ? 'Buy' : 'Sell'} ${f(l.entry)}**, stop ${f(l.stop)}`).join('\n') + '\n- The stop follows the price, so there is no early target'); out.push(`${long ? '**What I see**\n' : ''}${(long ? good : good.filter((r) => ['charts', 'state', 'news'].includes(r.id))).map((r) => `- ${r.title}: ${(long ? r.says : r.says.slice(0, 1)).join('. ')}${r.but?.length ? `. But ${r.but[0]![0]!.toLowerCase()}${r.but[0]!.slice(1)}` : ''}`).join('\n')}`);
  if (long && t.scenarios.length) out.push(`**How it can go**\n${t.scenarios.map((s) => `- ${s.way === 'up' ? 'Up' : s.way === 'down' ? 'Down' : 'Nothing'}${s.chance !== undefined ? ` (${s.chance}%)` : ''}: ${s.needs[0]!.toLowerCase()}${s.needs.slice(1)}`).join('\n')}`);
  const m = t.methods.find((x) => x.status === 'trial') ?? t.methods[0]!; if (long || t.legs.length) out.push(`**How the method did**\n${m.name}. ${m.say}`); if (long) { const none = t.reports.filter((r) => r.quality === 'missing').map((r) => r.title.toLowerCase()); if (none.length) out.push(`Missing here: ${none.join(', ')}.`); }
  if (waiting) out.push('These orders are waiting on your demo account. I move them with every new candle.'); else if (t.legs.length) out.push('Press the button below and I place this on your demo account.'); return out.join('\n\n');
}
