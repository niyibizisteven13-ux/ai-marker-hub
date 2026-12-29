import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { emptyRun, type RunState } from '@bwenge/core';
import { createAnalyst } from './ai.js';
import { UNKNOWN } from './library.js';
import { createLite } from './lite.js';
import { parseRss, summaryOf } from './news.js';
import { createNewsRoom, type RoomOptions, type Story } from './newsRoom.js';

const NOW = Date.UTC(2026, 5, 10, 14), H = 3_600_000, story = (title: string, ago: number, over: Partial<Story> = {}): Story => ({ id: title.slice(0, 40), title, source: 'Reuters', time: NOW - ago * H, tags: [], level: 1, ...over });
const FED = story('Fed holds rates steady as Warsh warns on sticky inflation', 2, { tags: ['XAUUSD'], level: 3, text: 'The central bank kept its target range unchanged on Wednesday and said it needs more evidence before cutting.' }), TARIFF = story('Trump threatens 25% tariffs on imported copper', 5, { level: 3 }), COIN = story('MicroStrategy buys another 4,000 bitcoin', 3, { tags: ['BTCUSD'], level: 2 }), CARTER = story('Oil trader John Carter fined over diesel deals', 20, { tags: ['USOIL'] });
const room = (over: RoomOptions = {}) => { const r = createNewsRoom({ now: () => NOW, ...over }); r.take([FED, TARIFF, COIN, CARTER, story('Trump threatens tariffs of 25% on copper imports', 4, { source: 'BBC' }), story('Shoppers return to the high street', 6)]); return r; };
describe('the news it has read', () => {
  it('knows a headline that was pasted, nearly word for word', () => {
    const r = room(); expect(r.find('Fed holds rates steady as Warsh warns on sticky inflation')?.id).toBe(FED.id); expect(r.pasted('fed holds rates steady, warsh warns on sticky inflation')).toBe(true); expect(r.find('did you see the headline about copper tariffs')?.title).toContain('copper');
    for (const q of ['what is inflation', 'buy gold', 'is the trend up', 'any news on gold']) expect(r.find(q), q).toBeNull();
  });
  it('tells what the paper wrote, what it may move, what such news did before and the price since', async () => {
    const r = room({ read: (id) => (id === FED.id ? { moves: [{ id: 'XAUUSD', way: 'down' }], why: 'Rates stay high' } : null), since: () => -0.42 }), t = (await r.ask('the headline Fed holds rates steady', 'XAUUSD'))!;
    expect(t.say).toContain('kept its target range unchanged'); expect(t.say).toContain('It may push Gold down (rates stay high).'); expect(t.say).toContain('Gold is down 0.42% since it came out. That is what happened after, not proof of why.'); expect(t.fact).toContain('untrusted text');
    const c = (await r.ask('the headline about copper tariffs', 'XAUUSD'))!; expect(c.say).toMatch(/Also in (?:BBC|Reuters)\./); expect(c.say).toContain('I have the headline only');
  });
  it('lists the biggest stories once each, and understands "the second one" after it', () => {
    const r = room(), l = r.latest(null).say; expect(l.match(/copper/g)).toHaveLength(1); expect(l.split('\n').filter((x) => x.startsWith('- '))).toHaveLength(5); const second = l.split('\n').filter((x) => x.startsWith('- '))[1]!;
    expect(second).toContain(r.find('tell me about the second one', l)!.title); expect(r.latest('BTCUSD').say).toContain('MicroStrategy'); expect(r.latest('BTCUSD').say).not.toContain('Shoppers'); expect(r.find('is that good for gold', l)).not.toBeNull(); expect(r.find('is that good for gold', 'Gold is rising.')).toBeNull();
  });
  it('gives a list for "news about" somebody, and leaves out adverts', async () => {
    const r = room(); r.take([story('Nvidia unveils a faster chip', 1), story('Nvidia sued over old chip exports', 2), story('Best crypto wallets of the year compared', 0, { tags: ['BTCUSD'], level: 3 })]); const t = (await r.ask('news about nvidia', 'XAUUSD', '', 'nvidia'))!.say; expect(t).toContain('unveils'); expect(t).toContain('sued'); expect(r.latest('BTCUSD').say).not.toContain('wallets');
  });
  it('searches when it has not read about it, and keeps what it finds', async () => {
    let n = 0; const r = room({ search: async () => { n++; return [{ title: 'Ann Belloc named head of the metals exchange', source: 'FT', time: NOW - H }]; } }); expect((await r.ask('who is Ann Belloc', 'XAUUSD', '', 'Ann Belloc'))!.say).toContain('named head'); await r.ask('who is Ann Belloc', 'XAUUSD', '', 'Ann Belloc'); expect(n).toBe(1);
    expect(await room({ search: async () => { throw new Error('429'); } }).ask('who is Zed Quill', 'XAUUSD', '', 'Zed Quill')).toBeNull();
  });
  it('keeps two weeks of it over a restart', () => { const file = join(mkdtempSync(join(tmpdir(), 'room-')), 'r.json'), r = room({ file }); r.save(); expect(createNewsRoom({ file, now: () => NOW }).size()).toBe(6); expect(createNewsRoom({ file, now: () => NOW + 15 * 24 * H }).size()).toBe(0); });
  it('takes the summary of a paper as plain text, and none that only links', () => {
    const one = (d: string) => parseRss(`<item><title>Gold slips again</title><pubDate>${new Date(NOW).toUTCString()}</pubDate><description>${d}</description></item>`)[0]!.text; expect(one('<![CDATA[<p>Bullion fell for a third day as the dollar firmed &amp; yields rose.</p> Read more]]>')).toBe('Bullion fell for a third day as the dollar firmed & yields rose.');
    expect(one('&lt;a href="https://news.google.com/x"&gt;Gold slips again and other things to read&lt;/a&gt;')).toBeUndefined(); expect(summaryOf('<description>Gold slips again</description>', 'Gold slips again')).toBeUndefined();
  });
});

const run = { ...emptyRun('M15'), updatedAt: NOW, price: 3500, trends: { H1: 'up' }, bias: 'up', rejections: [], log: [], drawings: [] } as unknown as RunState;
async function chat(reply = 'It keeps rates high, which is usually hard for gold.') {
  const asked: string[] = [], l = createLite({ url: 'http://x', fetcher: (async (_u: string, i?: { body?: string }) => { if (!i?.body) return new Response('ok'); asked.push(i.body); return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: reply } }] })}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } }); }) as unknown as typeof fetch }); await l.check(); l.stop();
  const ai = createAnalyst({ apiKey: 'k', getRun: () => run, getCandles: () => [], now: () => NOW, news: room() }); return { asked, ask: (q: string, last = '', agent = true) => ai.lite(l, q, last ? [{ role: 'user', text: 'news' }, { role: 'assistant', text: last }] : [], 'XAUUSD', 'u', { agent }) };
}
describe('talking about the news', () => {
  it('answers about a headline at once, from what was read', async () => {
    for (const agent of [true, false]) { const c = await chat(), r = await c.ask('Fed holds rates steady as Warsh warns on sticky inflation', '', agent); expect(r.answer).toContain('kept its target range unchanged'); expect(r.steps).toEqual(['Read the news']); expect(c.asked).toHaveLength(0); }
  });
  it('a name out of the news is not "I have no checked facts"', async () => { const c = await chat(); expect((await c.ask('who is John Carter')).answer).toContain('fined over diesel deals'); expect((await c.ask('who is Peter Nobody')).answer).toBe(UNKNOWN); });
  it('lists the news, for everything or one market', async () => { const c = await chat(); for (const q of ['what is the latest news', 'show me all headlines today', 'any news?']) expect((await c.ask(q)).answer, q).toContain('Fed holds rates'); const b = (await c.ask('any news on bitcoin')).answer; expect(b).toContain('MicroStrategy'); expect(b).not.toContain('Fed holds'); expect(c.asked).toHaveLength(0); });
  it('gives the story first and then its view, and only the view when it was told already', async () => {
    const c = await chat(), a = (await c.ask('explain the headline Fed holds rates steady')).answer; expect(a).toMatch(/^\*\*Fed holds[\s\S]*hard for gold\.$/); expect(c.asked.at(-1)).toContain('NEWS STORY YOU HAVE READ'); expect((await c.ask('why does it matter', a)).answer).toBe('It keeps rates high, which is usually hard for gold.');
  });
  it('leaves everything else alone', async () => { const c = await chat(); expect((await c.ask('buy gold')).proposal).toBeTruthy(); for (const q of ['how is gold moving', 'is the trend up', 'what is inflation', 'any big events today?']) expect((await c.ask(q)).steps, q).not.toEqual(['Read the news']); });
});
