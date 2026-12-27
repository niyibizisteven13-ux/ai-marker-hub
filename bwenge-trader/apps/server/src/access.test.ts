import { createHmac } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAccess } from './access.js';
import { createAds, readAd } from './ads.js';
import { AiError, createAnalyst } from './ai.js';
import { createApp, type AppOptions } from './app.js';
import { createOwnAi, modelsFor, pickModel, providerOf, toChat } from './providers.js';

const servers: Server[] = []; afterEach(() => { servers.splice(0).forEach((s) => s.close()); });
const dir = () => mkdtempSync(join(tmpdir(), 'access-')), SECRET = 'z'.repeat(40), KEY = 'sk-test-0123456789abcdef-WXYZ', UP = 'https://www.bwenge.space/upgrade';
const plan = { name: 'Free', wallet: 0 }, me = async () => ({ plan: plan.name, wallet: plan.wallet, dayUsed: 0, dayLimit: 15 });
const sse = (...parts: object[]) => new Response(parts.map((p) => `data: ${JSON.stringify(p)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
/** A stand-in for one AI company: its models, and answers in turn. */
const company = (answers: Array<() => Response>, models = ['gpt-4o', 'gpt-5.1', 'gpt-5.10', 'gpt-5.1-codex', 'text-embedding-3-large', 'gpt-5.1-mini']) => { const seen: Array<{ url: string; auth: string; body: any }> = []; const f = (async (url: string, init: RequestInit = {}) => { const auth = new Headers(init.headers).get('authorization') ?? ''; seen.push({ url: String(url), auth, body: init.body ? JSON.parse(String(init.body)) : null }); if (auth !== `Bearer ${KEY}`) return Response.json({ error: { message: 'Incorrect API key provided' } }, { status: 401 }); if (String(url).endsWith('/models')) return Response.json({ data: models.map((id) => ({ id })) }); return answers.shift()!(); }) as unknown as typeof fetch; return { f, seen }; };
const say = (t: string) => () => sse({ choices: [{ delta: { content: t }, finish_reason: 'stop' }] }, { choices: [], usage: { prompt_tokens: 50, completion_tokens: 9 } });

describe('other AI companies', () => {
  it('picks the newest chat model the key can use, and leaves out what does not chat', async () => {
    const { f } = company([]), m = await modelsFor('openai', KEY, f); expect(m.model).toBe('gpt-5.10'); expect(m.models).not.toContain('text-embedding-3-large'); expect(m.models).not.toContain('gpt-5.1-codex');
    expect(pickModel(providerOf('google')!, ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-3-flash'])).toBe('gemini-3-flash');
    await expect(modelsFor('openai', 'sk-wrong-key-000000', f)).rejects.toMatchObject({ code: 'KEY' });
  });
  it('runs a tool turn: the call arrives in pieces, and goes back with its result and what the company added', async () => {
    const { f, seen } = company([() => sse({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'read', arguments: '{"tf"' }, extra_content: { google: { thought_signature: 'sig' } } }] } }] }, { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: ':"H1"}' } }] }, finish_reason: 'tool_calls' }] })]);
    const ai = createOwnAi('google', KEY, 'gemini-3-flash', { fetcher: f }), tools = [{ name: 'read', description: 'd', input_schema: { type: 'object' as const, properties: { tf: { enum: ['H1'] } } } }];
    const r = await ai.ask({ system: 'S', messages: [{ role: 'user', content: 'hi' }], tools }); expect(r.calls).toMatchObject([{ id: 'c1', name: 'read', input: { tf: 'H1' } }]); expect(r.stop).toBe('tool_use');
    expect(seen[0]!.body.tools[0].function.parameters.properties.tf.type).toBe('string');
    const back = toChat('S', [{ role: 'assistant', content: r.content }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'c1', content: 'ok' }] }], false);
    expect(back[1].tool_calls[0].extra_content.google.thought_signature).toBe('sig'); expect(back[2]).toEqual({ role: 'tool', tool_call_id: 'c1', content: 'ok' });
  });
  it('does not run a call that was cut off, and says plainly when the account is empty', async () => {
    const { f } = company([() => sse({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c', function: { name: 'x', arguments: '{"a":' } }] }, finish_reason: 'length' }] }), () => Response.json({ error: { message: 'You exceeded your current quota, check your billing' } }, { status: 429 })]);
    const ai = createOwnAi('openai', KEY, 'gpt-5.1', { fetcher: f, log: () => {} }); expect((await ai.ask({ system: '', messages: [{ role: 'user', content: 'a' }] })).calls).toEqual([]);
    await expect(ai.ask({ system: '', messages: [{ role: 'user', content: 'a' }] })).rejects.toMatchObject({ code: 'PAY' });
  });
});

const row = (id: string, sig: string | null) => ({ id, price: 100, change: 1, spark: [], bias: 'up', record: null, at: 1, open: true, signal: sig ? { id: sig, direction: 'long', status: 'pending', time: 1, entry: 99.5, stop: 98, targets: [103], rr: 2, confidence: 70, reason: 'r', full: {} } : null });
async function boot(o: { fetcher?: typeof fetch; house?: 'ok' | 'fails'; more?: Partial<AppOptions>; file?: string } = {}) {
  plan.name = 'Free'; plan.wallet = 0; const d = dir(), calls: string[] = [], file = o.file ?? join(d, 'access.json'); let t = Date.now(); const access = createAccess({ file, billing: { me }, upgradeUrl: UP, now: () => t, ...(o.fetcher ? { fetcher: o.fetcher } : {}) });
  const house = o.house && ({ model: 'm', chat: async () => { calls.push('house'); if (o.house === 'fails') throw new AiError('FAILED', 'no'); return { answer: 'Wait.', unverified: [], usage: { model: 'm', input: 9, output: 9 } }; }, analyse: async () => ({ verdict: 'buy', headline: 'Buy setup', signalId: 'gold-1', answer: 'ok', unverified: [] }) } as never);
  const aiOwn = createAnalyst({ apiKey: 'none', getRun: () => undefined } as never);
  const app = createApp({ webRoot: d, sso: { secret: SECRET, allowed: '*', loginUrl: 'https://x.y/z' }, billing: { me, check: async () => { calls.push('check'); return { ok: true }; }, charge: async () => { calls.push('charge'); return 3; } }, access, aiOwn, ...(house ? { ai: house } : {}), ads: createAds({ file: join(d, 'ads.json') }), board: { rows: () => [row('XAUUSD', 'gold-1'), row('BTCUSD', 'btc-1'), row('EURUSD', null)] as never }, botAdmins: ['boss@x.co'], ...o.more } as AppOptions);
  const s = createServer((q, r) => void app(q, r)); servers.push(s); await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok)); const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  const as = async (u: string, e = 'a@b.co') => { const body = Buffer.from(JSON.stringify({ u, e, n: '', x: Date.now() + 60_000, j: Math.random().toString(36) })).toString('base64url'), cookie = ((await fetch(`${base}/sso?t=${body}.${createHmac('sha256', SECRET).update(body).digest('base64url')}`, { redirect: 'manual' })).headers.get('set-cookie') ?? '').split(';')[0]!; return { get: async (p: string) => (await fetch(base + p, { headers: { cookie } })).json() as Promise<any>, raw: (p: string) => fetch(base + p, { headers: { cookie }, redirect: 'manual' }), post: async (p: string, b: object = {}) => { const r = await fetch(base + p, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-requested-with': 'bwenge' }, body: JSON.stringify(b) }); return { status: r.status, j: await r.json() as any }; } }; };
  return { as, access, calls, file, url: base, pass: (ms: number) => { t += ms; } };
}

describe('the free plan', () => {
  it('sends no side and no price of a locked signal, opens one, then asks to upgrade', async () => {
    const { as } = await boot(), p = await as('u1'); const text = JSON.stringify(await p.get('/api/markets')); expect(text).toContain('"locked":true'); expect(text).not.toMatch(/long|99\.5|gold-1/);
    expect((await p.post('/api/access/signal', { symbol: 'EURUSD' })).status).toBe(409); expect((await p.post('/api/access/signal', { symbol: 'XAUUSD' })).j).toEqual({ id: 'gold-1' });
    const m = (await p.get('/api/markets')).markets; expect(m[0].signal.entry).toBe(99.5); expect(m[1].signal).toBeNull(); expect(m[1].locked).toBe(true);
    expect(await p.post('/api/access/signal', { symbol: 'BTCUSD' })).toMatchObject({ status: 402, j: { wall: 'signal' } }); expect((await p.post('/api/access/signal', { symbol: 'XAUUSD' })).status).toBe(200);
  });
  it('gives one answer without touching credits, then a 402; a failed answer does not count', async () => {
    const bad = await (await boot({ house: 'fails' })).as('u1'); expect((await bad.post('/api/ai/chat', { question: 'why?' })).status).toBe(502); expect((await bad.get('/api/access')).aiLeft).toBe(1);
    const { as, calls } = await boot({ house: 'ok' }), p = await as('u1'); const two = await Promise.all([p.post('/api/ai/chat', { question: 'why?' }), p.post('/api/ai/chat', { question: 'why?' })]); expect(two.map((x) => x.status).sort()).toEqual([200, 402]);
    expect(await p.post('/api/ai/chat', { question: 'again?' })).toMatchObject({ status: 402, j: { wall: 'ai' } }); expect(calls).toEqual(['house']); expect((await p.get('/api/access')).aiLeft).toBe(0);
  });
  it('a verdict on a signal opens that signal', async () => { const p = await (await boot({ house: 'ok' })).as('u1'); expect((await p.post('/api/ai/analyse', { symbol: 'XAUUSD' })).status).toBe(200); expect((await p.get('/api/markets')).markets[0].signal.entry).toBe(99.5); });
  it('a paid plan opens everything, has no ads, and pays with credits', async () => {
    const { as, calls, pass } = await boot({ house: 'ok' }), p = await as('u1'); expect((await p.get('/api/access')).limited).toBe(true); plan.name = 'Starter'; pass(61_000); await p.get('/api/access'); await new Promise((r) => setTimeout(r, 20));
    const a = await p.get('/api/access'); expect(a).toMatchObject({ limited: false, ads: false, plan: 'Starter' , upgradeUrl: UP }); expect((await p.get('/api/markets')).markets[1].signal.entry).toBe(99.5); await p.post('/api/ai/chat', { question: 'why?' }); expect(calls).toEqual(['check', 'house', 'charge']);
  });
  it('the owner’s own address is never counted', async () => { const p = await (await boot()).as('u9', 'boss@x.co'); expect(await p.get('/api/access')).toMatchObject({ limited: false, ads: false, admin: true }); });
  it('uses survive a restart', async () => { const a = await boot(), p = await a.as('u1'); await p.post('/api/access/signal', { symbol: 'XAUUSD' }); const q = await (await boot({ file: a.file })).as('u1'); expect((await q.get('/api/access')).signalsLeft).toBe(0); });
});

describe('a person’s own AI key', () => {
  it('is checked, sealed on disk, never sent back, and answers without our credits or our AI', async () => {
    const { f, seen } = company([say('Gold is flat.')]), { as, file, calls } = await boot({ fetcher: f }), p = await as('u1');
    expect((await p.post('/api/access/key', { provider: 'openai', key: 'sk-wrong-0123456789' })).j.error).toBe('OpenAI did not accept this key.'); expect((await p.post('/api/access/key', { provider: 'http://evil', key: KEY })).status).toBe(400);
    const r = await p.post('/api/access/key', { provider: 'openai', key: ` ${KEY} ` }); expect(r.j).toMatchObject({ limited: false, ads: true, key: { name: 'OpenAI', model: 'gpt-5.10', last4: 'WXYZ', bad: false } }); expect(JSON.stringify(r.j)).not.toContain(KEY); expect(readFileSync(file, 'utf8')).not.toContain(KEY);
    const a = await p.post('/api/ai/chat', { question: 'how is gold?' }); expect(a).toMatchObject({ status: 200, j: { answer: 'Gold is flat.' } }); expect(calls).toEqual([]); expect(seen.at(-1)!.url).toBe('https://api.openai.com/v1/chat/completions');
    expect((await p.get('/api/markets')).markets[1].signal.entry).toBe(99.5); expect((await p.post('/api/access/model', { provider: 'openai', model: 'gpt-5.1' })).j.key.model).toBe('gpt-5.1'); expect((await p.post('/api/access/model', { provider: 'openai', model: 'made-up' })).status).toBe(400);
    expect((await p.post('/api/access/forget', { provider: 'openai' })).j).toMatchObject({ key: null, limited: true });
  });
  it('each key works by itself: choosing, refusing or removing one leaves the others as they are', async () => {
    const seen: string[] = [], f = (async (url: string, init: RequestInit = {}) => {
      const u = String(url), h = new Headers(init.headers); seen.push(u); if (u.endsWith('/models') || u.includes('/models?')) return Response.json({ data: [{ id: u.includes('api.openai.com') ? 'gpt-5.1' : 'gemini-3-flash' }] });
      if (u.includes('api.openai.com')) { expect(h.get('authorization')).toBe(`Bearer ${KEY}`); return Response.json({ error: { message: 'revoked' } }, { status: 401 }); } expect(h.get('authorization')).toBe('Bearer AIza-test-0123456789-GOOG'); return say('From Google.')();
    }) as typeof fetch;
    const { as } = await boot({ fetcher: f }), p = await as('u1'); await p.post('/api/access/key', { provider: 'openai', key: KEY }); const two = (await p.post('/api/access/key', { provider: 'google', key: 'AIza-test-0123456789-GOOG' })).j; expect(two.keys).toHaveLength(2); expect(two.key).toMatchObject({ provider: 'google', on: true });
    expect((await p.post('/api/ai/chat', { question: 'hi there?' })).j).toMatchObject({ answer: 'From Google.' }); expect(seen.at(-1)).toContain('googleapis.com');
    expect((await p.post('/api/access/use', { provider: 'openai' })).j.key.provider).toBe('openai'); expect((await p.post('/api/ai/chat', { question: 'hi there?' })).j.error).toMatch(/OpenAI/); const v = await p.get('/api/access'); expect(v.keys.find((k: any) => k.provider === 'openai').bad).toBe(true); expect(v.keys.find((k: any) => k.provider === 'google').bad).toBe(false);
    await p.post('/api/access/use', { provider: 'google' }); expect((await p.post('/api/ai/chat', { question: 'hi there?' })).j.answer).toBe('From Google.'); expect((await p.post('/api/access/use', { provider: null })).j.key).toBeNull(); expect((await p.post('/api/access/use', { provider: 'anthropic' })).status).toBe(400);
    const left = (await p.post('/api/access/forget', { provider: 'openai' })).j; expect(left.keys.map((k: any) => k.provider)).toEqual(['google']);
  });
  it('is one person’s only', async () => { const { f } = company([]), { as } = await boot({ fetcher: f }), a = await as('u1'), b = await as('u2'); await a.post('/api/access/key', { provider: 'openai', key: KEY }); expect((await b.get('/api/access')).key).toBeNull(); expect(await b.post('/api/ai/chat', { question: 'hello?' })).toMatchObject({ status: 402, j: { wall: 'key' } }); });
  it('that stops working locks again and says so', async () => {
    const { f } = company([() => Response.json({ error: { message: 'revoked' } }, { status: 401 })]), { as } = await boot({ fetcher: f }), p = await as('u1'); await p.post('/api/access/key', { provider: 'openai', key: KEY });
    expect(await p.post('/api/ai/chat', { question: 'hello?' })).toMatchObject({ status: 402, j: { wall: 'key', error: 'OpenAI did not accept this key.' } }); expect(await p.get('/api/access')).toMatchObject({ limited: true, key: { bad: true } });
  });
});

describe('sponsors', () => {
  it('only the owner sells the space; free people see it, clicks are counted', async () => {
    const { as } = await boot(), boss = await as('u9', 'boss@x.co'), p = await as('u1'), ad = { by: 'Acme Broker', line: 'Trade gold from one dollar', url: 'https://www.acme.example/x' };
    expect((await p.post('/api/ads/add', ad)).status).toBe(403); expect((await p.get('/api/ads')).ad).toBeNull(); expect((await boss.post('/api/ads/add', ad)).status).toBe(200);
    const got = (await p.get('/api/ads')).ad; expect(got).toMatchObject({ by: 'Acme Broker', host: 'acme.example' }); expect((await p.raw(`/go/ad/${got.id}`)).headers.get('location')).toBe(ad.url); expect((await p.raw('/go/ad/nope')).headers.get('location')).toBe('/');
    expect((await boss.get('/api/ads/all')).ads[0]).toMatchObject({ shown: 1, clicks: 1 }); expect((await boss.get('/api/ads')).ad).toBeNull();
  });
  it('a sponsor books on the public page, the owner says yes, and it runs once the money came', async () => {
    const told: string[] = [], b = await boot({ more: { onAd: (w: string, a: { by: string }) => told.push(`${w} ${a.by}`) } } as never), boss = await b.as('u9', 'boss@x.co'), p = await b.as('u1', 'a@x.co'), url = b.url;
    const page = await fetch(`${url}/advertise`), html = await page.text(); expect(page.status).toBe(200); expect(html).toContain('$20'); expect(html).toContain('Advertise on Fidxtrade'); // no sign-in needed
    const form = (o: Record<string, string>) => fetch(`${url}/advertise`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ place: 'broker', by: 'Acme <b>', line: 'Low spreads on gold', url: 'https://acme.example/', weeks: '2', contact: 'ads@acme.example', ...o }) });
    const bad = await form({ url: 'http://acme.example' }); expect(bad.status).toBe(400); const again = await bad.text(); expect(again).toContain('starting with https'); expect(again).toContain('Acme &lt;b&gt;'); expect(again).not.toContain('Acme <b>'); expect((await form({ contact: 'nope' })).status).toBe(400); expect((await form({ weeks: '99' })).status).toBe(400);
    expect((await form({ website: 'spam' })).status).toBe(200); expect((await boss.get('/api/ads/all')).ads).toHaveLength(0); // a robot filled the hidden box
    expect(await (await form({})).text()).toContain('Request sent'); const ask = (await boss.get('/api/ads/all')).ads[0]; expect(ask).toMatchObject({ state: 'asked', on: false, price: 60, weeks: 2, contact: 'ads@acme.example' }); expect((await p.get('/api/ads?place=broker')).ad).toBeNull();
    expect((await p.post('/api/ads/agree', { id: ask.id })).status).toBe(403); expect((await boss.post('/api/ads/setup', { rates: { app: 'x', email: 1, broker: 1 } })).status).toBe(400);
    expect((await boss.post('/api/ads/setup', { rates: { app: 25, email: 10.5, broker: 50 } })).j.rates.broker).toBe(50); expect((await boss.post('/api/ads/start', { id: ask.id })).status).toBe(409); expect((await boss.post('/api/ads/agree', { id: ask.id })).status).toBe(200); expect((await p.get('/api/ads?place=broker')).ad).toBeNull();
    expect((await boss.post('/api/ads/start', { id: ask.id })).j.earned).toEqual({ month: 60, all: 60 }); expect((await p.get('/api/ads?place=broker')).ad).toMatchObject({ by: 'Acme <b>', host: 'acme.example' }); expect((await p.get('/api/ads')).ad).toBeNull(); expect((await p.get('/api/ads?place=email')).ad).toBeNull();
    expect(told).toEqual(['asked Acme <b>', 'agreed Acme <b>', 'started Acme <b>']); const open = await fetch(`${url}/go/ad/${ask.id}`, { redirect: 'manual' }); expect(open.headers.get('location')).toBe('https://acme.example/');
    for (let i = 0; i < 3; i++) await form({}); expect((await form({})).status).toBe(429);
  });
  it('prices from the time of francs become dollars once', async () => { const { writeFileSync } = await import('node:fs'), f = join(dir(), 'ads.json'); writeFileSync(f, JSON.stringify({ ads: [{ id: 'a1', by: 'Old', line: 'Still here', url: 'https://old.example/', until: null, shown: 0, clicks: 0, state: 'agreed', price: 29_000 }], rates: { app: 29_000, email: 14_500, broker: 43_500 }, income: [{ at: Date.now(), by: 'Old', rwf: 14_500 }] })); const a = createAds({ file: f }); expect(a.rates()).toEqual({ app: 20, email: 10, broker: 30 }); expect(a.desk().earned.all).toBe(10); a.start('a1'); const b = createAds({ file: f }); expect(b.rates().app).toBe(20); expect(b.desk().earned.all).toBe(30); });
  it('a picture is checked by what it holds, served by us, and gone with the ad', async () => {
    const { as, url } = await boot() as any, boss = await as('u9', 'boss@x.co'), p = await as('u1'), id = (await boss.post('/api/ads/add', { by: 'Acme', line: 'Trade gold here', url: 'https://acme.example/' })).j.added, png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), Buffer.alloc(50)]).toString('base64');
    expect((await p.post('/api/ads/pic', { id, data: png })).status).toBe(403); expect((await boss.post('/api/ads/pic', { id, data: Buffer.from('<svg onload=alert(1)>').toString('base64') })).status).toBe(400); expect((await boss.post('/api/ads/pic', { id, data: png })).status).toBe(200);
    const ad = (await p.get('/api/ads')).ad; expect(ad.pic).toMatch(/^\/api\/ads\/pic\//); const r = await fetch(`${url}${ad.pic}`); expect(r.headers.get('content-type')).toBe('image/png'); await boss.post('/api/ads/remove', { id }); expect((await fetch(`${url}${ad.pic}`)).status).toBe(404);
  });
  it('ads from the first version still run', async () => { const { mkdtempSync, writeFileSync } = await import('node:fs'), f = join(mkdtempSync(join(tmpdir(), 'ads-')), 'ads.json'); writeFileSync(f, JSON.stringify([{ id: 'a1', by: 'Old', line: 'Still here', url: 'https://old.example/', until: null, shown: 3, clicks: 1 }])); expect(createAds({ file: f }).next()).toMatchObject({ id: 'a1', by: 'Old' }); });
  it('a page opened on the old address moves to the new one, and add-ons there keep working', async () => {
    const { request } = await import('node:http'), b = await boot({ more: { mainUrl: 'https://fidxtrade.com', oldHosts: ['trader.bwenge.space'] } } as never), u = new URL(b.url);
    const ask = (path: string, host: string, accept = 'text/html') => new Promise<{ code: number; to?: string }>((ok) => { const q = request({ host: u.hostname, port: u.port, path, headers: { host, accept } }, (r) => { r.resume(); ok({ code: r.statusCode!, to: r.headers.location }); }); q.end(); });
    expect(await ask('/?s=XAUUSD', 'trader.bwenge.space')).toEqual({ code: 302, to: 'https://fidxtrade.com/?s=XAUUSD' }); expect((await ask('//evil.example', 'trader.bwenge.space')).to).toBe('https://fidxtrade.com/evil.example'); expect((await ask('/', 'fidxtrade.com')).to ?? '').not.toContain('https://fidxtrade.com'); expect((await ask('/api/broker', 'trader.bwenge.space', '*/*')).code).toBe(401); expect((await ask('/sso?t=x', 'trader.bwenge.space')).to ?? '').not.toContain('fidxtrade.com/sso');
  });
  it('refuses links that are not https and days that are over', () => { const now = Date.now(); expect(readAd({ by: 'Acme', line: 'Hello there', url: 'javascript:alert(1)' }, now)).toBeTypeOf('string'); expect(readAd({ by: 'Acme', line: 'Hello there', url: 'https://a.co', until: '2020-01-01' }, now)).toBeTypeOf('string'); });
});
