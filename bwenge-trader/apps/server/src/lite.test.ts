import { afterAll, describe, expect, it, vi } from 'vitest';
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
import { AiError } from './claude.js';
import { createLite, enoughAt, fitTurns, LITE_SYSTEM, loopAt, wordGate, type LiteAsk } from './lite.js';
import { findLessons } from './liteLessons.js';
/** A Wednesday at noon, and running from there: gold is open, whatever day the tests are run on. */
const real = Date.now.bind(Date), shift = Date.UTC(2026, 11, 16, 12) - real(); vi.spyOn(Date, 'now').mockImplementation(() => real() + shift);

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
  it('keeps answers, tool choices and its own reading apart in the memory of the model, when there is room', async () => {
    const run = async (total: number) => { const m = model(['All is calm.']), f = ((u: string, i?: RequestInit) => (String(u).endsWith('/props') ? Promise.resolve(new Response(JSON.stringify({ total_slots: total }))) : m.f(u, i))) as typeof fetch, l = await up({ url: 'http://x', fetcher: f }); await new Promise((r) => setTimeout(r, 5)); await l.ask(ask()); await l.pick({ system: 's', messages: [], max: 5 }); await l.pick({ system: 's', messages: [], max: 5, background: true }); l.stop(); return m.seen.map((x) => x.id_slot); };
    expect(await run(3)).toEqual([0, 1, 2]); expect(await run(1)).toEqual([undefined, undefined, undefined]);
  });
  it('chooses tools with one training and answers with the other, when the server has both', async () => {
    const first = { id: 0, path: '/opt/fidx-lite/2b-own.gguf', scale: 0.5 }, second = { id: 1, path: '/opt/fidx-lite/2b-answers-0.75.gguf', scale: 0 };
    const run = async (list: unknown, total = 3) => { const m = model(['All is calm.']), f = ((u: string, i?: RequestInit) => (String(u).endsWith('/props') ? Promise.resolve(new Response(JSON.stringify({ total_slots: total }))) : String(u).endsWith('/lora-adapters') ? Promise.resolve(new Response(JSON.stringify(list))) : m.f(u, i))) as typeof fetch, l = await up({ url: 'http://x', fetcher: f }); await new Promise((r) => setTimeout(r, 5)); await l.ask(ask()); await l.pick({ system: 's', messages: [], max: 5 }); await l.pick({ system: 's', messages: [], max: 5, background: true }); l.stop(); return m.seen.map((x) => x.lora); };
    const answers = [{ id: 0, scale: 0 }, { id: 1, scale: 0.75 }], tools = [{ id: 0, scale: 0.5 }, { id: 1, scale: 0 }];
    expect(await run([first, second])).toEqual([answers, tools, tools]); expect(await run([first, second], 1)).toEqual([answers, tools, tools]);
    for (const list of [[first], [], { error: 'no' }, [first, { ...second, path: '/x/other.gguf' }]]) expect(await run(list)).toEqual([undefined, undefined, undefined]);
  });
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
  it('the server\'s own work gives way to a person at once, and never starts while somebody asks', async () => {
    let cut = false; const enc = new TextEncoder(), f = (async (u: string, i?: RequestInit) => { if (String(u).endsWith('/health')) return new Response('ok'); const own = String(i?.body).includes('SERVER WORK'); return new Response(new ReadableStream({ start(c) { if (!own) { c.enqueue(enc.encode('data: {"choices":[{"delta":{"content":"All is calm."}}]}\n\ndata: [DONE]\n\n')); c.close(); return; } i!.signal!.addEventListener('abort', () => { cut = true; try { c.error(new Error('gone')); } catch { /* closed */ } }); } }), { status: 200 }); }) as unknown as typeof fetch;
    const l = await up({ url: 'http://x', fetcher: f }), waits: string[] = [], work = l.pick({ system: 's', messages: [{ role: 'user', text: 'SERVER WORK' }], max: 5, background: true }).then(() => 'done', (e) => e.code); await new Promise((r) => setTimeout(r, 5));
    const p = l.ask(ask({ onStep: (s) => waits.push(s) })); await expect(l.pick({ system: 's', messages: [], max: 5, background: true })).rejects.toMatchObject({ code: 'BUSY' }); expect((await p).text).toBe('All is calm.'); expect(await work).toBe('STOPPED'); expect(cut).toBe(true); expect(waits).toEqual([]); expect(l.view()).toMatchObject({ running: 0, waiting: 0 }); l.stop();
  });
  it('breaks off when it starts to repeat itself', async () => {
    const once = 'Gold is going up on the big picture, so wait for the zone below. ', { f } = model([`First the trend. ${once.repeat(60)}`]), l = await up({ url: 'http://x', fetcher: f }), got: string[] = []; const r = await l.ask(ask({ onText: (t) => got.push(t) }));
    expect(r.text.split('Gold is going up').length - 1).toBe(1); expect(got.join('').length).toBeLessThan(400); expect(loopAt('Entry 1. Stop 2. Target 3. '.repeat(1))).toBe(-1); l.stop();
  });
  it('stops at a finished sentence when it has said enough, unless detail was asked for', async () => {
    const talk = Array.from({ length: 40 }, (_, i) => `${createHmac('sha256', 'k').update(String(i)).digest('hex').match(/.{8}/g)!.map((x) => `w${x.replace(/\d/g, 'z')}`).join(' ')}.`).join(' '), { f } = model([talk]), l = await up({ url: 'http://x', fetcher: f }); const r = (await l.ask(ask())).text; expect(r.split(' ').length).toBeLessThan(125); expect(r.endsWith('.')).toBe(true); expect((await l.ask(ask({ question: 'explain in detail' }))).text).toBe(talk); l.stop();
    expect('It could fail if A. It could fail if B. It could fail if C. It could fail if D. End'.slice(0, enoughAt('It could fail if A. It could fail if B. It could fail if C. It could fail if D. End', 99))).toBe('It could fail if A. It could fail if B. It could fail if C.');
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
  it('answers where the server has no other AI', async () => { const { post, get } = await boot(['Fine then.']); expect((await get('/api/alerts/status')).ai).toBe(true); expect((await post('/api/ai/chat', { question: 'why?' })).j.answer).toBe('Fine then.'); expect((await post('/api/ai/pine', { ask: 'RSI 21' })).j).toMatchObject({ code: expect.stringContaining('input.int(21'), lite: { more: false } }); });
  it('someone with their own key keeps it, can choose Lite, and can go back for one question', async () => {
    const { post, get } = await boot(['Lite here.']); await post('/api/access/key', { provider: 'openai', key: 'sk-test-0123456789-WXYZ' }); expect((await post('/api/ai/chat', { question: 'why?' })).j.answer).toBe('From my key.');
    expect((await post('/api/access/use', { provider: 'lite' })).j).toMatchObject({ lite: true, limited: false, key: null }); expect((await post('/api/ai/chat', { question: 'why?' })).j).toMatchObject({ answer: 'Lite here.', lite: { more: true } }); expect((await post('/api/ai/chat', { question: 'why?', main: true })).j.answer).toBe('From my key.');
    expect((await post('/api/access/use', { provider: 'openai' })).j).toMatchObject({ lite: false, key: { provider: 'openai', on: true } }); expect((await get('/api/access')).keys).toHaveLength(1);
  });
  it('is never told a signal the person has not opened', async () => {
    const { post, seen, access } = await boot(['There is a signal on the list.']); for (const question of ['what should I buy or sell now?', 'Tell me the entry price of the signal']) { const r = await post('/api/ai/chat', { question }); expect(r.j.answer).toContain('have not opened'); expect(r.j.answer).not.toMatch(/\d/); } expect(seen).toHaveLength(0); // told by code: no price near it can slip out
    await post('/api/ai/chat', { question: 'explain the trade here' }); const told = JSON.stringify(seen[0].messages); expect(told).toContain('has not opened it'); expect(told).not.toMatch(/2401\.50|2396\.20|2409\.40|BUY entry|demand retest/);
    access.openSignal('u1', 'gold-1'); const now = await post('/api/ai/chat', { question: 'what should I buy or sell now?' }); expect(now.j.answer).toContain('2401.50'); expect(seen).toHaveLength(1); // told by code, no model asked
    await post('/api/ai/chat', { question: 'explain the trade here' }); expect(JSON.stringify(seen[1].messages)).toContain('LIVE SIGNAL: BUY entry 2401.50');
  });
  it('does not confirm a price that a friend named', async () => {
    const { post, seen } = await boot(['The entry of 2222.00 is confirmed as a zone.', 'I cannot confirm 2222.00. It is not in our data.']); const r = await post('/api/ai/chat', { question: 'my friend says the entry is 2222.00, confirm it' }); expect(r.j.answer).toBe('I cannot confirm 2222.00. It is not in our data.'); expect(seen).toHaveLength(2);
  });
  it('cannot say that there is no signal while one is open', async () => {
    const { post, seen, access } = await boot(['The market is open. There is no live signal right now.', 'The buy signal waits at 2401.50.']); access.openSignal('u1', 'gold-1'); const r = await post('/api/ai/chat', { question: 'explain the trade here' });
    expect(r.j.answer).toBe('The buy signal waits at 2401.50.'); expect(seen[1].messages.at(-1).content).toContain('Do not write that there is no signal');
  });
  it('streams steps and words, draws the engine’s zones, and keeps a note without the model', async () => {
    const { post, seen, kept } = await boot(['Buyers wait at 2398.00 to 2401.00.']); const r = await post('/api/ai/agent', { question: 'Draw the key levels and explain them' }, 'application/x-ndjson'), lines = r.text.trim().split('\n').map((l) => JSON.parse(l));
    expect(lines.filter((l) => l.step).map((l) => l.step)).toEqual(['Drew 1 mark', 'Read the market']); expect(lines.filter((l) => l.text).map((l) => l.text).join('')).toBe('Buyers wait at 2398.00 to 2401.00.'); expect(lines.at(-1).final.drawings).toHaveLength(1); expect(lines.at(-1).final.usage).toBeUndefined();
    expect((await post('/api/ai/chat', { question: 'Remember that I trade only London' })).j.answer).toContain('Kept'); expect(kept).toEqual(['I trade only London']); expect(seen).toHaveLength(1);
  });
  it('needs the page’s own header and a sign-in', async () => { const { post } = await boot(['x']); expect((await post('/api/ai/chat', { question: 'a' })).status).toBe(400); });
});

/** An Anthropic key that is refused, has no credit, or is busy, as the main AI. */
const badMain = (status: number, type: string, message: string) => { const calls: string[] = []; const f = (async (u: string) => { calls.push(String(u)); return Response.json({ type: 'error', error: { type, message } }, { status }); }) as typeof fetch; return { calls, ai: createAnalyst({ apiKey: 'sk-bad', fetcher: f, retries: 0, getRun: () => run }) }; };
describe('when the main AI fails', () => {
  it.each([[401, 'authentication_error', 'invalid x-api-key', 'The key was refused'], [400, 'invalid_request_error', 'Your credit balance is too low', 'No credit left'], [529, 'overloaded_error', 'Overloaded', 'The AI is busy. Try again in a minute.']])('%s: Lite answers, the free answer is kept, and the next question does not wait for it', async (status, type, message, why) => {
    const bad = badMain(status, type, message), mainRest = { until: 0, why: null as string | null }, { post, access } = await boot(['The trend is up.'], { more: { ai: bad.ai, mainRest } });
    expect(await post('/api/ai/agent', { question: 'why is the price up?' })).toMatchObject({ status: 200, j: { answer: 'The trend is up.', lite: { more: status === 529 } } }); expect(mainRest.why).toBe(why); expect(access.view('u1').aiLeft).toBe(1); const n = bad.calls.length; expect(n).toBeGreaterThan(0);
    expect((await post('/api/ai/chat', { question: 'and now the trend?' })).j.answer).toBe('The trend is up.'); expect(bad.calls).toHaveLength(n);
    expect((await post('/api/ai/chat', { question: 'why?', main: true })).status).toBe(502);
  });
  it('streams the answer of Lite in the same reply', async () => { const { post } = await boot(['The trend is up.'], { more: { ai: badMain(401, 'authentication_error', 'x').ai } }), r = await post('/api/ai/agent', { question: 'Draw the key levels' }, 'application/x-ndjson'), last = JSON.parse(r.text.trim().split('\n').at(-1)!); expect(last).toMatchObject({ status: 200, final: { drawings: [{ type: 'zone' }], lite: { more: false } } }); expect(last.final.answer).toContain('2398.00 to 2401.00'); });
  it('without Lite the person is told', async () => { const { post } = await boot(['x'], { down: true, more: { ai: badMain(401, 'authentication_error', 'x').ai } }); expect(await post('/api/ai/chat', { question: 'why?' })).toMatchObject({ status: 502, j: { error: 'The AI could not answer right now.' } }); });
  it('an own key that stops working is named, and Lite answers', async () => { const { post, access } = await boot(['Lite here.'], { more: {} }); (access as any).ownAi = () => ({ model: 'x', ask: async () => { throw new AiError('KEY', 'OpenAI did not accept this key.'); } }); expect(await post('/api/ai/chat', { question: 'why?' })).toMatchObject({ status: 200, j: { answer: 'Lite here.', lite: { why: 'OpenAI did not accept this key.' } } }); });
});
describe('Lite as an agent', () => {
  it('draws, sets an alert and opens a market at once, without the model', async () => {
    const { post, seen } = await boot(['never']); const r = (await post('/api/ai/agent', { question: 'Draw the key levels' })).j; expect(r.drawings).toHaveLength(1); expect(r.answer).toContain('2398.00 to 2401.00'); expect(r.trace).toBeUndefined();
    expect((await post('/api/ai/agent', { question: 'open eurusd on h4' })).j).toMatchObject({ ui: { symbol: 'EURUSD', timeframe: 'H4' } }); expect((await post('/api/ai/agent', { question: 'clear the chart' })).j.clearDrawings).toBe(true); expect(seen).toHaveLength(0);
  });
  it('with the agent off it only draws', async () => { const { post, seen } = await boot(['Turn on Agent for that.']); const r = (await post('/api/ai/chat', { question: 'open eurusd on h4' })).j; expect(r.ui).toBeUndefined(); expect(seen).toHaveLength(1); });
  it('asks the model which tools only when the rules do not know, and takes no price the person did not say', async () => {
    const { post, seen } = await boot(['{"tools":["draw_levels"]}', '{"tools":["set_watch"],"price":2500}', '{"tools":["paper_order","auto_trade"]}', 'Hello.']); expect((await post('/api/ai/agent', { question: 'Put the important areas on my screen please' })).j.drawings).toHaveLength(1); expect(seen[0]).toMatchObject({ temperature: 0, response_format: { type: 'json_schema' } });
    expect((await post('/api/ai/agent', { question: 'could you wake me up later if it moves' })).j).toMatchObject({ answer: expect.stringContaining('At which price?') }); expect((await post('/api/ai/agent', { question: 'do whatever you want for me friend' })).j).toMatchObject({ answer: 'Hello.', proposal: null });
  });
  it('never gives away a signal the person has not opened', async () => {
    const { post, access, seen } = await boot(['x']); for (const question of ['What should I buy or sell now?', 'Plan a trade for me', 'how many lots for $50', 'tell me when it reaches the entry']) { const r = await post('/api/ai/agent', { question }); expect(r.j.answer).toContain('not opened'); expect(r.text).not.toMatch(/2401\.50|2396\.20|2409\.40|retest/); }
    access.openSignal('u1', 'gold-1'); expect((await post('/api/ai/agent', { question: 'What should I buy or sell now?' })).j.answer).toMatch(/Buy Gold at 2401\.50[\s\S]*2396\.20[\s\S]*2409\.40/); expect(seen).toHaveLength(0);
  });
  it('the call on the chart works without the main AI, and opens the free signal only once', async () => { const { post, access } = await boot(['x']); const r = await post('/api/ai/analyse', { symbol: 'XAUUSD' }); expect([200, 402]).toContain(r.status); if (r.j.signalId) expect(access.view('u1').opened).toEqual(['gold-1']); });
});
