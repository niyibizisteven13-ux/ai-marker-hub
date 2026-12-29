import { createHash } from 'node:crypto';
import { tagNews } from '@bwenge/data';
import { parseRss } from './news.js';
import { THEMES } from './radar.js';

/** One headline on the news wire. `level` 3 is news that usually moves prices at once. */
export interface WireItem { id: string; title: string; source: string; time: number; url: string | null; tags: string[]; level: 1 | 2 | 3; /** A picture may be had for it. */ pic?: boolean; /** From a world feed. */ world?: boolean; /** The paper's own short summary. */ text?: string }
export interface WireFeed { name: string; url: string; /** Politics and the world: read for its effect on prices, and shown only as the newest story of its kind. */ world?: boolean }
const google = (q: string) => `https://news.google.com/rss/search?q=${encodeURIComponent(`${q} when:1d`)}&hl=en-US&gl=US&ceid=US:en`;
/** Public feeds, asked in turn. One that fails or changes is skipped; the others go on. */
export const WIRE_FEEDS: WireFeed[] = [
  { name: 'Federal Reserve', url: 'https://www.federalreserve.gov/feeds/press_monetary.xml' }, { name: 'ECB', url: 'https://www.ecb.europa.eu/rss/press.html' },
  { name: 'FXStreet', url: 'https://www.fxstreet.com/rss/news' }, { name: 'investingLive', url: 'https://investinglive.com/feed/news' }, { name: 'CNBC', url: 'https://www.cnbc.com/id/20910258/device/rss/rss.html' },
  { name: 'MarketWatch', url: 'https://feeds.content.dowjones.io/public/rss/mw_realtimeheadlines' }, { name: 'CoinDesk', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/' }, { name: 'Cointelegraph', url: 'https://cointelegraph.com/rss' },
  { name: 'BBC', url: 'https://feeds.bbci.co.uk/news/business/rss.xml' }, { name: 'The Guardian', url: 'https://www.theguardian.com/uk/business/rss' }, { name: 'Yahoo Finance', url: 'https://finance.yahoo.com/news/rssindex' }, { name: 'BBC', world: true, url: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
  { name: '', url: google('forex OR "central bank" OR "interest rates" OR gold') }, { name: '', url: google('Apple OR Nvidia OR Tesla OR Microsoft OR Amazon stock') },
  { name: '', world: true, url: google('Trump tariffs OR Trump sanctions OR Trump Fed OR Trump oil OR Trump strike') }, { name: '', world: true, url: google('OPEC OR airstrike OR ceasefire OR sanctions OR inflation') }, { name: '', world: true, url: google('bitcoin OR crypto') },
];
const MAX = 1_200, APART = 3 * 3_600_000, KEEP_MS = 48 * 3_600_000;
const key = (title: string) => createHash('sha1').update(title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 90)).digest('hex').slice(0, 12);
const web = (u: unknown): string | null => { try { const x = new URL(String(u)); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null; } catch { return null; } };
export const levelOf = (title: string): WireItem['level'] => (/\b(breaking|emergency|surprise|unexpected(?:ly)?|halts? trading|rate decision)\b/i.test(title) ? 3 : (Math.max(1, ...THEMES.filter((t) => t.re.test(title)).map((t) => t.impact)) as WireItem['level']));

export interface WireOptions { feeds?: WireFeed[]; fetcher?: typeof fetch; now?: () => number; log?: (m: string) => void; everyMs?: number }
/** The news wire: many public feeds read about once a minute, merged, tied to the markets they name, newest first. */
export function createWire(o: WireOptions = {}) {
  const f = o.fetcher ?? fetch, now = o.now ?? Date.now, log = o.log ?? (() => {}), every = o.everyMs ?? 60_000, feeds = o.feeds ?? WIRE_FEEDS, items = new Map<string, WireItem>(), pics = new Map<string, string>();
  const etag = new Map<string, string>(), rest = new Map<string, number>(); let at = 0, loading: Promise<void> | null = null, working = 0;
  const add = (title: string, source: string, time: number, url: unknown, pic?: string, world?: boolean, text?: string) => {
    const t = title.trim(); if (t.length < 12 || !Number.isFinite(time) || time > now() + 10 * 60_000 || time < now() - KEEP_MS) return; const id = key(t); const had = items.get(id); if (had) { if (had.world && !world) delete had.world; return; } const page = web(url); if (pic) pics.set(id, pic);
    items.set(id, { id, title: t.slice(0, 180), source: source.slice(0, 30) || 'News', time: Math.min(time, now()), url: page, tags: tagNews(t), level: levelOf(t), ...(pic || (page && !/^https?:\/\/news\.google\./.test(page)) ? { pic: true } : {}), ...(world ? { world } : {}), ...(text ? { text } : {}) });
  };
  const one = async (feed: WireFeed) => {
    if ((rest.get(feed.url) ?? 0) > now()) return false;
    try {
      const tag = etag.get(feed.url), r = await f(feed.url, { signal: AbortSignal.timeout(10_000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; Fidxtrade/1.0)', accept: 'application/rss+xml, application/xml, text/xml', ...(tag ? { 'if-none-match': tag } : {}) } });
      if (r.status === 304) return true; if (!r.ok) throw new Error(String(r.status)); const e = r.headers?.get?.('etag'); if (e) etag.set(feed.url, e);
      for (const h of parseRss(await r.text(), feed.world ? 100 : 40)) add(h.title, h.source || feed.name, h.time, h.url, h.pic, feed.world, h.text); return true;
    } catch (e) { rest.set(feed.url, now() + 10 * 60_000); log(`wire: ${feed.name || new URL(feed.url).hostname} failed (${(e as Error).message}); trying again in 10 minutes`); return false; }
  };
  const refresh = () => loading ?? (loading = (async () => {
    working = (await Promise.all([...feeds.map(one)])).filter(Boolean).length; at = now();
    for (const [id, x] of items) if (x.time < now() - KEEP_MS) items.delete(id); if (items.size > MAX) for (const x of [...items.values()].sort((a, b) => b.time - a.time).slice(MAX)) items.delete(x.id); for (const id of pics.keys()) if (!items.has(id)) pics.delete(id);
  })().finally(() => { loading = null; }));
  return {
    refresh, touch() { if (!loading && now() - at >= every) void refresh(); },
    /** For people. Ten papers tell the same world story, so one of a kind is shown every three hours, and only a kind that moves markets. */
    list: (limit = 120): WireItem[] => { const last = new Map<string, number>(); return [...items.values()].sort((a, b) => b.time - a.time).filter((x) => { if (!x.world) return true; const k = THEMES.find((t) => t.impact > 1 && t.re.test(x.title))?.id; if (!k || (last.get(k) ?? Infinity) - x.time < APART) return false; last.set(k, x.time); return true; }).slice(0, limit); },
    /** Everything, for the server's own reading. */
    all: (): WireItem[] => [...items.values()].sort((a, b) => b.time - a.time),
    status: () => ({ at, feeds: working }),
    /** Where a story's picture may be: the feed's own, or the story's page. */
    source: (id: string): { pic?: string; page?: string } | null => { const x = items.get(id); return x ? { ...(pics.has(id) ? { pic: pics.get(id)! } : {}), ...(x.pic && x.url ? { page: x.url } : {}) } : null; },
  };
}
export type Wire = ReturnType<typeof createWire>;
