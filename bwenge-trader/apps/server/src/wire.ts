import { createHash } from 'node:crypto';
import { tagNews } from '@bwenge/data';
import { parseRss } from './news.js';
import { THEMES } from './radar.js';

/** One headline on the news wire. `level` 3 is news that usually moves prices at once. */
export interface WireItem { id: string; title: string; source: string; time: number; url: string | null; tags: string[]; level: 1 | 2 | 3 }
export interface WireFeed { name: string; url: string }
const google = (q: string) => `https://news.google.com/rss/search?q=${encodeURIComponent(`${q} when:1d`)}&hl=en-US&gl=US&ceid=US:en`;
/** Public feeds, asked in turn. One that fails or changes is skipped; the others go on. */
export const WIRE_FEEDS: WireFeed[] = [
  { name: 'Federal Reserve', url: 'https://www.federalreserve.gov/feeds/press_monetary.xml' }, { name: 'ECB', url: 'https://www.ecb.europa.eu/rss/press.html' },
  { name: 'FXStreet', url: 'https://www.fxstreet.com/rss/news' }, { name: 'investingLive', url: 'https://investinglive.com/feed/news' }, { name: 'CNBC', url: 'https://www.cnbc.com/id/20910258/device/rss/rss.html' },
  { name: 'MarketWatch', url: 'https://feeds.content.dowjones.io/public/rss/mw_realtimeheadlines' }, { name: 'CoinDesk', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/' }, { name: 'Cointelegraph', url: 'https://cointelegraph.com/rss' },
  { name: '', url: google('forex OR "central bank" OR "interest rates" OR gold') }, { name: '', url: google('Apple OR Nvidia OR Tesla OR Microsoft OR Amazon stock') },
];
const MAX = 300, KEEP_MS = 48 * 3_600_000;
const key = (title: string) => createHash('sha1').update(title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 90)).digest('hex').slice(0, 12);
const web = (u: unknown): string | null => { try { const x = new URL(String(u)); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null; } catch { return null; } };
export const levelOf = (title: string): WireItem['level'] => (/\b(breaking|emergency|surprise|unexpected(?:ly)?|halts? trading|rate decision)\b/i.test(title) ? 3 : (Math.max(1, ...THEMES.filter((t) => t.re.test(title)).map((t) => t.impact)) as WireItem['level']));

export interface WireOptions { feeds?: WireFeed[]; finnhubKey?: string; fetcher?: typeof fetch; now?: () => number; log?: (m: string) => void; everyMs?: number }
/** The news wire: many public feeds read about once a minute (Finnhub's too, with a key), merged, tied to the markets they name, newest first. */
export function createWire(o: WireOptions = {}) {
  const f = o.fetcher ?? fetch, now = o.now ?? Date.now, log = o.log ?? (() => {}), every = o.everyMs ?? 60_000, feeds = o.feeds ?? WIRE_FEEDS, items = new Map<string, WireItem>();
  const etag = new Map<string, string>(), rest = new Map<string, number>(); let at = 0, loading: Promise<void> | null = null, working = 0;
  const add = (title: string, source: string, time: number, url: unknown) => {
    const t = title.trim(); if (t.length < 12 || !Number.isFinite(time) || time > now() + 10 * 60_000 || time < now() - KEEP_MS) return; const id = key(t); if (items.has(id)) return;
    items.set(id, { id, title: t.slice(0, 180), source: source.slice(0, 30) || 'News', time: Math.min(time, now()), url: web(url), tags: tagNews(t), level: levelOf(t) });
  };
  const one = async (feed: WireFeed) => {
    if ((rest.get(feed.url) ?? 0) > now()) return false;
    try {
      const tag = etag.get(feed.url), r = await f(feed.url, { signal: AbortSignal.timeout(10_000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; Fidxtrade/1.0)', accept: 'application/rss+xml, application/xml, text/xml', ...(tag ? { 'if-none-match': tag } : {}) } });
      if (r.status === 304) return true; if (!r.ok) throw new Error(String(r.status)); const e = r.headers?.get?.('etag'); if (e) etag.set(feed.url, e);
      for (const h of parseRss(await r.text(), 40)) add(h.title, h.source || feed.name, h.time, h.url); return true;
    } catch (e) { rest.set(feed.url, now() + 10 * 60_000); log(`wire: ${feed.name || new URL(feed.url).hostname} failed (${(e as Error).message}); trying again in 10 minutes`); return false; }
  };
  const finnhub = async () => {
    if (!o.finnhubKey) return false; let ok = false;
    for (const cat of ['general', 'forex', 'crypto']) try { const r = await f(`https://finnhub.io/api/v1/news?category=${cat}&token=${encodeURIComponent(o.finnhubKey)}`, { signal: AbortSignal.timeout(10_000) }); const j = r.ok ? ((await r.json()) as unknown) : null; if (Array.isArray(j)) { ok = true; for (const x of j as Array<Record<string, unknown>>) add(String(x.headline ?? ''), String(x.source ?? ''), Number(x.datetime) * 1000, x.url); } } catch { /* the other feeds go on */ }
    return ok;
  };
  const refresh = () => loading ?? (loading = (async () => {
    working = (await Promise.all([...feeds.map(one), finnhub()])).filter(Boolean).length; at = now();
    for (const [id, x] of items) if (x.time < now() - KEEP_MS) items.delete(id); if (items.size > MAX) for (const x of [...items.values()].sort((a, b) => b.time - a.time).slice(MAX)) items.delete(x.id);
  })().finally(() => { loading = null; }));
  return {
    refresh, touch() { if (!loading && now() - at >= every) void refresh(); },
    list: (limit = 120): WireItem[] => [...items.values()].sort((a, b) => b.time - a.time).slice(0, limit),
    status: () => ({ at, feeds: working }),
  };
}
export type Wire = ReturnType<typeof createWire>;
