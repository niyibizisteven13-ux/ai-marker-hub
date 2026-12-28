import { mkdtempSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Candle } from '@bwenge/engine'; import type { SymbolId } from '@bwenge/data';
import { candidates, causeByRules, cleanCause, createNewsMind, effectOf, expected, isRecap, plainWords, reasonIn, topicOf, usual, type Seen } from './newsMind.js';
import { cleanKinds, createNewsReader } from './newsread.js';
import { createWire, type WireItem } from './wire.js';

const H = 3_600_000, M5 = 300_000, T0 = Date.parse('2026-12-09T12:00:00Z');
/** Quiet candles, then a fall of `drop` percent in the last hour before `end`. */
const bars = (end: number, drop = 0, n = 2000): Candle[] => Array.from({ length: n }, (_, i) => { const left = n - i, base = 60_000 * (1 + 0.0006 * Math.sin(i / 4)), p = base * (1 - (left <= 12 ? (drop / 100) * ((13 - left) / 12) : 0)); return { time: end - left * M5, open: p, high: p, low: p, close: p }; });
const story = (title: string, time: number, tags: string[] = [], id = title): WireItem => ({ id, title, source: 'Reuters', time, url: 'https://example.com/a', tags, level: 2 });
const boot = (o: { stories?: () => WireItem[]; now: () => number; bars: (id: SymbolId) => Candle[]; think?: any; fetcher?: any; ids?: SymbolId[]; file?: string; onMove?: any; reads?: any }) => createNewsMind({ file: o.file ?? join(mkdtempSync(join(tmpdir(), 'mind-')), 'm.json'), ids: o.ids ?? ['BTCUSD'], bars: (id) => ({ c: o.bars(id), ms: M5 }), stories: o.stories ?? (() => []), now: o.now, fetcher: o.fetcher ?? (async () => new Response('<rss></rss>')), ...(o.think ? { think: o.think } : {}), ...(o.onMove ? { onMove: o.onMove } : {}), ...(o.reads ? { reads: o.reads } : {}) });

describe('reading headlines', () => {
  it('knows a report of a move from a reason for one', () => {
    for (const t of ['Bitcoin falls below $60,000 as Nasdaq sinks', 'Gold Slides 4% as Hawkish Fed and Stubborn Inflation Rattle Markets', 'Bitcoin price today: what next?']) expect(isRecap(t)).toBe(true);
    for (const t of ['Trump announces 60% tariffs on Chinese goods', 'Fed cuts rates by 25 basis points', 'Major crypto exchange hacked']) expect(isRecap(t)).toBe(false);
    expect(reasonIn('Gold Slides 4% as Hawkish Fed and Stubborn Inflation Rattle Markets')).toBe('Hawkish Fed and Stubborn Inflation Rattle Markets'); expect(reasonIn('Bitcoin falls on Monday')).toBeNull(); expect(reasonIn('Bitcoin slips')).toBeNull(); expect(reasonIn('Gold falls over 2% as U.S. dollar strengthens after strikes')).toBe('U.S. dollar strengthens after strikes');
    expect(topicOf('Trump announces 60% tariffs on Chinese goods')).toBe('trade'); expect(topicOf('My cat likes gold')).toBeNull();
  });
  it('takes only known kinds from the model, and a company only when the headline names it', () => {
    const r = cleanKinds('1 TARIFFS\n2 RATES_UP JPY\n3 FIRM_GOOD NVDA\n4 BUY_NOW\n5 NOTHING\n9 WAR', ['a tariff', 'Bank of Japan raises rates', 'Some small firm does well', 'x', 'y']);
    expect(r.get(1)!.moves).toEqual([{ id: 'US500', way: 'down' }, { id: 'XAUUSD', way: 'up' }]); expect(r.get(2)!.moves).toEqual([{ id: 'JPY', way: 'up' }]); expect(r.get(3)!.moves).toEqual([]); expect(r.has(4)).toBe(false); expect(r.get(5)!.moves).toEqual([]); expect(r.has(9)).toBe(false); expect(cleanKinds('1 RATES_UP', ['Commission Proposes 911 Fee Hike to Combat Inflation']).get(1)!.moves).toEqual([]);
  });
  it('reads day and night with the free AI, and falls back to the paid one only while somebody reads', async () => {
    let asked = 0, up = true; const list = [story('Trump announces tariffs on steel', T0 - 60_000, ['US500'])]; const r = createNewsReader({ think: async () => { asked++; return '1 TARIFFS'; }, ready: () => up, list: () => list, now: () => T0 });
    await r.step(); expect(asked).toBe(1); expect(r.of(list[0]!.id)!.moves).toHaveLength(2); await r.step(); expect(asked).toBe(1);
    const busy = createNewsReader({ think: async () => { throw new Error('a person is asking'); }, list: () => list, now: () => T0 }); await busy.step(); expect(busy.done(list[0]!.id)).toBeNull(); up = false;
  });
});

describe('what news does', () => {
  const seen = (n: number, size: (i: number) => number): Seen[] => Array.from({ length: n }, (_, i) => ({ topic: 'trade', symbol: 'BTCUSD', at: i, title: '', from: 1, pct: { 60: size(i) }, size: { 60: size(i) } }));
  it('says nothing before 20 cases, and only what is clear after', () => {
    expect(effectOf('trade', 'BTCUSD', seen(19, () => -3)).moves).toBe('learning'); expect(effectOf('trade', 'BTCUSD', seen(19, () => -3)).way).toBeNull();
    const big = effectOf('trade', 'BTCUSD', seen(40, (i) => (i % 5 ? -2.5 : 2))); expect(big).toMatchObject({ moves: 'yes', way: 'down', n: 40 });
    expect(effectOf('trade', 'BTCUSD', seen(40, (i) => (i % 2 ? 1 : -1)))).toMatchObject({ moves: 'no', way: null });
  });
  it('measures the price after a story once, against an ordinary move, and never counts one story from ten papers twice', async () => {
    let t = T0; const items = [story('Trump announces 60% tariffs on China', T0 - 60_000), story('New tariffs on China announced by Trump', T0 - 30_000), story('Bitcoin falls as tariffs bite', T0 - 30_000)], m = boot({ now: () => t, stories: () => items, bars: () => bars(T0 + 30 * M5, 3) });
    await m.tick(); t = T0 + 75 * 60_000; await m.tick(); const e = m.effect('trade', 'BTCUSD'); expect(e.n).toBe(1); expect(m.status()).toMatchObject({ measured: 1, score: null }); expect(m.facts('BTCUSD').fact).toContain('too few to say'); expect(m.facts('BTCUSD', 'do tariffs move bitcoin').say).toContain('I have measured 1 case and need 20');
  });
  it('maps a currency story to its pair', () => { expect(expected('USDJPY', 'hike', [{ id: 'JPY', way: 'up' }])).toBe('down'); expect(expected('EURUSD', 'hike', [{ id: 'USD', way: 'up' }])).toBe('down'); expect(expected('XAUUSD', 'cut', [])).toBe('up'); });
  it('knows an ordinary hour', () => { expect(usual(bars(T0), M5, 60)!).toBeGreaterThan(0.01); expect(usual(bars(T0).slice(-10), M5, 60)).toBeNull(); });
});

describe('why it moved', () => {
  const rss = (items: Array<[string, number]>) => `<rss><channel>${items.map(([t, at]) => `<item><title>${t} - Reuters</title><link>https://news.google.com/x</link><pubDate>${new Date(at).toUTCString()}</pubDate><source url="https://r.com">Reuters</source></item>`).join('')}</channel></rss>`;
  it('notices a big fall, searches the news, and keeps the reason the model picked', async () => {
    const urls: string[] = [], told: any[] = [], m = boot({ now: () => T0, bars: () => bars(T0, 3), onMove: (x: any) => told.push(x), think: async () => '{"n":1,"sure":"likely","why":"Trump announced new tariffs on China."}', fetcher: async (u: string) => { urls.push(u); return new Response(rss([['Bitcoin falls 3% after Trump announces new tariffs on China', T0 + 60_000]])); } });
    await m.tick(); const [x] = m.moves(); expect(x).toMatchObject({ symbol: 'BTCUSD', cause: { why: 'Trump announces new tariffs on China', sure: 'likely', by: 'ai', topic: 'trade' } }); expect(x!.pct).toBeLessThan(-2); expect(told).toHaveLength(1); expect(urls[0]).toContain('Bitcoin'); await m.tick(); expect(m.moves()).toHaveLength(1);
    expect((await m.why('BTCUSD')).fact).toMatch(/likely reason: Trump announces new tariffs/); expect((await m.why('BTCUSD')).say).toMatch(/Likely reason: Trump announces new tariffs on China \(Reuters\)/);
  });
  it('says so when there is no reason, and looks again later', async () => {
    let t = T0, n = 0; const m = boot({ now: () => t, bars: () => bars(t, t === T0 ? 3 : 0), fetcher: async () => { n++; return new Response(rss([['Ten best phones of the year', t]])); } }); await m.tick(); expect(m.moves()[0]!.cause).toBeNull(); expect((await m.why('BTCUSD')).say).toContain('no clear reason'); t = T0 + 26 * 60_000; await m.tick(); expect(m.moves()[0]!.tries).toBeGreaterThanOrEqual(2); expect(n).toBeGreaterThanOrEqual(2);
  });
  it('a coin that falls with Bitcoin needs no story of its own', async () => { const m = boot({ now: () => T0, ids: ['BTCUSD', 'ETHUSD'], bars: () => bars(T0, 3) }); await m.tick(); expect(m.moves().find((x) => x.symbol === 'ETHUSD')!.with).toBe('BTCUSD'); });
  it('a quiet market is left alone', async () => { const m = boot({ now: () => T0, bars: () => bars(T0) }); await m.tick(); expect(m.moves()).toHaveLength(0); });
  it('rests an hour after the search refuses', async () => { let n = 0, t = T0; const m = boot({ now: () => t, bars: () => bars(T0, 3), fetcher: async () => { n++; return new Response('Sorry', { status: 429 }); } }); await m.tick(); await m.lookup('fed chair'); await m.lookup('opec oil'); expect(n).toBe(1); t += H + 1; await m.lookup('opec oil'); expect(n).toBe(2); });
  it('never takes a cause from outside the list, or a number that is not in the headline', () => {
    const c = candidates({ symbol: 'BTCUSD', at: T0, pct: -3 }, [{ title: 'Bitcoin falls as Fed raises rates', source: 'R', time: T0 }]); expect(c).toHaveLength(1);
    expect(cleanCause('{"n":4,"sure":"likely","why":"x"}', c)).toBeUndefined(); expect(cleanCause('no', c)).toBeUndefined(); expect(cleanCause('{"n":0,"sure":"possible","why":""}', c)).toBeNull(); expect(cleanCause('{"n":1,"sure":"likely","why":"The Fed raised rates to 9.75 percent"}', c)!.why).toBe('Fed raises rates');
    expect(causeByRules({ symbol: 'BTCUSD', at: T0, pct: -3 }, [])).toBeNull();
  });
  it('a report about another market is no reason for this one', () => { expect(candidates({ symbol: 'NATGAS', at: T0, pct: -3 }, [{ title: 'Gold falls over 2% as U.S. dollar strengthens', source: 'Kitco', time: T0 }])).toHaveLength(0); expect(candidates({ symbol: 'BTCUSD', at: T0, pct: -3 }, [{ title: 'Gold heads for a dismal end to 2026 amid hawkish Fed outlook, strong US Dollar', source: 'F', time: T0 - 60_000 }])).toHaveLength(0); });
  it('a story from after the move cannot have caused it, nor one that points the other way', () => {
    const m = { symbol: 'BTCUSD', at: T0, pct: -3 }; expect(candidates(m, [{ title: 'Trump announces 60% tariffs on China', source: 'R', time: T0 + H }])).toHaveLength(0); expect(candidates(m, [{ title: 'Bitcoin rises as Fed cuts rates', source: 'R', time: T0 - H }])).toHaveLength(0);
  });
  it('keeps what it learned over a restart', async () => { const file = join(mkdtempSync(join(tmpdir(), 'mind-')), 'm.json'), a = boot({ file, now: () => T0, bars: () => bars(T0, 3) }); await a.tick(); a.save(); expect(boot({ file, now: () => T0, bars: () => bars(T0) }).moves()).toHaveLength(1); });
  it('sends nothing personal to a search', () => { const q = plainWords('fed chair, mail ann@example.com or +250 788 123 456 https://x.y/z about rates and more and more words here'); expect(q).not.toMatch(/ann|788|x\.y/); expect(q.split(' ').length).toBeLessThanOrEqual(8); });
});

describe('the evening review without a large model', () => {
  it('says only what the numbers say', async () => {
    const { collectFacts, reviewByRules } = await import('./review.js'); const quiet = reviewByRules(collectFacts({ day: '2026-12-28', orders: [], runs: [], events: [] })); expect(quiet).toContain('No signal qualified.'); expect(quiet).not.toMatch(/closed|undefined|NaN/); expect(quiet).toContain('Nothing to change');
    const busy = reviewByRules('DAY x\nEngine signals today: 3 (2 buy, 1 sell). Target hit 1, stopped 2, expired 0, still open 0. Net result of the finished ones: -0.50R.\nPaper trades closed today (AI agent): 0.\nAI runs today: 4 (agent 4, chat 0, analyse 0). Plans accepted 0, plans rejected by the risk rules 0, errors 1.\nNo big US events today.'); expect(busy).toContain('1 signal reached the target.'); expect(busy).toContain('2 signals were stopped. The AI failed 1 time.'); expect(busy).toContain('3 finished signals in one day, -0.50R in all, are too few');
  });
});

describe('world news on the wire', () => {
  it('the server reads all of it, people see one story of a kind', async () => {
    const xml = (l: string[]) => `<rss>${l.map((t, i) => `<item><title>${t}</title><link>https://e.com/${i}</link><pubDate>${new Date(T0 - i * 60_000).toUTCString()}</pubDate></item>`).join('')}</rss>`;
    const w = createWire({ now: () => T0, feeds: [{ name: 'Own', url: 'https://a.test/' }, { name: 'World', url: 'https://b.test/', world: true }], fetcher: (async (u: string) => new Response(xml(u.includes('a.test') ? ['Gold steady before the Fed minutes'] : ['US strikes Cuba in a major escalation', 'Trump orders precision strike on Cuba', 'Gold steady before the Fed minutes', 'Celebrity chef opens a diner in Ohio']))) as unknown as typeof fetch }); await w.refresh();
    expect(w.all()).toHaveLength(4); expect(w.list().map((x) => x.title)).toEqual(['Gold steady before the Fed minutes', 'US strikes Cuba in a major escalation'].sort((a, b) => w.all().findIndex((x) => x.title === a) - w.all().findIndex((x) => x.title === b)));
    for (const t of ['US strikes Cuba in a major escalation', 'US Hits Cuba With ‘Precision Strike’ in Dramatic Escalation', 'Trump’s Goals for Strike on Cuba Unclear']) expect(topicOf(t)).toBe('war'); expect(topicOf('Train drivers begin a strike over pay')).toBeNull();
  });
});

describe('what the bot hears', () => {
  it('hears only of fresh news of a kind that was measured often enough', () => {
    const make = (n: number, age: number, size = 3) => { const file = join(mkdtempSync(join(tmpdir(), 'mind-')), 'm.json'), seen: Seen[] = Array.from({ length: n }, (_, i) => ({ topic: 'trade', symbol: 'BTCUSD', at: T0 - (i + 2) * 24 * H, title: `t${i}`, from: 1, pct: { 60: -1 }, size: { 60: -(size + (i % 3) * 0.1) } })); seen.push({ topic: 'trade', symbol: 'BTCUSD', at: T0 - age, title: 'now', from: 1, pct: {}, size: {} }); writeFileSync(file, JSON.stringify({ seen, moves: [], since: 0, read: n })); return boot({ file, now: () => T0, bars: () => bars(T0) }); };
    expect(make(25, 10 * 60_000).fresh('BTCUSD')).toMatchObject({ way: 'down', n: 25 }); expect(make(25, 10 * 60_000).fresh('XAUUSD')).toBeNull(); expect(make(25, 2 * H).fresh('BTCUSD')).toBeNull(); expect(make(12, 10 * 60_000).fresh('BTCUSD')).toBeNull(); expect(make(25, 10 * 60_000, 0.8).fresh('BTCUSD')).toBeNull();
  });
});
