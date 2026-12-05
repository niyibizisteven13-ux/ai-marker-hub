/**
 * Provider-independent web search.
 *
 * Providers (pick with IFA_SEARCH_PROVIDER, or the first configured of searxng, brave, tavily):
 *  - SearXNG  : self-hosted meta search, free, no key. SEARXNG_URL=http://127.0.0.1:8888 (JSON output must be enabled in its settings).
 *  - Brave    : BRAVE_SEARCH_API_KEY (paid plan or free allowance, chosen by the operator).
 *  - Tavily   : TAVILY_API_KEY (paid plan or free allowance, chosen by the operator).
 * Nothing is purchased or enabled by this code: with no provider configured the capability is simply NOT CONFIGURED.
 *
 * The request and response shapes below follow each provider's public documentation and are exercised against local mock servers in
 * tests; they have not been run against the live services from this repository.
 */
import { assertAllowedUrl, FetchBlockedError } from './safeFetch.js';
import { canonicalUrl, classifyDomain, domainAllowed, domainPolicy, hostOf, type DomainPolicy } from './domains.js';

export type Freshness = 'day' | 'week' | 'month' | 'year';
export interface SearchOptions { count?: number; freshness?: Freshness; news?: boolean; language?: 'en' | 'fr' | 'rw'; signal?: AbortSignal }
export interface SearchHit { title: string; url: string; snippet: string; publishedAt?: string; provider: string }
export interface SearchProvider { readonly id: 'searxng' | 'brave' | 'tavily'; search(query: string, opts: SearchOptions): Promise<SearchHit[]> }

export type SearchErrorCode = 'NOT_CONFIGURED' | 'AUTH' | 'RATE_LIMITED' | 'UNAVAILABLE' | 'BAD_RESPONSE';
export class SearchError extends Error { constructor(public code: SearchErrorCode, message: string) { super(message); } }

const MAX_RESPONSE = 1_000_000;
const strip = (s: unknown, max: number) => (typeof s === 'string' ? s : '').replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_m, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' } as Record<string, string>)[e]).replace(/[\u0000-\u001f\u007f​-‏‪-‮]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const isoDate = (v: unknown): string | undefined => { if (typeof v !== 'string' && typeof v !== 'number') return undefined; const d = new Date(v as any); return Number.isNaN(d.getTime()) || d.getFullYear() < 1990 || d.getTime() > Date.now() + 86_400_000 ? undefined : d.toISOString(); };

async function getJson(url: string, init: RequestInit, signal?: AbortSignal): Promise<any> {
  const timeout = AbortSignal.timeout(Number(process.env.IFA_SEARCH_TIMEOUT_MS) || 8000);
  let res: Response;
  try { res = await fetch(url, { ...init, redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout }); }
  catch (e) { if (signal?.aborted) throw e; throw new SearchError('UNAVAILABLE', 'The search service could not be reached.'); }
  if (res.status === 401 || res.status === 403) throw new SearchError('AUTH', 'The search service rejected its credentials.');
  if (res.status === 429) throw new SearchError('RATE_LIMITED', 'The search service is rate limiting requests.');
  if (!res.ok) throw new SearchError('UNAVAILABLE', `The search service answered with status ${res.status}.`);
  const text = await res.text();
  if (text.length > MAX_RESPONSE) throw new SearchError('BAD_RESPONSE', 'The search response was too large.');
  try { return JSON.parse(text); } catch { throw new SearchError('BAD_RESPONSE', 'The search service returned something unreadable.'); }
}
const hit = (provider: string, title: unknown, url: unknown, snippet: unknown, published?: unknown): SearchHit | null => {
  const u = typeof url === 'string' ? url.trim() : ''; const t = strip(title, 200);
  if (!t || !u) return null;
  try { assertAllowedUrl(u); } catch (e) { if (e instanceof FetchBlockedError) return null; throw e; }   // never offer a private or non-web address
  return { provider, title: t, url: u, snippet: strip(snippet, 600), publishedAt: isoDate(published) };
};

export class SearxngProvider implements SearchProvider {
  readonly id = 'searxng' as const;
  constructor(private base: string) {}
  async search(q: string, o: SearchOptions) {
    const u = new URL('/search', this.base);
    u.searchParams.set('q', q); u.searchParams.set('format', 'json'); u.searchParams.set('categories', o.news ? 'news' : 'general'); u.searchParams.set('safesearch', '1');
    if (o.freshness) u.searchParams.set('time_range', o.freshness); if (o.language) u.searchParams.set('language', o.language);
    const data = await getJson(u.toString(), { headers: { Accept: 'application/json' } }, o.signal);
    if (!Array.isArray(data?.results)) throw new SearchError('BAD_RESPONSE', 'The search service returned an unexpected shape.');
    return data.results.slice(0, o.count ?? 8).map((r: any) => hit(this.id, r.title, r.url, r.content, r.publishedDate)).filter(Boolean) as SearchHit[];
  }
}
export class BraveProvider implements SearchProvider {
  readonly id = 'brave' as const;
  constructor(private key: string, private endpoint = 'https://api.search.brave.com/res/v1/web/search') {}
  async search(q: string, o: SearchOptions) {
    const u = new URL(this.endpoint); u.searchParams.set('q', q); u.searchParams.set('count', String(Math.min(o.count ?? 8, 20))); u.searchParams.set('safesearch', 'moderate');
    const fresh = { day: 'pd', week: 'pw', month: 'pm', year: 'py' } as const; if (o.freshness) u.searchParams.set('freshness', fresh[o.freshness]); if (o.language) u.searchParams.set('search_lang', o.language);
    const data = await getJson(u.toString(), { headers: { Accept: 'application/json', 'X-Subscription-Token': this.key } }, o.signal);
    const rows = data?.web?.results; if (!Array.isArray(rows)) { if (data && !data.web) return []; throw new SearchError('BAD_RESPONSE', 'The search service returned an unexpected shape.'); }
    return rows.map((r: any) => hit(this.id, r.title, r.url, r.description, r.page_age)).filter(Boolean) as SearchHit[];
  }
}
export class TavilyProvider implements SearchProvider {
  readonly id = 'tavily' as const;
  constructor(private key: string, private endpoint = 'https://api.tavily.com/search') {}
  async search(q: string, o: SearchOptions) {
    const body = { query: q, max_results: Math.min(o.count ?? 8, 20), topic: o.news ? 'news' : 'general', search_depth: 'basic', include_answer: false, ...(o.freshness ? { time_range: o.freshness } : {}) };
    const data = await getJson(this.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.key}` }, body: JSON.stringify(body) }, o.signal);
    if (!Array.isArray(data?.results)) throw new SearchError('BAD_RESPONSE', 'The search service returned an unexpected shape.');
    return data.results.map((r: any) => hit(this.id, r.title, r.url, r.content, r.published_date)).filter(Boolean) as SearchHit[];
  }
}

/** The configured provider, or null. IFA_SEARCH_PROVIDER picks one explicitly. */
export function providerFromEnv(env: Record<string, string | undefined> = process.env): SearchProvider | null {
  const searx = () => { const raw = env.SEARXNG_URL?.trim(); if (!raw) return null; try { const u = new URL(raw); return /^https?:$/.test(u.protocol) && !u.username && !u.password ? new SearxngProvider(u.origin + u.pathname.replace(/\/$/, '')) : null; } catch { return null; } };
  const brave = () => (env.BRAVE_SEARCH_API_KEY?.trim() ? new BraveProvider(env.BRAVE_SEARCH_API_KEY.trim()) : null);
  const tavily = () => (env.TAVILY_API_KEY?.trim() ? new TavilyProvider(env.TAVILY_API_KEY.trim()) : null);
  const by = { searxng: searx, brave, tavily } as const; const want = env.IFA_SEARCH_PROVIDER?.trim().toLowerCase() as keyof typeof by | undefined;
  if (want) return by[want]?.() ?? null;
  return searx() ?? brave() ?? tavily();
}

export interface RankedHit extends SearchHit { host: string; kind: string; kindLabel: string; score: number; queries: number }
const normTitle = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const terms = (q: string) => Array.from(new Set(q.toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]{3,}/gu) ?? []));

/** Merge hits from several queries (reciprocal rank), drop duplicates and blocked domains, prefer primary and fresh sources, spread across sites. */
export function rankHits(perQuery: SearchHit[][], query: string, opts: { news?: boolean; policy?: DomainPolicy; limit?: number; now?: number } = {}): RankedHit[] {
  const policy = opts.policy ?? domainPolicy(); const now = opts.now ?? Date.now(); const qTerms = terms(query);
  const merged = new Map<string, RankedHit>();
  for (const hits of perQuery) hits.forEach((h, rank) => {
    const host = hostOf(h.url); if (!host || !domainAllowed(host, policy)) return;
    const key = canonicalUrl(h.url); const ind = classifyDomain(host, policy.trusted);
    const prior = merged.get(key);
    const rr = 1 / (60 + rank);
    if (prior) { prior.score += rr; prior.queries++; if (!prior.snippet && h.snippet) prior.snippet = h.snippet; return; }
    merged.set(key, { ...h, host, kind: ind.kind, kindLabel: ind.label, score: rr, queries: 1 });
  });
  const out: RankedHit[] = [];
  for (const h of merged.values()) {
    const age = h.publishedAt ? (now - Date.parse(h.publishedAt)) / 86_400_000 : null;
    let s = h.score * 60;                                                                           // 1.0 for a first-place hit
    s += { official: 0.3, academic: 0.25, news: opts.news ? 0.25 : 0.15, reference: 0.1, unrated: 0 }[h.kind as 'official'] ?? 0;
    if (age !== null && opts.news) s += age <= 2 ? 0.35 : age <= 7 ? 0.25 : age <= 30 ? 0.1 : 0;
    s += Math.min(0.2, qTerms.filter((t) => normTitle(h.title).includes(t)).length * 0.05);
    h.score = s; out.push(h);
  }
  out.sort((a, b) => b.score - a.score);
  const seenTitle = new Set<string>(); const perHost = new Map<string, number>(); const final: RankedHit[] = [];
  for (const h of out) {
    const nt = normTitle(h.title); if (seenTitle.has(nt)) continue;                                 // the same story syndicated on another site
    if ((perHost.get(h.host) ?? 0) >= 2) continue;                                                  // at most two results per site
    seenTitle.add(nt); perHost.set(h.host, (perHost.get(h.host) ?? 0) + 1); final.push(h);
    if (final.length >= (opts.limit ?? 8)) break;
  }
  return final;
}

interface CacheEntry { at: number; hits: SearchHit[] }
/** Searches, with a small in-memory cache of PUBLIC results (keyed by query only, never by person) and a rolling health record. */
export class SearchService {
  private cache = new Map<string, CacheEntry>();
  private outcomes: Array<{ at: number; ok: boolean; code?: SearchErrorCode }> = [];
  constructor(private provider: SearchProvider | null, private ttlMs = 600_000, private maxEntries = 200) {}
  get providerId() { return this.provider?.id ?? null; }
  health() {
    const recent = this.outcomes.filter((o) => Date.now() - o.at < 15 * 60_000);
    const failed = recent.filter((o) => !o.ok);
    return { requests: recent.length, failures: failed.length, lastErrorCode: failed.at(-1)?.code ?? null, status: !this.provider ? 'NOT_CONFIGURED' as const : recent.length >= 3 && failed.length === recent.length ? 'FAILED' as const : failed.length > 0 && failed.length * 2 >= recent.length ? 'DEGRADED' as const : 'AVAILABLE' as const };
  }
  private async one(q: string, o: SearchOptions): Promise<SearchHit[]> {
    if (!this.provider) throw new SearchError('NOT_CONFIGURED', 'Web search is not configured.');
    const key = `${this.provider.id}|${o.freshness ?? ''}|${o.news ? 'n' : ''}|${o.language ?? ''}|${q.toLowerCase().replace(/\s+/g, ' ').trim()}`;
    const hit = this.cache.get(key); const ttl = o.news ? Math.min(this.ttlMs, 180_000) : this.ttlMs;
    if (hit && Date.now() - hit.at < ttl) { this.cache.delete(key); this.cache.set(key, hit); return hit.hits; }
    try {
      const hits = await this.provider.search(q, o);
      this.outcomes.push({ at: Date.now(), ok: true }); if (this.outcomes.length > 50) this.outcomes.shift();
      this.cache.set(key, { at: Date.now(), hits }); if (this.cache.size > this.maxEntries) this.cache.delete(this.cache.keys().next().value as string);
      return hits;
    } catch (e) {
      this.outcomes.push({ at: Date.now(), ok: false, code: e instanceof SearchError ? e.code : 'UNAVAILABLE' }); if (this.outcomes.length > 50) this.outcomes.shift();
      throw e;
    }
  }
  /** Runs up to three queries side by side. One failing query does not lose the others; all failing reports the first error. */
  async search(queries: string[], o: SearchOptions & { limit?: number } = {}): Promise<RankedHit[]> {
    const qs = Array.from(new Set(queries.map((q) => q.trim()).filter(Boolean))).slice(0, 3);
    if (!qs.length) return [];
    const settled = await Promise.allSettled(qs.map((q) => this.one(q, o)));
    const ok = settled.filter((s): s is PromiseFulfilledResult<SearchHit[]> => s.status === 'fulfilled').map((s) => s.value);
    if (!ok.length) throw (settled[0] as PromiseRejectedResult).reason;
    return rankHits(ok, qs[0], { news: o.news, limit: o.limit });
  }
}
