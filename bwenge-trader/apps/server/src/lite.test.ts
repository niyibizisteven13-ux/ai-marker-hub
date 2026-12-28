import { afterAll, describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyRun, type RunState } from '@bwenge/core';
import { createAccess } from './access.js';
import { createAnalyst, unverifiedPrices } from './ai.js';
import { createApp, type AppOptions } from './app.js';
import { createLite, fitTurns, LITE_SYSTEM, loopAt, wordGate, type LiteAsk } from './lite.js';
import { findLessons } from './liteLessons.js';

const servers: Server[] = []; afterAll(() => servers.forEach((s) => s.close()));
/** A model that says these things, one after another, in small pieces. */
const model = (says: string[], o: { hold?: Promise<void>; health?: () => boolean } = {}) => {
  const seen: any[] = []; const f = (async (url: string, init: RequestInit = {}) => {
    if (String(url).endsWith('/health')) return new Response('{}', { status: o.health?.() === false ? 503 : 200 });
    seen.push(JSON.parse(String(init.body))); const text = says[Math.min(seen.length - 1, says.length - 1)]!, enc = new TextEncoder();
    return new Response(new ReadableStream({ async start(c) { try { await o.hold; for (const p of text.match(/[\s\S]{1,3}/g) ?? []) { if (init.signal?.aborted) throw new Error('aborted'); c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`)); } c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 50, completion_tokens: 9 } })}\n\ndata: [DONE]\n\n`)); c.close(); } catch (e) { c.error(e); } } }));
  }) as typeof fetch; return { f, seen };
};
const ask = (x: Partial<LiteAsk> = {}): LiteAsk => ({ user: 'u', question: 'why?', history: [], facts: 'Gold price 2403.70', wrong: (t) => unverifiedPrices(t, new Set(['2403.70'])), ...x });
const up = async (o: Parameters<typeof createLite>[0]) => { const l = createLite(o); await l.check(); return l; };

describe('Lite', () => {
  it('streams whole words, and asks for no thinking', async () => {
    const { f, seen } = model(['Gold is at 2403.70 now.']), l = await up({ url: 'http://x/', fetcher: f }), got: string[] = []; const r = await l.ask(ask({ onText: (t) => got.push(t) }));
    expect(r.text).toBe('Gold is at 2403.70 now.'); expect(got.join('')).toBe(r.text); expect(got.length).toBeGreaterThan(3); expect(got.some((t) => /240$|2403\.$/.test(t))).toBe(false); expect(r.spent).toEqual({ input: 50, output: 9 });
    expect(seen[0]).toMatchObject({ stream: true, max_tokens: 4096, chat_template_kwargs: { enable_thinking: false } }); expect(seen[0].tools).toBeUndefined(); l.stop();
  });
  it('never shows a price nobody gave, and tries once more', async () => {
    const { f, seen } = model(['Buy at 2399.10 today.', 'There is no setup now.']), l = await up({ url: 'http://x', fetcher: f }), got: string[] = [], steps: string[] = []; const r = await l.ask(ask({ onText: (t) => got.push(t), onStep: (s) => steps.push(s) }));
    expect(r.text).toBe('There is no setup now.'); expect(got.join('')).not.toContain('2399'); expect(steps).toEqual(['Checking the prices']); expect(seen[1].messages.at(-1).content).toContain('Do not write 2399.10'); l.stop();
    const again = model(['Price holds. Buy at 2399.10 today.']), k = await up({ url: 'http://x', fetcher: again.f }); expect((await k.ask(ask())).text).toBe('Price holds.'); k.stop();
    const never = model(['2399.10 is the entry.']), m = await up({ url: 'http://x', fetcher: never.f }); await expect(m.ask(ask())).rejects.toMatchObject({ code: 'EMPTY' }); m.stop();
  });
  it('breaks off when it starts to repeat itself', async () => {
    const once = 'Gold is going up on the big picture, so wait for the zone below. ', { f } = model([`First the trend. ${once.repeat(60)}`]), l = await up({ url: 'http://x', fetcher: f }), got: string[] = []; const r = await l.ask(ask({ onText: (t) => got.push(t) }));
    expect(r.text.split('Gold is going up').length - 1).toBe(1); expect(got.join('').length).toBeLessThan(400); expect(loopAt('Entry 1. Stop 2. Target 3. '.repeat(1))).toBe(-1); l.stop();
  });
  it('one at a time, a short line, one question each, and Stop gives the place back', async () => {
    let go = () => {}; const hold = new Promise<void>((ok) => { go = ok; }), { f } = model(['Fine.'], { hold }), l = await up({ url: 'http://x', fetcher: f, slots: 1, line: 1 }), waits: string[] = [], quit = new AbortController();
    const a = l.ask(ask({ user: 'a' })), b = l.ask(ask({ user: 'b', signal: quit.signal, onStep: (s) => waits.push(s) })); await expect(l.ask(ask({ user: 'a' }))).rejects.toMatchObject({ code: 'BUSY' }); await expect(l.ask(ask({ user: 'c' }))).rejects.toMatchObject({ code: 'BUSY' });
    expect(waits).toEqual(['Waiting for a place']); quit.abort(); await expect(b).rejects.toMatchObject({ code: 'STOPPED' }); const c = l.ask(ask({ user: 'c' })); go(); expect((await a).text).toBe('Fine.'); expect((await c).text).toBe('Fine.'); expect(l.view()).toMatchObject({ running: 0, waiting: 0 }); l.stop();
  });
  it('has a fair share a day, and says when the model is silent', async () => {
    const { f } = model(['Fine.']), l = await up({ url: 'http://x', fetcher: f, perDay: 1 }); await l.ask(ask()); await expect(l.ask(ask())).rejects.toMatchObject({ code: 'LIMIT' }); expect((await l.ask(ask({ user: 'other' }))).text).toBe('Fine.'); l.stop();
    const dead = ((url: string, i: RequestInit) => (String(url).endsWith('/health') ? Promise.resolve(new Response('{}')) : new Promise((_, no) => i.signal!.addEventListener('abort', () => no(new Error('x')))))) as unknown as typeof fetch; const k = await up({ url: 'http://x', fetcher: dead, quietMs: 20 }); await expect(k.ask(ask())).rejects.toMatchObject({ code: 'FAILED' }); expect(k.view().running).toBe(0); k.stop();
  });
  it('waits longer while a slow server is still reading, but not once it has begun to write', async () => {
    const slow = (first: number, then: number) => ((url: string, i: RequestInit) => { if (String(url).endsWith('/health')) return Promise.resolve(new Response('{}')); let t: ReturnType<typeof setTimeout>; const e = new TextEncoder(), say = (x: string) => e.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: x } }] })}\n\n`); expect(JSON.parse(String(i.body)).return_progress).toBe(true);
      return Promise.resolve(new Response(new ReadableStream({ start(c) { t = setTimeout(() => { c.enqueue(say('It is ')); t = setTimeout(() => { c.enqueue(say('fine.')); c.close(); }, then); }, first); }, cancel() { clearTimeout(t); } }))); }) as unknown as typeof fetch;
    const a = await up({ url: 'http://x', fetcher: slow(120, 5), quietMs: 40, readMs: 2000 }); expect((await a.ask(ask())).text).toBe('It is fine.'); a.stop(); const b = await up({ url: 'http://x', fetcher: slow(5, 400), quietMs: 40, readMs: 2000 }); await expect(b.ask(ask())).rejects.toMatchObject({ code: 'FAILED' }); b.stop();
  });
  it('remembers as much of the talk as fits, newest first', async () => {
    const talk = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? 'assistant' as const : 'user' as const, text: `${i} ${'word '.repeat(200)}` })), kept = fitTurns(talk, 5000); expect(kept.at(-1)).toBe(talk.at(-1)); expect(kept[0]!.role).toBe('user'); expect(kept.length).toBeGreaterThan(8); expect(kept.length).toBeLessThan(20);
    const { f, seen } = model(['Fine.']), l = await up({ url: 'http://x', fetcher: f }); await l.ask(ask({ history: talk })); expect(JSON.stringify(seen[0].messages).length / 3).toBeLessThan(16_384 - 4096 + 400); expect(seen[0].messages[0].content).toBe(LITE_SYSTEM); l.stop();
  });
  it('puts our own labels in plain words, also when they come in pieces', () => { let got = ''; const g = wordGate(() => [], (t) => { got += t; }); for (const p of ['Wait for a LIVE', ' SIG', 'NAL. FAC', 'TS say THE', ' trend is up.']) g.push(p); g.end(); expect(got).toBe('Wait for a signal. the data say THE trend is up.'); });
  it('Stop frees the place at once, even when fetch forgets the signal', async () => {
    let cancelled = false; const f = (async (u: any) => (String(u).endsWith('/health') ? new Response('ok') : new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"The trend is up. And "}}]}\n\n')); }, cancel() { cancelled = true; } })))) as typeof fetch;
    const l = await up({ url: 'http://x', fetcher: f }), h = new AbortController(), got: string[] = []; const p = l.ask(ask({ signal: h.signal, onText: (t) => { got.push(t); setTimeout(() => h.abort(), 5); } }));
    await expect(p).rejects.toMatchObject({ code: 'STOPPED' }); expect(got.join('')).toContain('trend is up'); expect(cancelled).toBe(true); expect(l.view()).toMatchObject({ running: 0, waiting: 0 }); l.stop();
  });
  it('puts the last answer beside a question that points back to it', async () => { const { f, seen } = model(['Fine.']), l = await up({ url: 'http://x', fetcher: f }), history = [{ role: 'user' as const, text: 'What is ATR?' }, { role: 'assistant' as const, text: 'The usual size of a candle.' }]; await l.ask(ask({ question: 'Explain that more simply', history })); await l.ask(ask({ question: 'Where are the targets?', history })); expect(seen[0].messages.at(-1).content).toContain('YOUR LAST MESSAGE'); expect(seen[1].messages.at(-1).content).not.toContain('YOUR LAST MESSAGE'); l.stop(); });
  it('lets long words and other scripts through', () => { let got = ''; const g = wordGate(() => [], (t) => { got += t; }); g.push('黄金价格现在在上涨趋势中并且需求区域仍然保持有效状态良好'); expect(got).not.toBe(''); g.end(); });
  it('finds the lesson that fits, and none for small talk', () => { expect(findLessons('What does stop loss mean?')[0]).toContain('A stop loss closes'); expect(findLessons('how is RSI used')[0]).toContain('RSI measures'); expect(findLessons('hello there')).toEqual([]); expect(findLessons('What should I buy or sell now?')).toEqual([]); expect(findLessons('Difference between buy stop and buy limit?')[0]).toContain('A buy stop waits'); });
});

const signal = { id: 'gold-1', direction: 'long', status: 'pending', time: 1, entryPrice: 2401.5, stopLoss: 2396.2, invalidationLevel: 2396, takeProfits: [2409.4], riskReward: 1.5, confidence: 71, tags: ['zone'], reasons: ['demand retest'] };
const run = { ...emptyRun('M15'), updatedAt: Date.now(), price: 2403.7, trends: { H1: 'up' }, bias: 'up', rejections: [{ direction: 'short', reason: 'trend is up' }], log: [{ signal }], drawings: [{ type: 'zone', kind: 'demand', low: 2398, high: 2401, from: 1, label: 'D' }] } as unknown as RunState;
const SECRET = 's'.repeat(40);
async function boot(says: string[], o: { house?: boolean; own?: boolean; more?: Partial<AppOptions>; down?: boolean } = {}) {
  const d = mkdtempSync(join(tmpdir(), 'lite-')), m = model(says, { health: () => !o.down }), lite = createLite({ url: 'http://x', fetcher: m.f }); await lite.check(); const billing = { me: async () => ({ plan: 'Free', wallet: 0 }) } as never;
  const fetcher = (async (u: string) => (String(u).endsWith('/models') ? Response.json({ data: [{ id: 'gpt-5.1' }] }) : new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: 'From my key.' }, finish_reason: 'stop' }] })}\n\n`))) as typeof fetch;
  const access = createAccess({ file: join(d, 'a.json'), billing, upgradeUrl: 'https://x.y', fetcher }), house: string[] = [], kept: string[] = [], aiOwn = createAnalyst({ apiKey: 'none', getRun: () => run, person: { profile: () => undefined, remember: (_u, t) => { kept.push(t); return 'KEPT'; }, charts: () => '', talks: () => 'No earlier conversation matches.' } });
  const main = o.house && { ...aiOwn, model: 'm', chat: async () => { house.push('main'); return { answer: 'Main.', unverified: [] }; } };
  const app = createApp({ webRoot: d, sso: { secret: SECRET, allowed: '*', loginUrl: 'https://x.y/z' }, billing: { me: async () => ({ plan: 'Free', wallet: 0 }), check: async () => ({ ok: true }), charge: async () => 1 }, access, aiOwn, lite, ...(main ? { ai: main } : {}), ...o.more } as never);
  const s = createServer((q, r) => void app(q, r)); servers.push(s); await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok)); const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  const body = Buffer.from(JSON.stringify({ u: 'u1', e: 'a@b.co', n: '', x: Date.now() + 60_000, j: 'j' + Math.random() })).toString('base64url'), cookie = ((await fetch(`${base}/sso?t=${body}.${createHmac('sha256', SECRET).update(body).digest('base64url')}`, { redirect: 'manual' })).headers.get('set-cookie') ?? '').split(';')[0]!;
  const post = async (p: string, b: object, accept = 'application/json') => { const r = await fetch(base + p, { method: 'POST', headers: { cookie, accept, 'content-type': 'application/json', 'x-requested-with': 'bwenge' }, body: JSON.stringify(b) }), t = await r.text(); return { status: r.status, text: t, j: (() => { try { return JSON.parse(t); } catch { return null; } })() }; };
  lite.stop(); return { post, get: async (p: string) => (await fetch(base + p, { headers: { cookie } })).json() as any, seen: m.seen, house, kept, access };
}

describe('who Lite answers', () => {
  it('a free person gets the main AI first, then Lite in place of the wall, and is told the truth when they ask for the main one', async () => {
    const { post, house } = await boot(['The trend is up.'], { house: true }); expect((await post('/api/ai/chat', { question: 'why?' })).j.answer).toBe('Main.');
    expect((await post('/api/ai/chat', { question: 'why?' })).j).toMatchObject({ answer: 'The trend is up.', lite: { more: false } }); expect((await post('/api/ai/agent', { question: 'why?' })).j.lite).toBeTruthy(); expect(house).toHaveLength(1);
    expect(await post('/api/ai/chat', { question: 'why?', main: true })).toMatchObject({ status: 402, j: { wall: 'ai' } });
  });
  it('without the model running everything is as before', async () => { const { post, get } = await boot(['x'], { house: true, down: true }); expect((await get('/api/access')).liteReady).toBe(false); await post('/api/ai/chat', { question: 'why?' }); expect(await post('/api/ai/chat', { question: 'why?' })).toMatchObject({ status: 402, j: { wall: 'ai' } }); expect((await post('/api/access/use', { provider: 'lite' })).status).toBe(503); });
  it('a long talk still reaches the main AI when Lite goes down', async () => { const { post } = await boot(['x'], { house: true, down: true }), history = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: 'word '.repeat(400) })); expect((await post('/api/ai/chat', { question: 'why?', history })).j.answer).toBe('Main.'); });
  it('answers where the server has no other AI', async () => { const { post, get } = await boot(['Fine then.']); expect((await get('/api/alerts/status')).ai).toBe(true); expect((await post('/api/ai/chat', { question: 'why?' })).j.answer).toBe('Fine then.'); expect((await post('/api/ai/pine', { ask: 'a script' })).status).toBe(402); });
  it('someone with their own key keeps it, can choose Lite, and can go back for one question', async () => {
    const { post, get } = await boot(['Lite here.']); await post('/api/access/key', { provider: 'openai', key: 'sk-test-0123456789-WXYZ' }); expect((await post('/api/ai/chat', { question: 'why?' })).j.answer).toBe('From my key.');
    expect((await post('/api/access/use', { provider: 'lite' })).j).toMatchObject({ lite: true, limited: false, key: null }); expect((await post('/api/ai/chat', { question: 'why?' })).j).toMatchObject({ answer: 'Lite here.', lite: { more: true } }); expect((await post('/api/ai/chat', { question: 'why?', main: true })).j.answer).toBe('From my key.');
    expect((await post('/api/access/use', { provider: 'openai' })).j).toMatchObject({ lite: false, key: { provider: 'openai', on: true } }); expect((await get('/api/access')).keys).toHaveLength(1);
  });
  it('is never told a signal the person has not opened', async () => {
    const { post, seen, access } = await boot(['There is a signal on the list.']); await post('/api/ai/chat', { question: 'what should I buy or sell now?' }); const told = JSON.stringify(seen[0].messages); expect(told).toContain('has not opened it'); expect(told).not.toMatch(/2401\.50|2396\.20|2409\.40|BUY entry|demand retest/);
    access.openSignal('u1', 'gold-1'); await post('/api/ai/chat', { question: 'what should I buy or sell now?' }); expect(JSON.stringify(seen[1].messages)).toContain('LIVE SIGNAL: BUY entry 2401.50');
  });
  it('streams steps and words, draws the engine’s zones, and keeps a note without the model', async () => {
    const { post, seen, kept } = await boot(['Buyers wait at 2398.00 to 2401.00.']); const r = await post('/api/ai/agent', { question: 'Draw the key levels' }, 'application/x-ndjson'), lines = r.text.trim().split('\n').map((l) => JSON.parse(l));
    expect(lines.filter((l) => l.step).map((l) => l.step)).toEqual(['Read the market', 'Drew 1 zone']); expect(lines.filter((l) => l.text).map((l) => l.text).join('')).toBe('Buyers wait at 2398.00 to 2401.00.'); expect(lines.at(-1).final.drawings).toHaveLength(1); expect(lines.at(-1).final.usage).toBeUndefined();
    expect((await post('/api/ai/chat', { question: 'Remember that I trade only London' })).j.answer).toContain('Kept'); expect(kept).toEqual(['I trade only London']); expect(seen).toHaveLength(1);
  });
  it('needs the page’s own header and a sign-in', async () => { const { post } = await boot(['x']); expect((await post('/api/ai/chat', { question: 'a' })).status).toBe(400); });
});
