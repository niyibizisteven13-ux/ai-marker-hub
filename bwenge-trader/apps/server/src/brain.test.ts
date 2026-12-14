import { describe, expect, it } from 'vitest';
import type { Candle, CandleSet } from '@bwenge/engine';
import { createNews, goldEvents, parseCalendar, parseRss } from './news.js';
import { buildBrief, weekStartOf } from './brief.js';
import { buildEdge } from './edge.js';
import { computeBacktest } from './backtester.js';
import { buildAllTimeframes, generateSyntheticGold } from '@bwenge/data';

const CAL = [{ title: 'Core CPI m/m', country: 'USD', date: '2026-12-10T08:30:00-05:00', impact: 'High', forecast: '0.3%', previous: '0.2%' }, { title: 'Bank Holiday', country: 'JPY', date: '2026-12-10T00:00:00-05:00', impact: 'Low' }, { title: 'Federal Funds Rate', country: 'USD', date: '2026-12-09T14:00:00-05:00', impact: 'High' }, { title: 'bad', country: 'USD', date: 'nonsense', impact: 'High' }, { title: 'Retail', country: 'EUR', date: '2026-12-11T10:00:00Z', impact: 'High' }];
const RSS = `<?xml version="1.0"?><rss><channel><item><title><![CDATA[Gold edges up as dollar slips - Reuters]]></title><pubDate>Wed, 09 Dec 2026 09:00:00 GMT</pubDate><source url="x">Reuters</source></item><item><title>Fed &amp; markets: <b>hold</b> expected - Bloomberg</title><pubDate>Wed, 09 Dec 2026 10:30:00 GMT</pubDate><source url="y">Bloomberg</source></item><item><title>no date</title></item></channel></rss>`;

describe('news and calendar', () => {
  it('reads the calendar (time zones, impact), skips junk, and picks the events that move gold', () => {
    const e = parseCalendar(CAL); expect(e).toHaveLength(4); expect(e[0]!.title).toBe('Federal Funds Rate'); expect(new Date(e.find((x) => x.title === 'Core CPI m/m')!.time).toISOString()).toBe('2026-12-10T13:30:00.000Z');
    expect(goldEvents(e).map((x) => x.title)).toEqual(['Federal Funds Rate', 'Core CPI m/m']); expect(parseCalendar('x')).toEqual([]);
  });
  it('reads headlines as plain text, newest first, without tags or the source suffix', () => {
    const h = parseRss(RSS); expect(h.map((x) => x.title)).toEqual(['Fed & markets: hold expected', 'Gold edges up as dollar slips']); expect(h[0]!.source).toBe('Bloomberg'); expect(h[0]!.title).not.toContain('<');
  });
  it('loads both feeds, keeps working when one fails, and finds news near a time', async () => {
    const f = (async (u: string) => (u.includes('rss') ? new Response(RSS) : u.includes('next') ? new Response('nope', { status: 429 }) : new Response(JSON.stringify(CAL)))) as unknown as typeof fetch;
    const n = createNews({ fetcher: f, now: () => Date.parse('2026-12-09T12:00:00Z'), calendarUrls: ['https://x/this', 'https://x/next'], rssUrl: 'https://x/rss' }); await n.refresh();
    expect(n.status()).toMatchObject({ state: 'ok', events: 4, headlines: 2 }); expect(n.upcoming(48).map((e) => e.title)).toEqual(['Federal Funds Rate', 'Core CPI m/m']);
    expect(n.near(Date.parse('2026-12-10T13:20:00Z'))?.title).toBe('Core CPI m/m'); expect(n.near(Date.parse('2026-12-10T16:00:00Z'))).toBeNull();
    const down = createNews({ fetcher: (async () => { throw new Error('offline'); }) as unknown as typeof fetch, calendarUrls: ['https://x/a'], rssUrl: 'https://x/r' }); await down.refresh(); expect(down.status().state).toBe('failed'); expect(down.events()).toEqual([]);
  });
});
describe('weekly brief', () => {
  it('finds the start of the market week (Sunday 23:00 UTC)', () => { expect(new Date(weekStartOf(Date.parse('2026-12-12T13:00:00Z'))).toISOString()).toBe('2026-12-06T23:00:00.000Z'); expect(new Date(weekStartOf(Date.parse('2026-12-13T23:30:00Z'))).toISOString()).toBe('2026-12-13T23:00:00.000Z'); expect(new Date(weekStartOf(Date.parse('2026-12-13T12:00:00Z'))).toISOString()).toBe('2026-12-06T23:00:00.000Z'); });
  it('starts the bitcoin week on Monday 00:00 UTC, since bitcoin never closes', () => {
    expect(new Date(weekStartOf(Date.parse('2026-12-13T12:00:00Z'), true)).toISOString()).toBe('2026-12-07T00:00:00.000Z'); // Sunday belongs to the week that began Monday
    expect(new Date(weekStartOf(Date.parse('2026-12-14T00:00:00Z'), true)).toISOString()).toBe('2026-12-14T00:00:00.000Z'); expect(new Date(weekStartOf(Date.parse('2026-12-16T09:00:00Z'), true)).toISOString()).toBe('2026-12-14T00:00:00.000Z');
  });
  it('builds a bitcoin brief from bitcoin candles, with no weekend gap', () => {
    const NOW = Date.parse('2026-12-16T10:00:00Z'), WS = weekStartOf(NOW, true); const h1: Candle[] = [];
    for (let t = WS - 7 * 86_400_000; t < NOW; t += 3_600_000) { const base = t < WS ? 48_000 : 48_500; h1.push({ time: t, open: base, high: base + 200, low: base - 200, close: base + 50 }); }
    const d1: Candle[] = Array.from({ length: 30 }, (_, i) => ({ time: NOW - (30 - i) * 86_400_000, open: 48_000, high: 48_800, low: 47_400, close: 48_300 }));
    const b = buildBrief({ H1: h1, D1: d1 } as CandleSet, { D1: 'up' }, parseCalendar(CAL), NOW, { symbol: 'BTCUSD', name: 'Bitcoin', always: true });
    expect(b.symbol).toBe('BTCUSD'); expect(b.weekStart).toBe(WS); expect(b.weekOpen).toBe(48_500); expect(b.gap).toBeNull(); expect(b.priorWeek).toMatchObject({ high: 48_200, low: 47_800 }); expect(b.text).toMatch(/^BITCOIN WEEK from 12-14 00:00 UTC/); expect(b.text).not.toContain('gap');
  });
  it('reports last week, the gap, key levels and the big events, from real candles only', () => {
    const NOW = Date.parse('2026-12-09T10:00:00Z'), WS = weekStartOf(NOW); const h1: Candle[] = [];
    for (let t = WS - 7 * 86_400_000; t < NOW; t += 3_600_000) { const base = t < WS ? 2400 : 2420; h1.push({ time: t, open: base, high: base + 5, low: base - 5, close: base + 1 }); }
    const d1: Candle[] = Array.from({ length: 30 }, (_, i) => ({ time: NOW - (30 - i) * 86_400_000, open: 2400, high: 2410, low: 2390, close: 2405 }));
    const b = buildBrief({ H1: h1, D1: d1, M15: [{ time: NOW - 900_000, open: 2421, high: 2422, low: 2420, close: 2421.5 }] } as CandleSet, { D1: 'up', H1: 'up' }, parseCalendar(CAL), NOW);
    expect(b.priorWeek).toMatchObject({ high: 2405, low: 2395, close: 2401 }); expect(b.weekOpen).toBe(2420); expect(b.gap).toBe(19); expect(b.dailyAtr).toBeCloseTo(20, 0); expect(b.price).toBe(2421.5);
    expect(b.levels.map((l) => l.label)).toContain('Last week high'); expect(b.events.map((e) => e.title)).toEqual(['Federal Funds Rate', 'Core CPI m/m']); expect(b.text).toContain('gap +19'); expect(b.text).toContain('Core CPI');
  });
});
describe('edge table (what worked)', () => {
  it('judges only buckets with 30+ trades and calls the rest unproven', () => {
    const m15 = buildAllTimeframes(generateSyntheticGold({ days: 200, seed: 5 }), 'M5').M15!; const s = computeBacktest(m15, { days: 180, strategies: 'both', exit: 'managed' }); const e = buildEdge(s, 1);
    expect(Object.keys(s.byBucket).length).toBeGreaterThan(2); expect(e.items.every((i) => i.verdict === (i.trades >= 30 ? i.verdict : 'unproven'))).toBe(true); expect(e.items.filter((i) => !i.reliable).every((i) => i.verdict === 'unproven')).toBe(true);
    expect(e.text).toContain('EDGE TABLE'); expect(e.items[0]!.avgR).toBeGreaterThanOrEqual(e.items[e.items.length - 1]!.avgR);
  });
});

import { createServer, type Server } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp } from './app.js';
import { Scanner } from './scanner.js';
import { JsonStore } from './store.js';
describe('brief route and the store', () => {
  it('serves the brain snapshot only to signed-in people', async () => {
    const web = mkdtempSync(join(tmpdir(), 'brw-')); const asked: string[] = []; const brain = { snapshot: (sym = 'XAUUSD') => ({ ...(asked.push(sym) ? {} : {}), brief: undefined, edge: undefined, news: { state: 'ok', upcoming: parseCalendar(CAL).slice(0, 1), headlines: [] } }) };
    const app = createApp({ webRoot: web, brain, login: { user: 't', password: 'pw-pw-pw' } }); const s: Server = createServer((q, r) => void app(q, r)); await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok)); const b = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
    expect((await fetch(`${b}/api/brief`)).status).toBe(401); const ok = await fetch(`${b}/login`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'password=pw-pw-pw' });
    const c = { Cookie: (ok.headers.get('set-cookie') ?? '').split(';')[0]! };
    const j = (await (await fetch(`${b}/api/brief`, { headers: c })).json()) as { news: { upcoming: Array<{ title: string }> } }; expect(j.news.upcoming[0]!.title).toBe('Federal Funds Rate'); expect(asked).toEqual(['XAUUSD']);
    expect((await fetch(`${b}/api/brief?symbol=BTCUSD`, { headers: c })).status).toBe(200); expect(asked).toEqual(['XAUUSD', 'BTCUSD']); expect((await fetch(`${b}/api/brief?symbol=DOGE`, { headers: c })).status).toBe(400); s.close();
  });
  it('patch keeps what other jobs saved (the brief survives a scanner save)', () => {
    const st = new JsonStore(join(mkdtempSync(join(tmpdir(), 'bst-')), 's.json')); const old = st.load(); st.patch({ brief: { weekStart: 1, builtAt: 1, text: 'hi' } as never }); st.save({ ...st.load(), outbox: [] }); expect(st.load().brief?.text).toBe('hi'); expect(old).not.toBe(st.load());
    expect(new JsonStore((st as unknown as { file: string }).file).load().brief?.text).toBe('hi'); void Scanner;
  });
});
