/**
 * Deterministic request routing for IFA. No model call: it is a handful of regular expressions, so ordinary chat pays microseconds
 * and a 4B model is never asked to decide whether it should search.
 *
 * It answers "what kind of work does this message need?" so that only that work is done:
 *   direct      an ordinary conversational answer from the local model (the default; the fast path)
 *   web_search  the answer depends on current or external facts: search the web, read sources, cite them
 *   datetime    the current date or time: answered exactly from the clock, no model
 *   calculate   a plain arithmetic expression: answered exactly, no model
 *   documents   the person attached files: the document tools, not web search
 *   research    a multi-source research request: web search now, a longer workflow when Deep Research exists
 *   code        code help: the local model, never the web unless asking for something current
 *
 * Kinyarwanda cues are limited to words the authors are confident about and need review by a native speaker; French and English are fuller.
 */
import { ifaArithmeticExpression } from '../../ai/router/ifaPerformance.js';
import type { Freshness } from '../web/search.js';

export type IntentKind = 'direct' | 'web_search' | 'datetime' | 'calculate' | 'documents' | 'research' | 'code';
export interface RoutedIntent {
  kind: IntentKind;
  /** Short machine-readable reasons, for logs and tests. */
  reasons: string[];
  freshness?: Freshness;
  news?: boolean;
  /** Search queries (at most two; three for research). */
  queries: string[];
  /** Addresses the person pasted, to be read directly. */
  urls: string[];
  /** The arithmetic expression for `calculate`. */
  expression?: string;
}
export interface RouteContext { hasFiles?: boolean; explicitSearch?: boolean; now?: Date }

const GREETING = /^\s*(hi|hello|hey|hola|good\s+(morning|afternoon|evening|night)|thanks?(\s+you)?|thank\s+you|ok(ay)?|bye|goodbye|muraho|mwaramutse|mwiriwe|murakoze|murabeho|bonjour|bonsoir|salut|merci|au\s+revoir)\b[\s!.?,]*$/i;
const DATETIME = [
  /\bwhat(?:'s| is)?\s+(?:the\s+)?(?:current\s+)?(?:time|date|day)\b(?!\s+(?:zone|complexity|of\s+(?:the\s+)?(?:war|revolution|genocide)))/i,
  /\bwhat\s+time\s+is\s+it\b/i, /\bwhat\s+day\s+is\s+(?:it|today)\b/i, /\btoday(?:'s)?\s+date\b/i, /\bcurrent\s+(?:time|date)\b/i, /\bwhat(?:'s| is)\s+today\b/i,
  /\bquelle\s+(?:est\s+la\s+date|heure\s+est[\s-]il|date\s+sommes[\s-]nous)\b/i, /\bquel\s+jour\s+(?:sommes[\s-]nous|est[\s-]on)\b/i, /\bla\s+date\s+d'aujourd'hui\b/i,
  /\bni\s+saa\s+ngahe\b/i, /\bni\s+uwuhe\s+munsi\b/i, /\bitariki\s+y'uyu\s+munsi\b/i,
];
const FRESH_DAY = /\b(today|tonight|right\s+now|at\s+the\s+moment|breaking|live|aujourd'hui|ce\s+soir|maintenant|en\s+ce\s+moment|uyu\s+munsi|ubu\b)/i;
const FRESH_WEEK = /\b(this\s+week|past\s+week|last\s+few\s+days|yesterday|cette\s+semaine|hier|iki\s+cyumweru)\b/i;
const FRESH_MONTH = /\b(latest|newest|recent(?:ly)?|this\s+month|just\s+(?:announced|released)|up[\s-]to[\s-]date|what'?s\s+new|derni(?:er|ère|ers|ères)|récent(?:e|s)?|nouveau|ce\s+mois|vuba\s+aha)\b/i;
const FRESH_YEAR = /\b(this\s+year|cette\s+année|uyu\s+mwaka|20(?:2[5-9]|3\d))\b/i;
const NEWSY = /\b(news|headlines?|trending|breaking|what\s+happened|who\s+won|actualit[ée]s?|nouvelles|informations?\s+sur\s+l'actualité|amakuru)\b/i;
const LIVE_TOPICS = /\b(weather|forecast|temperature\s+in|exchange\s+rate|currency\s+rate|stock\s+price|share\s+price|price\s+of|prices?\s+(?:of|for|in)|cost\s+of\s+living|fuel\s+price|score|scores|fixtures?|standings|election\s+results?|météo|météorologique|taux\s+de\s+change|cours\s+de|prix\s+(?:de|du|des)|ikirere|ibiciro|igiciro|ivunjisha)\b/i;
const OFFICEHOLDER = /\bwho\s+(?:is|are)\s+(?:the\s+)?(?:current\s+|new\s+|present\s+)?(?:president|prime\s+minister|ceo|governor|mayor|minister|secretary[\s-]general|head)\b|\bqui\s+est\s+(?:le|la)\s+(?:actuel|actuelle|nouveau|nouvelle)?\s*(?:président|premier\s+ministre|ministre|pdg|maire)\b|\bni\s+nde\s+(?:perezida|minisitiri)\b/i;
const EXPLICIT_LOOKUP = /\b(search\s+(?:for|the\s+(?:web|internet)|online|google)|look\s+(?:it|this|that)?\s*up|google\s+(?:it|this)|find\s+(?:me\s+)?(?:sources?|articles?|information\s+(?:on|about)|out)|with\s+(?:sources|citations|references|links)|cite\s+(?:your\s+)?sources|browse\s+the\s+web|recherche[rz]?\s+(?:sur\s+)?(?:le\s+web|internet|en\s+ligne)|cherche[rz]?\s+(?:sur\s+)?(?:internet|le\s+web)|avec\s+(?:des\s+)?sources|shakisha(?:\s+kuri\s+interineti)?)\b/i;
const RESEARCH = /\b(deep\s+research|research\s+(?:and\s+)?(?:report|\w+\s+\w+)|do\s+(?:some\s+)?research|comprehensive\s+(?:report|review|overview)|literature\s+review|compare\s+(?:at\s+least|the\s+top|several)|survey\s+of|(?:top|best)\s+\d+\s+\w+|\d+\s+universities|rapport\s+de\s+recherche|recherche\s+approfondie)\b/i;
const EXPLAIN = /^\s*(explain|define|describe|what\s+(?:is|are|does)\s+(?:an?\s+|the\s+)?\w+(?:\s+\w+){0,3}\??|how\s+(?:does|do)\s+\w+|why\s+(?:is|are|do|does)|tell\s+me\s+about|summari[sz]e|translate|write\s+(?:me\s+)?(?:an?\s+)?(?:poem|story|essay|email|letter)|expliqu(?:e|ez)|qu'est[\s-]ce\s+que|sobanura)\b/i;
const HISTORICAL = /\b(history\s+of|in\s+(?:1[0-9]{3}|20(?:0\d|1\d|2[0-4]))\b|who\s+was|when\s+did|how\s+did\s+\w+\s+(?:start|begin|end)|histoire\s+de|qui\s+était)\b/i;
const CODE = /(```|\b(?:write|fix|debug|refactor|explain)\s+(?:this\s+|the\s+|my\s+)?(?:code|function|script|program|class|query|regex|bug)\b|\b(?:python|javascript|typescript|java|c\+\+|sql|html|css|bash)\s+(?:code|function|script|snippet|program)\b|\bstack\s*trace\b|\btraceback\b)/i;
const VERSIONED = /\b(latest|newest|current)\s+(?:stable\s+)?(?:version|release)\b/i;
const URL_RE = /https?:\/\/[^\s<>"')]+/gi;

const POLITE = /\b(please|kindly|can\s+you|could\s+you|would\s+you|tell\s+me|i\s+(?:want|need)\s+to\s+know|i'?d\s+like\s+to\s+know|do\s+you\s+know|s'il\s+(?:vous|te)\s+pla[iî]t|peux[\s-]tu|pouvez[\s-]vous|dis[\s-]moi|mbwira|nyamuneka)\b/gi;
const LOOKUP_WORDS = /\b(search\s+(?:for|the\s+(?:web|internet))|look\s+up|google|find\s+(?:me\s+)?|on\s+the\s+(?:web|internet)|online|with\s+(?:sources|citations|links)|cherche[rz]?|recherche[rz]?|shakisha)\b/gi;

export function makeQueries(text: string, opts: { now?: Date; news?: boolean; fresh?: boolean; max?: number } = {}): string[] {
  const year = (opts.now ?? new Date()).getUTCFullYear();
  const core = text.replace(URL_RE, ' ').replace(POLITE, ' ').replace(LOOKUP_WORDS, ' ').replace(/[?!]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!core) return [];
  const queries = [core];
  if (opts.fresh && !/\b20\d\d\b/.test(core)) queries.push(`${core} ${year}`);
  else if (opts.news && !/\bnews\b/i.test(core)) queries.push(`${core} news`);
  return Array.from(new Set(queries)).slice(0, opts.max ?? 2);
}

export function routeIntent(text: string, ctx: RouteContext = {}): RoutedIntent {
  const t = (text ?? '').trim();
  const urls = Array.from(new Set(t.match(URL_RE) ?? [])).slice(0, 2).map((u) => u.replace(/[.,;:!?]+$/, ''));
  const base = (kind: IntentKind, reasons: string[], extra: Partial<RoutedIntent> = {}): RoutedIntent => ({ kind, reasons, queries: [], urls, ...extra });
  if (!t) return base('direct', ['empty']);
  if (ctx.hasFiles) return base('documents', ['has_files']);

  const fresh: Freshness | undefined = FRESH_DAY.test(t) ? 'day' : FRESH_WEEK.test(t) ? 'week' : FRESH_MONTH.test(t) ? 'month' : FRESH_YEAR.test(t) ? 'year' : undefined;
  const news = NEWSY.test(t);
  const web = (reasons: string[], extra: Partial<RoutedIntent> = {}): RoutedIntent => {
    const kind: IntentKind = RESEARCH.test(t) ? 'research' : 'web_search';
    return base(kind, reasons, { freshness: fresh, news, queries: makeQueries(t, { now: ctx.now, news, fresh: Boolean(fresh), max: kind === 'research' ? 3 : 2 }), ...extra });
  };

  if (ctx.explicitSearch) return web(['explicit_search']);
  if (GREETING.test(t)) return base('direct', ['greeting']);
  if (DATETIME.some((r) => r.test(t)) && t.length < 80) return base('datetime', ['datetime']);
  const expression = ifaArithmeticExpression(t);
  if (expression !== null) return base('calculate', ['arithmetic'], { expression });
  if (urls.length && /\b(read|summari[sz]e|what\s+does|what'?s\s+in|check|open|lis|résume|soma)\b/i.test(t)) return web(['url_to_read']);
  if (CODE.test(t) && !VERSIONED.test(t)) return base('code', ['code']);

  const reasons: string[] = [];
  if (EXPLICIT_LOOKUP.test(t)) reasons.push('explicit_lookup');
  if (RESEARCH.test(t)) reasons.push('research_request');
  if (OFFICEHOLDER.test(t)) reasons.push('officeholder');
  if (LIVE_TOPICS.test(t)) reasons.push('live_topic');
  if (news) reasons.push('news');
  if (fresh) reasons.push(`fresh_${fresh}`);
  if (VERSIONED.test(t)) reasons.push('latest_version');
  const strong = reasons.some((r) => ['explicit_lookup', 'research_request', 'officeholder', 'live_topic', 'news', 'latest_version'].includes(r)) || reasons.some((r) => r === 'fresh_day' || r === 'fresh_week');
  // Freshness words alone ("latest", "this year", a year) only count when the message is asking about the world, not explaining a concept or recalling history.
  const asksAboutWorld = reasons.some((r) => /^fresh_(month|year)$/.test(r)) && !EXPLAIN.test(t) && !HISTORICAL.test(t);
  if (strong && !(EXPLAIN.test(t) && !reasons.some((r) => ['explicit_lookup', 'research_request', 'live_topic', 'news', 'latest_version', 'officeholder', 'fresh_day', 'fresh_week'].includes(r)))) return web(reasons);
  if (asksAboutWorld) return web(reasons);
  return base('direct', ['conversation']);
}
