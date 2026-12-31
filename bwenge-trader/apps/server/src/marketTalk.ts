import type { Signal, Timeframe } from '@bwenge/engine';
import { specOf } from '@bwenge/data';
import { FRAME_NAME, FRAMES, type Thesis } from '@bwenge/core';
import { only } from './answerCheck.js';
import { causeOf, clock, headOf, labelOf, moved, setupsOf, sourceOf1, TF_NAME, type Facts, type Setup1 } from './marketFacts.js';
import type { Told } from './newsMind.js';

/** The answers of the assistant about one market, put together from its facts. What other parts of the app add goes through the same check as an AI's words. */
export interface Known { facts: Facts; thesis: Thesis | null; /** The orders of the decision wait on their demo account already. */ waiting: boolean }

const MARKET = /\b(?:buy|sell|hold(?:ing)?|bought|sold|long|short|trad(?:e|es|ing)|trends?|market|price|chart|signals?|set-?ups?|entry|enter|opinion|view|bias|bullish|bearish|breakout|break|range|rally\w*|direction|moving|move[ds]?|pump\w*|dump\w*|crash\w*|ris(?:e|es|ing)|fall(?:s|ing)?|dropp?\w*|going (?:up|down)|up or down|happen\w*|next|outlook|forecast|predict\w*|right now|look like|think)\b/i;
const ELSE = /\b(?:my (?:trades?|orders?|account|balance|history|notes?|mistakes?|plan|stop|risk|losses)|bot|app|button|menu|page|settings?|script|indicator|plan|email|alert|password|what (?:is|are|does) (?:a|an)|how (?:do|does|to))\b/i;
/** Does this question want to know how the market stands, or what to do in it? */
export const asksMarket = (q: string): boolean => MARKET.test(q) && !ELSE.test(q);
/** Is there more in the question than how the market stands? Only then an AI has something to add to what code wrote. */
export const asksMore = (q: string): boolean => /\b(?:i(?!\s+(?:buy|sell|do|trade|enter|go)\b)|i'?m|my|mine|if|how|explain|means?|compare\w*|versus|vs|risks?|lots?|news|because|than|between|\d+)\b/i.test(q.replace(/\b(?:should|can|do|could|would) i\b/gi, ''));
/** They ask why it moved. */
export const asksWhy = (q: string): boolean => /\b(?:why|reason|cause[ds]?|what (?:moved|happened|pushed|made|drove)|because)\b/i.test(q);

const legText = (x: Facts) => (!x.tested.legs.length ? '' : x.tested.waits ? 'Press the button below and both orders wait on your demo account.' : 'Press the button below and I place this on your demo account.');
const lower = (s: string) => `${s.charAt(0).toLowerCase()}${s.slice(1)}`;
/** The decision. `long` adds what else was looked at, and how the methods did. */
export function decideSay(k: Known, o: { long?: boolean; why?: boolean } = {}): string {
  const x = k.facts, t = k.thesis, parts = [headOf(x), setupsOf(x), o.why || o.long || moved(x) ? causeOf(x) : ''];
  if (o.long && t) {
    const seen = t.reports.filter((r) => ['volume', 'positions', 'related', 'news', 'figures'].includes(r.id) && r.quality !== 'missing');
    const more = seen.map((r) => `- ${r.title}: ${r.says.join('. ')}${r.but?.[0] ? `. But ${lower(r.but[0])}` : ''}`).join('\n'), m = t.methods.find((y) => y.status === 'trial') ?? t.methods[0];
    parts.push(more ? `**Also looked at**\n${only(more, x)}` : '', m ? `**How the method did**\n${m.name}. ${m.say}` : '');
  }
  return [...parts, k.waiting ? 'These orders are waiting on your demo account. I move them with every new candle.' : legText(x), sourceOf1(x)].filter(Boolean).join('\n\n');
}
/** How the tested rule did on each size of candle. No side is named: there is one verdict. */
export const framesTested = (all: Thesis[]): string => FRAMES.map((f) => {
  const s = all.find((t) => t.frame === f)?.frames.find((y) => y.frame === f);
  return `- ${FRAME_NAME[f]}: ${s ? `since 2025 it made $${(s.since * 10).toFixed(2)} for each $10 at risk` : 'no tested method here'}`;
}).join('\n');
/** The state of the market, with the chances where they were tested. */
export function stateSay(x: Facts, told: Told): string {
  const at = told.say.indexOf('**Next 24 hours**'), rows = at < 0 ? [] : told.say.slice(at).split('\n').filter((l) => l.startsWith('**') || l.startsWith('- ')), test = /Tested on [^.]*\./.exec(told.say)?.[0];
  return [headOf(x), rows.length ? `${rows.join('\n')}${test ? `\n\n${test}` : ''}` : '', setupsOf(x), sourceOf1(x)].filter(Boolean).join('\n\n');
}
/** Why it moved: the reported reason with its source and time, or that none was found. Only moves that were noted are listed: headlines that just came out at the same time would read as a reason. */
export function whySay(x: Facts, told: Told): string {
  const mine = x.cause?.why.replace(/[.\s]+$/, '');
  const rows = told.say.split('\n').filter((l) => /^- (?:Rose|Fell) /.test(l) && !(mine && l.includes(mine))).map((l) => l.replace('Possible reason: ', 'A story at that time, not confirmed as the reason: ').replace('Likely reason: ', 'Reported reason: ').replace('I found no clear reason in the news', 'No confirmed reason'));
  return [headOf(x), causeOf(x), rows.length ? `**Bigger moves of the last two days**\n${rows.slice(0, 4).join('\n')}` : '', sourceOf1(x)].filter(Boolean).join('\n\n');
}
/** The measured technicals that take no side: momentum, strength, levels, patterns. */
export const techSay = (x: Facts, text: string | undefined): string => (text ?? '').split('\n').filter((l) => /^(?:Momentum|Strength|Location|Nearest|Fibonacci|Recent candle)/.test(l)).map((l) => l.replace(/ \((?:premium|discount|middle)[^)]*\)/, '').replace(/; (?:bullish|bearish) RSI divergence/, '')).filter((l) => only(l, x)).map((l) => `- ${l}`).join('\n');
/** A signal of the rules engine, complete, and said to be what it is. It never changes the verdict. */
export function signalSay(x: Facts, s: Signal, o: { record?: string; now: number }): string {
  const f = (n: number) => n.toFixed(specOf(x.symbol).decimals), buy = s.direction === 'long', off = `Cancelled beyond ${f(s.invalidationLevel)}${s.expiresAt > o.now ? `, or at ${clock(s.expiresAt, o.now)}` : ''}`;
  return `**Live signal of the rules engine, not a tested method**\n- **${buy ? 'Buy' : 'Sell'}** at ${f(s.entryPrice)} on ${TF_NAME(s.timeframe as Timeframe)} candles. Stop ${f(s.stopLoss)}, target ${s.takeProfits.map(f).join(', then ')}\n- ${s.status === 'triggered' ? 'The entry was reached. The stop ends it' : off}${o.record ? `\n- Its record here: ${o.record}` : ''}`;
}
/** One side, because the person asked for that side. The verdict stays above it. */
export function sideSay(x: Facts, s: Setup1, until: number): string {
  const f = (n: number) => n.toFixed(specOf(x.symbol).decimals), tf = TF_NAME(s.frame);
  return `**The ${s.side} you asked for (${labelOf(x)}, ${tf} candles)**\n- Starts when a ${tf} candle closes ${s.side === 'buy' ? 'above' : 'below'} ${f(s.trigger)}\n- Stop ${f(s.stop)}, target ${f(s.target)}\n- Cancelled at ${clock(until, x.at)} if that has not happened`;
}
export const NO_SIDE = 'I keep no side of my own. I only say buy or sell where a method passed its test.';
