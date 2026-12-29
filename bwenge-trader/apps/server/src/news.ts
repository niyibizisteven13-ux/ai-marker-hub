/** The world's news for gold: the economic calendar (CPI, jobs, Fed) and the latest headlines. Free public feeds, cached, and the app keeps working if they fail. */
export interface CalEvent { time: number; title: string; country: string; impact: 'high' | 'medium' | 'low'; forecast?: string; previous?: string }
export interface Headline { title: string; source: string; time: number; url?: string; /** The feed's own picture for the story. */ pic?: string; /** The paper's own short summary. */ text?: string }

const clean = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/\s+/g, ' ').trim();
const cdata = (s: string) => s.replace(/^<!\[CDATA\[|\]\]>$/g, '');

/** The calendar JSON: [{ title, country, date, impact, forecast, previous }]. Anything unreadable is skipped. */
export function parseCalendar(json: unknown): CalEvent[] {
  if (!Array.isArray(json)) return []; const out: CalEvent[] = [];
  for (const r of json as Array<Record<string, unknown>>) {
    const time = Date.parse(String(r?.date ?? '')), impact = String(r?.impact ?? '').toLowerCase();
    if (!Number.isFinite(time) || typeof r?.title !== 'string' || (impact !== 'high' && impact !== 'medium' && impact !== 'low')) continue;
    out.push({ time, title: clean(r.title).slice(0, 60), country: String(r.country ?? '').slice(0, 4).toUpperCase(), impact, ...(r.forecast ? { forecast: clean(String(r.forecast)).slice(0, 16) } : {}), ...(r.previous ? { previous: clean(String(r.previous)).slice(0, 16) } : {}) });
  }
  return out.sort((a, b) => a.time - b.time);
}
/** The picture a feed gives with a story: the widest one named, else the first in its text. */
function picOf(item: string): string | undefined {
  const tags = [...item.matchAll(/<(?:media:content|media:thumbnail|enclosure)\s[^>]*>/gi)].map((m) => m[0]).filter((t) => !/(?:type|medium)\s*=\s*["'](?:video|audio)/i.test(t)).map((t) => ({ url: /url\s*=\s*["']([^"']+)/i.exec(t)?.[1], w: Number(/width\s*=\s*["'](\d+)/i.exec(t)?.[1] ?? 0) })).filter((x) => x.url).sort((a, b) => (a.w > 1400 ? 1 : 0) - (b.w > 1400 ? 1 : 0) || b.w - a.w);
  const u = tags[0]?.url ?? /<img[^>]+src\s*=\s*["'](https:[^"']+)/i.exec(item.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"'))?.[1]; return u && /^https:\/\//.test(u) && u.length < 1000 ? u.replace(/&amp;/g, '&') : undefined;
}
/** Headlines from an RSS feed. Text only: tags are removed and the length is capped, because headlines are untrusted. */
/** A paper's own summary of a story: plain words, short, and nothing when it only repeats the title. */
export function summaryOf(item: string, title: string): string | undefined {
  const raw = /<description>([\s\S]*?)<\/description>/.exec(item)?.[1]; if (!raw || /news\.google\.com/.test(raw)) return undefined;
  const t = clean(clean(cdata(raw.trim())).replace(/&nbsp;|&#160;/g, ' ').replace(/&#x?[\da-f]+;/gi, "'")).replace(/\s*(?:continue reading|read more|the post .* appeared first on).*$/i, '').trim(), low = title.toLowerCase();
  if (t.length < 40 || t.toLowerCase() === low) return undefined; return t.length > 480 ? `${t.slice(0, 478).replace(/\s\S*$/, '')}…` : t;
}
export function parseRss(xml: string, max = 12): Headline[] {
  const out: Headline[] = [];
  for (const m of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/g)) {
    const item = m[1]!, title = /<title>([\s\S]*?)<\/title>/.exec(item)?.[1], date = /<pubDate>([\s\S]*?)<\/pubDate>/.exec(item)?.[1], src = /<source[^>]*>([\s\S]*?)<\/source>/.exec(item)?.[1], link = /<link>([\s\S]*?)<\/link>/.exec(item)?.[1];
    const time = Date.parse(date ?? ''); if (!title || !Number.isFinite(time)) continue;
    let t = clean(cdata(title)); const source = clean(cdata(src ?? '')); if (source && t.endsWith(` - ${source}`)) t = t.slice(0, -(source.length + 3));
    out.push({ title: t.slice(0, 180), source: source.slice(0, 30), time, ...(link ? { url: clean(cdata(link.trim())) } : {}), ...((p) => (p ? { pic: p } : {}))(picOf(item)), ...((s) => (s ? { text: s } : {}))(summaryOf(item, t)) });
  }
  return out.sort((a, b) => b.time - a.time).slice(0, max);
}
/** Events that move gold: US data and Fed (USD), high impact. */
export const goldEvents = (events: CalEvent[], currencies: string[] = ['USD']) => events.filter((e) => currencies.includes(e.country) && e.impact === 'high');

export interface NewsOptions { fetcher?: typeof fetch; now?: () => number; log?: (m: string) => void; calendarUrls?: string[]; rssUrl?: string; everyMs?: number }
export function createNews(o: NewsOptions = {}) {
  const f = o.fetcher ?? fetch, now = o.now ?? Date.now, log = o.log ?? (() => {}), every = o.everyMs ?? 3_600_000;
  const cals = o.calendarUrls ?? ['https://nfs.faireconomy.media/ff_calendar_thisweek.json', 'https://nfs.faireconomy.media/ff_calendar_nextweek.json'];
  const rss = o.rssUrl ?? 'https://news.google.com/rss/search?q=gold+price+OR+XAUUSD+OR+Federal+Reserve+OR+inflation+when:2d&hl=en-US&gl=US&ceid=US:en';
  let events: CalEvent[] = [], headlines: Headline[] = [], at = 0, state: 'idle' | 'ok' | 'failed' = 'idle'; let loading: Promise<void> | null = null;
  const get = async (url: string) => { const r = await f(url, { signal: AbortSignal.timeout(10_000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; BwengeTrader/1.0)' } }); if (!r.ok) throw new Error(`${r.status}`); return r; };
  const refresh = async () => {
    if (loading) return loading;
    loading = (async () => {
      let okAny = false;
      const evs: CalEvent[] = []; for (const u of cals) { try { evs.push(...parseCalendar(await (await get(u)).json())); okAny = true; } catch (e) { log(`news: calendar ${new URL(u).pathname} failed (${(e as Error).message})`); } }
      if (evs.length) events = [...new Map(evs.map((e) => [`${e.time}|${e.title}|${e.country}`, e])).values()].sort((a, b) => a.time - b.time);
      try { const h = parseRss(await (await get(rss)).text()); if (h.length) headlines = h; okAny = true; } catch (e) { log(`news: headlines failed (${(e as Error).message})`); }
      at = now(); state = okAny ? 'ok' : 'failed'; log(`news: ${events.length} calendar events, ${headlines.length} headlines`);
    })().finally(() => { loading = null; }); return loading;
  };
  return {
    refresh, events: () => events, headlines: () => headlines,
    /** Reloads when the data is older than the refresh interval (never blocks the caller). */
    touch() { if (!loading && now() - at > every) void refresh(); },
    status: () => ({ state, at, events: events.length, headlines: headlines.length }),
    /** Upcoming high-impact US events within `hours`, soonest first. */
    upcoming(hours = 48, from = now(), currencies?: string[]) { return goldEvents(events, currencies).filter((e) => e.time >= from - 15 * 60_000 && e.time <= from + hours * 3_600_000); },
    /** The event happening within `minutes` of `t`, if any (used to block planning right before or after big news). */
    near(t = now(), minutes = 30, currencies?: string[]) { return goldEvents(events, currencies).find((e) => Math.abs(e.time - t) <= minutes * 60_000) ?? null; },
  };
}
export type News = ReturnType<typeof createNews>;
