import { TF_MS, type Timeframe, type Trend } from '@bwenge/engine';
import { todayWords, type Facts } from './marketFacts.js';

/**
 * Reads what an AI wrote about a market against the facts worked out in code, one sentence at a time, before a person sees it. A sentence that gives a
 * trend another way, a second verdict, a setup with a part missing or a reason nobody reported is not let through.
 */
export type Fault = 'trend' | 'verdict' | 'setup' | 'reason';
const UP = /\b(?:up(?:ward|wards|trend|trending)?|ris(?:e|es|ing|en)|rose|bullish|higher|climb(?:s|ing|ed)?|hausse|haussi[eè]re|monte|alcista|sube|subiendo|juu|inapanda|imepanda)\b/i, DOWN = /\b(?:down(?:ward|wards|trend|trending)?|fall(?:s|ing|en)?|fell|bearish|lower|drop(?:s|ping|ped)?|declin(?:e|es|ing|ed)|baisse|baissi[eè]re|bajista|baja|bajando|chini|inashuka|imeshuka)\b/i, FLAT = /\b(?:sideways|rang(?:e|ing)|flat|neutral|no (?:clear )?(?:trend|direction))\b/i;
/** The timeframes as people write them. */
const FRAME: Array<[RegExp, Timeframe]> = [[/\b(?:daily|day(?: chart| trend| candles?)?|D1|1D)\b/i, 'D1'], [/\b(?:(?:4|four)[- ]?h(?:ours?|r)?|H4)\b/i, 'H4'], [/\b(?:(?:1|one)[- ]?h(?:our|r)?|hourly|the hour|hour (?:chart|trend|points?|is|are|looks?)|H1)\b/i, 'H1'], [/\b(?:(?:30|thirty)[- ]?min(?:ute)?s?|M30)\b/i, 'M30'], [/\b(?:(?:15|fifteen)[- ]?min(?:ute)?s?|M15)\b/i, 'M15'], [/\b(?:(?:5|five)[- ]?min(?:ute)?s?|M5)\b/i, 'M5'], [/\b(?:(?:1|one)[- ]?min(?:ute)?|M1)\b/i, 'M1']];
const TODAY = /\b(?:today|since yesterday|this session|so far this day|last 24 hours|24 hours|the day so far|on the day|in the day|yesterday'?s close)\b/i, /** Something that has not happened. */ IF = /\b(?:if|when|once|unless|until|should|would|could|may|might|can|either|or|whether|before|breaks?|close[sd]? (?:above|below)|will|not|no longer|isn't|never|test(?:ed|s)?|past|usually|often|means?|meaning|si|cuando|quand|kama)\b/i;
const TRENDY = /\b(?:trend\w*|overall|mostly|mainly|generally|market|price|chart|picture|it|momentum|structure|direction|bias|tendance|tendencia|mwelekeo|bei|bullish|bearish)\b/i, TREND_NOUN = /\b(?:trend\w*|overall|mostly|mainly|generally|picture|structure|bias|bullish|bearish|tendance|tendencia|mwelekeo)\b/i;
/** "The day, 4 hours and hour point down": one direction said of a whole list. */
const ONE = '(?:the )?(?:day|daily|hour|hourly|[a-z]+teen[- ]minutes?|\\d+[- ]?(?:h|hours?|m|mins?|minutes?)|[HDM]\\d+)(?: (?:chart|trend)s?)?', LIST = new RegExp(`${ONE}(?:\\s*(?:,|&|\\band\\b|,\\s*and)\\s*${ONE})+([^,.;:()\\n]*)`, 'gi');
/** Parts of a sentence that each make one claim. */
const claims = (s: string) => s.split(/[,;:()\n]|\s(?:but|while|whereas|although|though|yet|and|mais|pero|lakini|with)\s/i).map((x) => x.trim()).filter(Boolean);
const dirs = (s: string): Trend[] => [...(UP.test(s) ? ['up' as const] : []), ...(DOWN.test(s) ? ['down' as const] : []), ...(FLAT.test(s) ? ['range' as const] : [])];
/** A side given as advice or as a view of its own, and not as something that could happen. */
const SIDE = /\b(?:my (?:own )?(?:view|side|bias|call|lean|pick)|i(?:'d| would|'m| am)? (?:lean|go|going|be|buy|sell|stay|prefer|favou?r|take|like|expect|think)|you (?:should|could|can|may want to)|better to|best to|time to|verdict|recommend\w*|suggest\w*|favou?rs?|good (?:moment|time)|look for|prefer\w*|lean\w*)\b/i, BUY = /\b(?:buy(?:ing|s|ers)?|long|longs|acheter|achat|comprar|compra|nunua|kununua)\b/i, SELL = /\b(?:sell(?:ing|s|ers)?|short|shorts|vendre|vente|vender|venta|uza|kuuza)\b/i, NONE = /\b(?:no trade|don'?t|do not|not|avoid|neither|wait|stay out|instead of|rather than|against|pas|no|usi\w*)\b/i;
const WHY = /\b(?:because(?: of)?|due to|driven by|thanks to|on the back of|caused by|after|amid|following|as (?:traders|investors|buyers|sellers|the (?:dollar|fed|market))|pushed (?:up |down )?by|lifted by|supported by|helped by|fuell?ed by|reacting to|response to|à cause|grâce|debido a|por(?:que)?|kwa sababu)\b(.{3,})$/i, MOVE = /\b(?:rall\w+|jump\w*|surg\w+|spik\w+|soar\w*|plung\w+|slump\w*|slid\w*|gain\w*|los(?:t|ing)|mov(?:e[ds]?|ing)|up|down|ris\w+|rose|fall\w*|fell|drop\w*|climb\w*|push\w*|driv\w+|higher|lower|strong|weak)\b/i;
/** Reasons that are in the facts themselves: charts, tests and prices. */
const OURS = /\b(?:trends?|timeframes?|charts?|candles?|method|test(?:ed)?|levels?|break|closed?|swing|hour|minutes?|disagree|costs?|risk|stop|the day|sideways|signals?|price is)\b/i;
const words = (s: string) => new Set(s.toLowerCase().match(/[a-z]{4,}/g) ?? []);

/** What is wrong with one sentence, in words an AI can act on. Empty: nothing. */
export function faultsIn(sentence: string, x: Facts): Array<{ kind: Fault; say: string }> {
  const s = sentence.replace(/\*\*|__|`/g, '').trim(), out: Array<{ kind: Fault; say: string }> = [], add = (kind: Fault, say: string) => { if (!out.some((o) => o.kind === kind)) out.push({ kind, say }); }; if (!s) return out;
  const trends = new Map(x.trends.map((t) => [t.tf, t.way])), day = !x.today || Math.abs(x.today.pct) < 0.05 ? null : x.today.pct > 0 ? 'up' : 'down', maybe = IF.test(s);
  if (!maybe) for (const m of s.matchAll(LIST)) { const d = dirs(m[1]!.split(/\s(?:but|while|whereas|although|though|yet|and)\s/i)[0]!); if (d.length === 1) for (const [re, t] of FRAME) { const w = trends.get(t); if (w && w !== d[0] && re.test(m[0])) add('trend', `The ${t} trend is ${w === 'range' ? 'sideways' : w}.`); } }
  for (const c of claims(s.replace(/:\s*(?=(?:up|down|sideways|bullish|bearish|flat)\b)/gi, ' '))) {
    const now = TODAY.test(c), tfs = now ? [] : FRAME.filter(([re]) => re.test(c)).map(([, t]) => t), d = dirs(c); if (d.length !== 1 || IF.test(c)) continue; const way = d[0]!;
    if (now) { if (day && way !== 'range' && way !== day) add('trend', `Today is ${todayWords(x)}.`); continue; }
    if (tfs.length) { for (const t of tfs) { const w = trends.get(t); if (w && w !== way) add('trend', `The ${t} trend is ${w === 'range' ? 'sideways' : w}.`); } continue; }
    if (!TRENDY.test(c)) continue; const all = [...trends.values()], long = x.trends.filter((t) => TF_MS[t.tf] >= TF_MS.H4).map((t) => t.way);
    // A direction without a timeframe is only true when nothing speaks against it: the longer trends and today have to agree with it.
    if (/\b(?:long(?:er|-term)?|big(?:ger)?|higher timeframes?)\b/i.test(c)) { if (long.length && !long.includes(way)) add('trend', `The longer trend is ${long.join(' and ')}.`); }
    else if (/\b(?:short(?:er|-term)?|small(?:er)?|lower timeframes?)\b/i.test(c)) { const short = x.trends.filter((t) => TF_MS[t.tf] < TF_MS.H4).map((t) => t.way); if (short.length && !short.includes(way)) add('trend', `The shorter trend is ${short.join(' and ')}.`); }
    else if (TREND_NOUN.test(c) ? all.some((w) => w !== way) || (day && way !== 'range' && way !== day) : way !== 'range' && !all.includes(way) && day !== way) add('trend', 'Name the timeframe: the trends are not all the same.');
  }
  // A side of its own.
  for (const c of claims(s).length > 1 ? [s, ...claims(s)] : [s]) {
    const buy = BUY.test(c), sell = SELL.test(c); if (buy === sell || NONE.test(c)) continue; const side = buy ? 'Buy' : 'Sell'; if (x.verdict === side) continue;
    if ((SIDE.test(c) && !/\b(?:if|when|once|unless|closes?)\b/i.test(s)) || /^(?:\W*(?:so |then )?)(?:strong |weak )?(?:buy|sell|go (?:long|short)|(?:long|short)\b\s*[,.:])/i.test(c) && !/\b(?:if|when|once)\b/i.test(s) || /\b(?:buy|sell) (?:now|here|it)\b/i.test(c)) { add('verdict', `The verdict is ${x.verdict}.`); break; }
  }
  if (x.verdict !== 'No trade' && /\b(?:no trade|stay out|do not trade|don'?t trade)\b/i.test(s)) add('verdict', `The verdict is ${x.verdict}.`);
  // Half a setup. The full ones are written by code.
  if ((BUY.test(s) || SELL.test(s) || /\b(?:entry|enter)\b/i.test(s)) && /\d+\.\d+|\d{3,}/.test(s) && !(/\bstop\b/i.test(s) && /\b(?:target|take profit)\b/i.test(s) && FRAME.some(([re]) => re.test(s)) && /\bcancel\w*|\boff\b|invalid/i.test(s))) add('setup', 'Leave setups out: they are written already.');
  const why = WHY.exec(s); if (why && !maybe && MOVE.test(s) && !(OURS.test(why[1]!) && !/\b(?:news|fed|dollar|demand|investors?|traders?|inflation|rates?|war|tariffs?|buyers|sellers|sentiment)\b/i.test(why[1]!))) {
    const c = x.cause, known = c ? words(`${c.why} ${c.source}`) : new Set<string>(), same = [...words(why[1]!)].filter((w) => known.has(w)).length; if (!c || same < 2) add('reason', c ? `The only reported reason is: ${c.why}.` : 'No reason was reported. Say that none was found.');
  }
  return out;
}
/** Sentences, and the lines of a list. Dots inside prices do not end one. */
export const sentences = (t: string): string[] => t.match(/[^\n]*?(?:[.!?](?=\s|$)|\n|$)/g)?.filter((x) => x.length) ?? [];
/** Everything wrong with a whole text. */
export const faultsOf = (text: string, x: Facts) => sentences(text).flatMap((s) => faultsIn(s, x).map((f) => ({ ...f, sentence: s.trim() })));
/** Takes out the lines of a text written by other code that do not fit the facts. */
export const only = (text: string, x: Facts): string => text.split('\n').filter((l) => !faultsIn(l, x).length).join('\n').replace(/\n{3,}/g, '\n\n').trim();

/** Holds back what an AI writes until a sentence is whole and checked. At the first wrong one it stops, and nothing after it is shown. */
export function sentenceGate(x: Facts, out: (t: string) => void, /** What they read already: a sentence that only says it again is left out. */ read = '') {
  const had = words(read), again = (s: string) => { const w = [...words(s)]; return had.size > 0 && w.length > 0 && w.filter((y) => had.has(y)).length / w.length >= 0.75; };
  let wait = '', sent = '', bad: Array<{ kind: Fault; say: string }> = [];
  const pass = (s: string) => { if (bad.length || !s) return; const f = faultsIn(s, x); if (f.length) { bad = f; return; } if (again(s)) return; sent += s; out(s); };
  return { push(t: string) { if (bad.length) return; wait += t; for (;;) { const m = /^[\s\S]*?(?:[.!?](?=\s)|\n)/.exec(wait); if (!m || bad.length) break; wait = wait.slice(m[0].length); pass(m[0]); } }, end() { pass(wait); wait = ''; }, get bad() { return bad; }, get sent() { return sent; } };
}
