import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { TF_MS, type Candle } from '@bwenge/engine';
import { createApp, validUntil, type AppOptions, type Billing } from './app.js';
import { createBilling } from './billing.js';

const web = mkdtempSync(join(tmpdir(), 'bwenge-web-')); mkdirSync(join(web, 'assets')); writeFileSync(join(web, 'index.html'), '<!doctype html><title>Bwenge</title>'); writeFileSync(join(web, 'assets/app.js'), 'console.log(1)'); writeFileSync(join(web, 'sw.js'), '//sw');
const servers: Server[] = [];
afterEach(() => { for (const s of servers.splice(0)) s.close(); });
async function boot(o: Partial<AppOptions> = {}) { const app = createApp({ webRoot: web, ...o }); const s = createServer((q, r) => void app(q, r)); await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok)); servers.push(s); return `http://127.0.0.1:${(s.address() as AddressInfo).port}`; }
const candle = (t: number): Candle => ({ time: t, open: 1, high: 2, low: 0.5, close: 1.5 });

describe('static files', () => {
  it('serves the app, falls back to it for app routes, caches hashed assets forever and never the shell', async () => {
    const b = await boot(); const home = await fetch(b); expect(home.status).toBe(200); expect(await home.text()).toContain('Bwenge'); expect(home.headers.get('cache-control')).toBe('no-cache');
    expect((await fetch(`${b}/some/route`)).status).toBe(200);
    const a = await fetch(`${b}/assets/app.js`); expect(a.headers.get('cache-control')).toContain('immutable'); expect(a.headers.get('content-type')).toContain('javascript');
    expect((await fetch(`${b}/missing.png`)).status).toBe(404);
  });
  it('sends security headers on everything', async () => {
    const h = (await fetch(await boot())).headers; expect(h.get('x-content-type-options')).toBe('nosniff'); expect(h.get('content-security-policy')).toContain("frame-ancestors 'none'"); expect(h.get('content-security-policy')).toContain('frame-src https://*.tradingview.com'); expect(h.get('content-security-policy')).not.toMatch(/script-src[^;]*unsafe/); expect(h.get('x-frame-options')).toBe('DENY');
  });
  it('refuses to read files outside the web folder', async () => {
    const b = await boot(); const r = await fetch(`${b}/..%2f..%2fetc%2fpasswd`); expect([403, 404, 200]).toContain(r.status); expect(await r.text()).not.toContain('root:');
    const raw = await fetch(`${b}/%2e%2e/%2e%2e/etc/passwd`); expect(await raw.text()).not.toContain('root:');
  });
  it('only answers GET and HEAD', async () => { expect((await fetch(await boot(), { method: 'POST' })).status).toBe(405); });
});

describe('data API', () => {
  const NOW = Date.UTC(2026, 2, 10, 14, 0, 30);
  it('says whether live data is configured, and 503s history when it is not', async () => {
    const b = await boot(); expect(await (await fetch(`${b}/api/status`)).json()).toEqual({ live: false, ticks: 'off', feeds: {} }); expect((await fetch(`${b}/api/history?tf=M15`)).status).toBe(503);
  });
  it('rejects unknown timeframes', async () => { const b = await boot({ history: async () => [] }); expect((await fetch(`${b}/api/history?tf=W1`)).status).toBe(400); });
  it('asks the vendor at most once per candle, however many visitors, and trims to the limit', async () => {
    let calls = 0; let t = NOW; const hist = async () => { calls++; return Array.from({ length: 500 }, (_, i) => candle(i)); };
    const b = await boot({ history: hist, now: () => t });
    const [x, y] = await Promise.all([fetch(`${b}/api/history?tf=M15&limit=50`), fetch(`${b}/api/history?tf=M15&limit=500`)]); expect(((await x.json()) as { candles: unknown[] }).candles).toHaveLength(50); expect(((await y.json()) as { candles: unknown[] }).candles).toHaveLength(500);
    await fetch(`${b}/api/history?tf=M15`); expect(calls).toBe(1);
    t = NOW + 16 * 60_000; await fetch(`${b}/api/history?tf=M15`); expect(calls).toBe(2); await fetch(`${b}/api/history?tf=H1`); expect(calls).toBe(3);
  });
  it('serves the last good data (marked stale) if the vendor fails, and maps vendor errors otherwise', async () => {
    let fail = false; let t = NOW; const hist = async () => { if (fail) throw Object.assign(new Error('x'), { code: 'RATE_LIMIT' }); return [candle(1)]; };
    const b = await boot({ history: hist, now: () => t }); await fetch(`${b}/api/history?tf=M5`); fail = true; t += 6 * 60_000;
    const r = await fetch(`${b}/api/history?tf=M5`); expect(r.status).toBe(200); expect(r.headers.get('x-bwenge-stale')).toBe('1');
    const cold = await fetch(`${b}/api/history?tf=D1`); expect(cold.status).toBe(429);
    const b2 = await boot({ history: async () => { throw new Error('down'); } }); expect((await fetch(`${b2}/api/history?tf=M5`)).status).toBe(502);
  });
  it('never leaks an upstream error message or key', async () => { const b = await boot({ history: async () => { throw new Error('apikey=SECRET123 failed'); } }); expect(await (await fetch(`${b}/api/history?tf=M5`)).text()).not.toContain('SECRET123'); });
  it('gives charts already in memory a wider limit of their own, and downloads none of it', async () => {
    const b = await boot({ ratePerMinute: 3, history: async () => [candle(0)], held: (s) => (s === 'EURUSD' ? [candle(0)] : null) }), ask = async (s: string) => (await fetch(`${b}/api/history?tf=M15&symbol=${s}`)).status, many = async (s: string, n: number) => { let last = 0; for (let i = 0; i < n; i++) last = await ask(s); return last; };
    expect(await many('EURUSD', 30)).toBe(200); expect(await ask('EURUSD')).toBe(429); expect(await many('GBPUSD', 3)).toBe(200); expect(await ask('GBPUSD')).toBe(429);
  });
  it('rate limits a single visitor', async () => { const b = await boot({ ratePerMinute: 5 }); let last = 200; for (let i = 0; i < 8; i++) last = (await fetch(`${b}/api/status`)).status; expect(last).toBe(429); });
  it('candle-aligned cache expiry', () => { const t = Date.UTC(2026, 2, 10, 14, 7, 0); expect(validUntil('M15', t)).toBe(Date.UTC(2026, 2, 10, 14, 15, 5)); expect(validUntil('H1', t)).toBe(Date.UTC(2026, 2, 10, 15, 0, 5)); expect(validUntil('M5', t) - t).toBeLessThanOrEqual(TF_MS.M5 + 5000); });
});

describe('optional login', () => {
  const PW = 'p@ss:word 1';
  const form = (pw: string) => ({ method: 'POST', redirect: 'manual' as const, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ password: pw }).toString() });
  const cookieOf = (r: Response) => (r.headers.get('set-cookie') ?? '').split(';')[0]!;
  it('sends visitors to a login page, answers scripts with a plain 401, and leaves the health check open', async () => {
    const b = await boot({ login: { user: 'trader', password: PW } });
    const page = await fetch(b, { headers: { Accept: 'text/html' }, redirect: 'manual' }); expect(page.status).toBe(303); expect(page.headers.get('location')).toBe('/login');
    const api = await fetch(`${b}/api/status`); expect(api.status).toBe(401); expect((await api.json()) as { error: string }).toEqual({ error: 'Sign in required.' });
    expect((await fetch(`${b}/healthz`)).status).toBe(200);
    const login = await fetch(`${b}/login`); expect(login.status).toBe(200); expect(await login.text()).toContain('type="password"');
  });
  it('a right password sets a safe session cookie that unlocks pages, assets and the API; a wrong one does not', async () => {
    const b = await boot({ login: { user: 'trader', password: PW } });
    const bad = await fetch(`${b}/login`, form('nope')); expect(bad.status).toBe(401); expect(bad.headers.get('set-cookie')).toBeNull(); expect(await bad.text()).toContain('Wrong password');
    const ok = await fetch(`${b}/login`, { ...form(PW), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Forwarded-Proto': 'https' } }); expect(ok.status).toBe(303); expect(ok.headers.get('location')).toBe('/');
    const set = ok.headers.get('set-cookie')!; expect(set).toMatch(/HttpOnly/); expect(set).toMatch(/SameSite=Lax/); expect(set).toMatch(/Secure/); expect(set).not.toContain(PW);
    const c = { headers: { Cookie: cookieOf(ok) } };
    expect((await fetch(b, c)).status).toBe(200); expect((await fetch(`${b}/assets/app.js`, c)).status).toBe(200); expect((await fetch(`${b}/api/status`, c)).status).toBe(200);
    expect((await fetch(`${b}/login`, { ...c, redirect: 'manual' })).status).toBe(303); // already signed in
  });
  it('refuses a tampered, foreign or expired cookie', async () => {
    let t = Date.UTC(2026, 2, 10); const b = await boot({ login: { user: 'trader', password: PW }, now: () => t });
    const ck = cookieOf(await fetch(`${b}/login`, form(PW))); expect((await fetch(`${b}/api/status`, { headers: { Cookie: ck } })).status).toBe(200);
    expect((await fetch(`${b}/api/status`, { headers: { Cookie: ck.replace(/.$/, (x) => (x === 'a' ? 'b' : 'a')) } })).status).toBe(401);
    expect((await fetch(`${b}/api/status`, { headers: { Cookie: `bw_session=${t + 99999999999}.${'A'.repeat(43)}` } })).status).toBe(401);
    const other = await boot({ login: { user: 'trader', password: 'different' }, now: () => t }); expect((await fetch(`${other}/api/status`, { headers: { Cookie: ck } })).status).toBe(401);
    t += 31 * 86_400_000; expect((await fetch(`${b}/api/status`, { headers: { Cookie: ck } })).status).toBe(401);
  });
  it('HTTP Basic still works for scripts, and logging out clears the cookie', async () => {
    const b = await boot({ login: { user: 'trader', password: PW } });
    const basic = (u: string, p: string) => ({ headers: { Authorization: `Basic ${Buffer.from(`${u}:${p}`).toString('base64')}` } });
    expect((await fetch(`${b}/api/status`, basic('trader', PW))).status).toBe(200); expect((await fetch(`${b}/api/status`, basic('trader', 'x'))).status).toBe(401); expect((await fetch(`${b}/api/status`, basic('x', PW))).status).toBe(401);
    const out = await fetch(`${b}/logout`, { method: 'POST', redirect: 'manual' }); expect(out.headers.get('set-cookie')).toMatch(/Max-Age=0/);
  });
  it('slows down password guessing', async () => {
    const b = await boot({ login: { user: 'trader', password: PW } }); const codes: number[] = []; for (let i = 0; i < 8; i++) codes.push((await fetch(`${b}/login`, form(`guess${i}`))).status);
    expect(codes.slice(0, 6).every((c) => c === 401)).toBe(true); expect(codes[7]).toBe(429); expect((await fetch(`${b}/login`, form(PW))).status).toBe(429);
  });
});

describe('sign in with the main Bwenge account', () => {
  const SECRET = 'x'.repeat(40);
  const ticket = (email: string, o: { x?: number; j?: string; secret?: string } = {}) => { const body = Buffer.from(JSON.stringify({ u: 'user-1', e: email, n: '', x: o.x ?? Date.now() + 60_000, j: o.j ?? Math.random().toString(36).slice(2) })).toString('base64url'); return `${body}.${createHmac('sha256', o.secret ?? SECRET).update(body).digest('base64url')}`; };
  const sso = { secret: SECRET, allowed: ['me@x.com'] as string[] | '*', loginUrl: 'https://www.bwenge.space/api/auth/trader-sso' };
  const go = (b: string, t: string) => fetch(`${b}/sso?t=${encodeURIComponent(t)}`, { redirect: 'manual' });
  it('shows a Sign in with Bwenge button and no password box when only SSO is on', async () => {
    const b = await boot({ sso }); const html = await (await fetch(`${b}/login`)).text(); expect(html).toContain('Sign in with Bwenge'); expect(html).toContain(sso.loginUrl); expect(html).not.toContain('type="password"');
    expect((await fetch(`${b}/api/status`)).status).toBe(401);
  });
  it('a valid ticket for an allowed email opens a session', async () => {
    const b = await boot({ sso }); const r = await go(b, ticket('Me@X.com')); expect(r.status).toBe(303); const c = (r.headers.get('set-cookie') ?? '').split(';')[0]!; expect(c).toContain('bw_session=');
    expect((await fetch(`${b}/api/status`, { headers: { Cookie: c } })).status).toBe(200);
  });
  it('counts each account by itself on a shared address, and still stops one that asks too often', async () => {
    const b = await boot({ sso: { ...sso, allowed: '*' }, ratePerMinute: 4 }), as = (u: string) => { const body = Buffer.from(JSON.stringify({ u, e: `${u}@x.com`, n: '', x: Date.now() + 60_000, j: u })).toString('base64url'); return `${body}.${createHmac('sha256', SECRET).update(body).digest('base64url')}`; };
    const cookie = async (u: string) => ((await go(b, as(u))).headers.get('set-cookie') ?? '').split(';')[0]!, ask = async (c: string, n: number) => { let last = 0; for (let i = 0; i < n; i++) last = (await fetch(`${b}/api/status`, { headers: { Cookie: c } })).status; return last; };
    const one = await cookie('ann'), two = await cookie('ben'); expect(await ask(one, 12)).toBe(200); expect(await ask(one, 1)).toBe(429); expect(await ask(two, 12)).toBe(200); expect(await ask(two, 1)).toBe(429);
  });
  it('rejects other emails, wrong signatures, expired and reused tickets', async () => {
    const b = await boot({ sso });
    expect((await go(b, ticket('other@x.com'))).status).toBe(403);
    expect((await go(b, ticket('me@x.com', { secret: 'y'.repeat(40) }))).status).toBe(403);
    expect((await go(b, ticket('me@x.com', { x: Date.now() - 1000 }))).status).toBe(403);
    expect((await go(b, 'garbage')).status).toBe(403);
    const t = ticket('me@x.com', { j: 'once' }); expect((await go(b, t)).status).toBe(303); expect((await go(b, t)).status).toBe(403);
  });
  it('"*" lets any Bwenge account in', async () => { expect((await go(await boot({ sso: { ...sso, allowed: '*' } }), ticket('anyone@x.com'))).status).toBe(303); });
});

describe('Bwenge credits pay for the AI', () => {
  const SECRET = 'z'.repeat(40), sso = { secret: SECRET, allowed: '*' as const, loginUrl: 'https://www.bwenge.space/api/auth/trader-sso' };
  const ticket = (u: string) => { const body = Buffer.from(JSON.stringify({ u, e: 'a@b.co', n: '', x: Date.now() + 60_000, j: Math.random().toString(36).slice(2) })).toString('base64url'); return `${body}.${createHmac('sha256', SECRET).update(body).digest('base64url')}`; };
  const signIn = async (b: string, u = 'user-1') => (((await fetch(`${b}/sso?t=${ticket(u)}`, { redirect: 'manual' })).headers.get('set-cookie') ?? '').split(';')[0]!);
  const post = (b: string, path: string, cookie: string, body: object = {}) => fetch(`${b}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'bwenge', Cookie: cookie }, body: JSON.stringify(body) });
  const fake = (over: Partial<Billing> = {}) => { const calls: string[] = []; const billing: Billing = { check: async (u) => { calls.push(`check:${u}`); return { ok: true }; }, charge: async (u, x) => { calls.push(`charge:${u}:${x.input}+${x.output}`); return 7; }, me: async () => ({ plan: 'Free', wallet: 40, dayUsed: 3, dayLimit: 20 }), ...over }; return { billing, calls }; };
  const aiStub = () => { const n = { chat: 0 }; const ai = { chat: async () => { n.chat++; return { answer: 'Wait for the close.', unverified: [], usage: { model: 'm', input: 900, output: 80 } }; }, explain: async () => ({ answer: 'x', unverified: [] }) } as never; return { ai, n }; };

  it('checks the account first, charges the real tokens after, and never leaks token counts', async () => {
    const { billing, calls } = fake(); const { ai, n } = aiStub(); const b = await boot({ sso, billing, ai }); const c = await signIn(b);
    const r = await post(b, '/api/ai/chat', c, { question: 'why no signal?' }); const j = (await r.json()) as Record<string, unknown>;
    expect(r.status).toBe(200); expect(j.answer).toBe('Wait for the close.'); expect(j.credits).toBe(7); expect(j.usage).toBeUndefined(); expect(calls).toEqual(['check:user-1', 'charge:user-1:900+80']); expect(n.chat).toBe(1);
  });
  it('answers 402 with an upgrade link, and does not call the AI, when the account is out of credits', async () => {
    const { billing } = fake({ check: async () => ({ ok: false, status: 402, error: 'You have used your credits.', upgradeUrl: 'https://www.bwenge.space/upgrade' }) }); const { ai, n } = aiStub(); const b = await boot({ sso, billing, ai });
    const r = await post(b, '/api/ai/chat', await signIn(b), { question: 'hello there' }); const j = (await r.json()) as { upgradeUrl?: string }; expect(r.status).toBe(402); expect(j.upgradeUrl).toContain('/upgrade'); expect(n.chat).toBe(0);
  });
  it('keeps the AI off when Bwenge cannot be reached, instead of giving it away', async () => {
    const { billing } = fake({ check: async () => { throw new Error('down'); } }); const { ai, n } = aiStub(); const b = await boot({ sso, billing, ai });
    expect((await post(b, '/api/ai/chat', await signIn(b), { question: 'hello there' })).status).toBe(503); expect(n.chat).toBe(0);
  });
  it('does not charge the owner who signs in with the server password', async () => {
    const { billing, calls } = fake(); const { ai } = aiStub(); const b = await boot({ sso, billing, ai, login: { user: 't', password: 'pw-pw-pw' } });
    const ok = await fetch(`${b}/login`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'password=pw-pw-pw' }); const c = (ok.headers.get('set-cookie') ?? '').split(';')[0]!;
    expect((await post(b, '/api/ai/chat', c, { question: 'hello there' })).status).toBe(200); expect(calls).toEqual([]);
  });
  it('tells the app who is signed in and what they have left', async () => {
    const { billing } = fake(); const b = await boot({ sso, billing }); const j = (await (await fetch(`${b}/api/me`, { headers: { Cookie: await signIn(b) } })).json()) as { owner: boolean; email: string; credits: { wallet: number } };
    expect(j.owner).toBe(false); expect(j.email).toBe('a@b.co'); expect(j.credits.wallet).toBe(40);
  });
  it('rejects a forged or edited session cookie', async () => {
    const b = await boot({ sso }); const c = await signIn(b); const [payload, mac] = c.replace('bw_session=', '').split('.'); const evil = Buffer.from(JSON.stringify({ x: Date.now() + 1e9, u: 'someone-else', e: '' })).toString('base64url');
    expect((await fetch(`${b}/api/status`, { headers: { Cookie: `bw_session=${evil}.${mac}` } })).status).toBe(401); expect((await fetch(`${b}/api/status`, { headers: { Cookie: `bw_session=${payload}.${mac}` } })).status).toBe(200);
  });
  it('a ticket without an account id is refused', async () => {
    const body = Buffer.from(JSON.stringify({ e: 'a@b.co', x: Date.now() + 60_000, j: 'abc' })).toString('base64url'); const t = `${body}.${createHmac('sha256', SECRET).update(body).digest('base64url')}`;
    expect((await fetch(`${await boot({ sso })}/sso?t=${t}`, { redirect: 'manual' })).status).toBe(403);
  });
  it('the billing client sends the derived key, never the secret, and always points a person out of credits to the public renew link (never the internal address)', async () => {
    const seen: Array<{ url: string; key: string; body: string }> = [];
    const f = (async (url: string, init: RequestInit) => { seen.push({ url, key: String((init.headers as Record<string, string>)['x-trader-key']), body: String(init.body) }); return new Response(JSON.stringify({ allowed: false, status: 402, error: 'Out', upgradeUrl: 'http://127.0.0.1:5000/upgrade?reason=limit' }), { status: 200 }); }) as unknown as typeof fetch;
    const r = await createBilling({ secret: SECRET, baseUrl: 'https://www.bwenge.space/', fetcher: f }).check('u9');
    expect(r).toEqual({ ok: false, status: 402, error: 'Out', upgradeUrl: 'https://bwenge.space/upgrade?renew=1' }); const own = await createBilling({ secret: SECRET, baseUrl: 'http://127.0.0.1:5000', fetcher: f, renewUrl: 'https://example.org/renew' }).check('u9'); expect((own as { upgradeUrl: string }).upgradeUrl).toBe('https://example.org/renew'); expect(seen[0]!.url).toBe('https://www.bwenge.space/api/internal/trader/check'); expect(seen[0]!.key).toHaveLength(64); expect(seen[0]!.key).not.toContain(SECRET);
  });
  it('refuses to follow a redirect, so a POST is never silently turned into a GET', async () => {
    const f = (async (_u: string, init: RequestInit) => { expect(init.redirect).toBe('manual'); return new Response(null, { status: 301, headers: { location: 'https://bwenge.space/api/internal/trader/check' } }); }) as unknown as typeof fetch;
    await expect(createBilling({ secret: SECRET, baseUrl: 'https://www.bwenge.space', fetcher: f }).check('u1')).rejects.toThrow('redirected');
  });
});

describe('history for more than one market', () => {
  const rows = (n: number): Candle[] => Array.from({ length: n }, (_, i) => ({ time: i * 900_000, open: 1, high: 2, low: 0.5, close: 1.5 }));
  it('serves bitcoin and gold separately, keeps their caches apart, and refuses an unknown symbol', async () => {
    const calls: string[] = []; const b = await boot({ history: async (tf, _l, sym) => { calls.push(`${sym ?? 'XAUUSD'}:${tf}`); return rows(sym === 'BTCUSD' ? 5 : 3); } });
    const g = (await (await fetch(`${b}/api/history?tf=M15`)).json()) as { candles: unknown[] }, c = (await (await fetch(`${b}/api/history?tf=M15&symbol=BTCUSD`)).json()) as { candles: unknown[] };
    expect(g.candles).toHaveLength(3); expect(c.candles).toHaveLength(5); await fetch(`${b}/api/history?tf=M15&symbol=BTCUSD`); await fetch(`${b}/api/history?tf=M15`); expect(calls).toEqual(['XAUUSD:M15', 'BTCUSD:M15']);
    expect((await fetch(`${b}/api/history?tf=M15&symbol=NOPEUSD`)).status).toBe(400);
  });
});

describe('signal memory routes', () => {
  const mem = { info: () => ({ size: 3, wins: 2, builtAt: 99, building: false }), evaluate: () => ({ verdict: 'no_edge' as const, trainSize: 2, testSize: 1, topHalfAvgR: 0, bottomHalfAvgR: 0, correlation: 0, text: 'x' }), csv: (won: boolean, book?: string) => (book === 'moves' ? 'moveRow\n' : won ? 'a\nwin\n' : 'a\nwin\nloss\n'), moves: { info: () => ({ size: 9000, wins: 3900, builtAt: 98, building: false }), evaluate: () => ({ verdict: 'helps' as const, trainSize: 6000, testSize: 800, topHalfAvgR: 0.2, bottomHalfAvgR: -0.1, correlation: 0.1, text: 'm' }) } };
  it('reports the memory with its check, and downloads all signals or only the winners as CSV', async () => {
    const b = await boot({ memory: mem } as never); const j = (await (await fetch(`${b}/api/memory`)).json()) as { size: number; check: { verdict: string } }; expect(j.size).toBe(3); expect(j.check.verdict).toBe('no_edge'); expect((j as unknown as { moves: { size: number; check: { verdict: string } } }).moves).toMatchObject({ size: 9000, check: { verdict: 'helps' } });
    const mv = await fetch(`${b}/api/memory/export.csv?book=moves`); expect(await mv.text()).toContain('moveRow'); expect(mv.headers.get('content-disposition')).toContain('moves-all.csv');
    const all = await fetch(`${b}/api/memory/export.csv`); expect(all.headers.get('content-type')).toContain('text/csv'); expect(all.headers.get('content-disposition')).toContain('all.csv'); expect(await all.text()).toContain('loss');
    const won = await fetch(`${b}/api/memory/export.csv?won=1`); expect(won.headers.get('content-disposition')).toContain('winners.csv'); expect(await won.text()).not.toContain('loss');
  });
  it('answers calmly when there is no memory yet', async () => { const b = await boot({}); expect(((await (await fetch(`${b}/api/memory`)).json()) as { size: number }).size).toBe(0); expect((await fetch(`${b}/api/memory/export.csv`)).status).toBe(503); });
});

describe('outlook route', () => {
  it('serves the model view, or null when it has none', async () => {
    const q = { verdict: 'weak' as const, auc: 0.52, testSize: 500, spread: 0.01, brier: 0.24, baseBrier: 0.24, text: 'x' };
    const b = await boot({ outlook: () => ({ buy: { chance: 0.44, expectedR: 0.02, base: 0.41 }, sell: { chance: 0.38, expectedR: -0.1, base: 0.41 }, lean: 'none' as const, quality: { buy: q, sell: q }, asOf: 1, price: 2400, moves: 9000 }) } as never);
    expect(((await (await fetch(`${b}/api/outlook`)).json()) as { outlook: { lean: string } }).outlook.lean).toBe('none'); const n = await boot({}); expect(((await (await fetch(`${n}/api/outlook`)).json()) as { outlook: unknown }).outlook).toBeNull();
  });
});

describe('live tick route', () => {
  const c = (close: number) => ({ time: Date.UTC(2026, 11, 9, 10, 0), open: 1, high: 2, low: 0.5, close });
  it('shares one vendor call between everyone for the interval, and refreshes after it', async () => {
    let calls = 0, t = Date.UTC(2026, 11, 9, 10, 1); const b = await boot({ history: async (tf: string) => { if (tf === 'M5') calls++; return [c(1.5 + calls)]; }, now: () => t, liveTtlMs: 30_000 } as never);
    const get = async () => ((await (await fetch(`${b}/api/live`)).json()) as { candle: { close: number } | null; capped: boolean }); expect((await get()).candle!.close).toBe(2.5); await get(); await get(); expect(calls).toBe(1);
    t += 31_000; expect((await get()).candle!.close).toBe(3.5); expect(calls).toBe(2);
  });
  it('stops calling the vendor when the day\'s budget is spent, and does not call it while the market is closed', async () => {
    let calls = 0, t = Date.UTC(2026, 11, 9, 10, 1); const b = await boot({ history: async () => { calls++; return [c(1)]; }, now: () => t, liveTtlMs: 1000, liveDailyBudget: 2 } as never); const get = async () => ((await (await fetch(`${b}/api/live`)).json()) as { capped: boolean; closed: boolean });
    await get(); t += 2000; await get(); t += 2000; expect((await get()).capped).toBe(true); expect(calls).toBe(2);
    t = Date.UTC(2026, 11, 12, 12, 0); const closed = await get(); expect(closed.closed).toBe(true); expect(calls).toBe(2);
  });
  it('refuses an unknown symbol', async () => { const b = await boot({ history: async () => [c(1)] } as never); expect((await fetch(`${b}/api/live?symbol=NOPEUSD`)).status).toBe(400); });
});

describe('real-time ticks on the live route', () => {
  const T = Date.UTC(2026, 11, 9, 10, 0), mk = (close: number, time = T) => ({ time, open: 2400, high: 2401, low: 2399, close });
  const feed = (price: number | null, time = T) => ({ subscribe: () => () => {}, start() {}, stop() {}, status: () => ({ state: price === null ? 'silent' as const : 'live' as const, ticks: 5, lastAt: 1 }), latest: () => (price === null ? null : { price, at: 1, candle: { time, open: price, high: price + 1, low: price - 1, close: price } }) });
  it('serves the candle the ticks built, marked fast, with no vendor call at all while ticks flow', async () => {
    let calls = 0; const b = await boot({ ticks: { XAUUSD: feed(2405.5) }, history: async () => { calls++; return [mk(2402)]; }, now: () => T + 60_000 } as never);
    const get = async () => ((await (await fetch(`${b}/api/live`)).json()) as { candle: { open: number; high: number; low: number; close: number }; fast: boolean; source: string }); const a = await get(); await get(); await get();
    expect(a).toMatchObject({ fast: true, source: 'ticks' }); expect(a.candle).toEqual({ time: T, open: 2405.5, high: 2406.5, low: 2404.5, close: 2405.5 }); expect(calls).toBe(0);
    expect(((await (await fetch(`${b}/api/status`)).json()) as { ticks: string }).ticks).toBe('live');
  });
  it('falls back to the vendor (slow) when ticks are not flowing, and for bitcoin', async () => {
    const b = await boot({ ticks: { XAUUSD: feed(null) }, history: async () => [mk(2402)], now: () => T + 60_000 } as never); const j = (await (await fetch(`${b}/api/live`)).json()) as { fast: boolean; source: string; candle: { close: number } }; expect(j).toMatchObject({ fast: false, source: 'vendor' }); expect(j.candle.close).toBe(2402);
    const c = await boot({ ticks: { XAUUSD: feed(2405) }, history: async () => [mk(70000)], now: () => T + 60_000 } as never); expect(((await (await fetch(`${c}/api/live?symbol=BTCUSD`)).json()) as { source: string }).source).toBe('vendor');
  });
});

describe('live stream (server-sent events)', () => {
  const T = Date.UTC(2026, 11, 9, 10, 0);
  function stream() { const subs = new Set<(t: any) => void>(); let cur: any = null; return { subs, push(price: number) { cur = { price, at: 1, candle: { time: T, open: price, high: price, low: price, close: price } }; for (const s of subs) s(cur); }, feed: { subscribe: (cb: (t: any) => void) => { subs.add(cb); return () => { subs.delete(cb); }; }, start() {}, stop() {}, status: () => ({ state: 'live' as const, ticks: 1, lastAt: 1 }), latest: () => cur } }; }
  const readEvents = async (res: Response, n: number) => { const rd = res.body!.getReader(), dec = new TextDecoder(); let buf = ''; const out: any[] = []; while (out.length < n) { const { value, done } = await rd.read(); if (done) break; buf += dec.decode(value); const parts = buf.split('\n\n'); buf = parts.pop()!; for (const p of parts) if (p.startsWith('data: ')) out.push(JSON.parse(p.slice(6))); } await rd.cancel(); return out; };
  it('pushes every tick to the open chart as an event, merged onto the vendor candle, and tidies up when the page closes', async () => {
    const s = stream(); const b = await boot({ ticks: { XAUUSD: s.feed }, history: async () => [{ time: T, open: 2400, high: 2401, low: 2399, close: 2400 }], now: () => T + 60_000 } as never); await fetch(`${b}/api/live`); // warm the vendor candle
    s.push(2403); const ac = new AbortController(); const res = await fetch(`${b}/api/live/stream`, { signal: ac.signal }); expect(res.headers.get('content-type')).toContain('text/event-stream');
    setTimeout(() => s.push(2406), 50); const ev = await readEvents(res, 2); ac.abort(); expect(ev[0].candle).toMatchObject({ time: T, open: 2400, close: 2403 }); expect(ev[1].candle).toMatchObject({ open: 2400, high: 2406, close: 2406 });
    await new Promise((r) => setTimeout(r, 100)); expect(s.subs.size).toBe(0);
  });
  it('sends the forming 1-minute candle too, so the M1 chart is exact', async () => {
    const s = stream(); const b = await boot({ ticks: { XAUUSD: { ...s.feed, latest: () => ({ price: 2403, at: 1, candle: { time: T, open: 2400, high: 2405, low: 2399, close: 2403 }, candle1: { time: T + 120_000, open: 2402, high: 2403, low: 2402, close: 2403 } }) } }, history: async () => [], now: () => T + 60_000 } as never);
    const j = (await (await fetch(`${b}/api/live`)).json()) as { m1: { open: number; time: number }; candle: { time: number } }; expect(j.m1).toMatchObject({ open: 2402, time: T + 120_000 }); expect(j.candle.time).toBe(T);
  });
  it('says 404 when the server has no real-time feed, so the page falls back to polling', async () => { const b = await boot({} as never); expect((await fetch(`${b}/api/live/stream`)).status).toBe(404); });
});

describe('alerts the agent sets', () => {
  const agentOk = (watches: unknown[]) => ({ agent: async () => ({ answer: 'Alert set.', unverified: [], steps: ['Set an alert'], watches }), chat: async () => ({ answer: '', unverified: [] }), analyse: async () => ({ answer: '', unverified: [] }), explain: async () => ({ answer: '', unverified: [] }) });
  const post = (b: string, path: string, body: unknown) => fetch(`${b}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'bwenge' }, body: JSON.stringify(body) });
  it('saves what the agent asked to watch for the person, lists it, and lets only them cancel it', async () => {
    const { mkdtempSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path'); const { Watches } = await import('./watches.js'); const w = new Watches(join(mkdtempSync(join(tmpdir(), 'wa-')), 'w.json'));
    const b = await boot({ ai: agentOk([{ kind: 'above', price: 48795.26, tf: 'M15', note: 'break', hours: 24, recheck: false }]), watches: w } as never);
    const r = (await (await post(b, '/api/ai/agent', { question: 'tell me when it breaks 48795', symbol: 'BTCUSD' })).json()) as { alerts: Array<{ ok: boolean; id: string; text: string }>; watches?: unknown }; expect(r.alerts[0]).toMatchObject({ ok: true }); expect(r.alerts[0]!.text).toBe('BTCUSD trades above 48795.26'); expect(r.watches).toBeUndefined();
    const l = (await (await fetch(`${b}/api/watches`)).json()) as { active: Array<{ id: string; text: string }> }; expect(l.active).toHaveLength(1); expect(w.active('local')).toHaveLength(1);
    expect((await post(b, '/api/watches/cancel', { id: 'nope' }).then((x) => x.json())) as { ok: boolean }).toEqual({ ok: false }); expect(((await (await post(b, '/api/watches/cancel', { id: r.alerts[0]!.id })).json()) as { ok: boolean }).ok).toBe(true); expect(((await (await fetch(`${b}/api/watches`)).json()) as { active: unknown[] }).active).toHaveLength(0);
    expect((await fetch(`${b}/api/watches/cancel`, { method: 'POST', body: '{}' })).status).toBe(403);
    const made = (await (await post(b, '/api/watches/add', { symbol: 'BTCUSD', kind: 'below', price: 60000, tf: 'H4', hours: 24, note: 'x', recheck: true })).json()) as { id: string }; const row = ((await (await fetch(`${b}/api/watches`)).json()) as { active: Array<Record<string, unknown>> }).active.find((x) => x.id === made.id); expect(row).toMatchObject({ symbol: 'BTCUSD', kind: 'below', price: 60000, tf: 'H4', recheck: false });
    expect((await post(b, '/api/watches/add', { symbol: 'NOPE', kind: 'below', price: 1 })).status).toBe(400); expect((await post(b, '/api/watches/add', { symbol: 'BTCUSD', kind: 'below', price: -1 })).status).toBe(400); expect((await fetch(`${b}/api/watches/add`, { method: 'POST', body: '{}' })).status).toBe(403); expect((await fetch(`${b}/api/screener?tf=M7`)).status).toBe(400); expect((await fetch(`${b}/api/screener`)).status).toBe(503);
  });
  it('reports a refusal (too many alerts) instead of pretending it worked', async () => {
    const { mkdtempSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path'); const { Watches } = await import('./watches.js'); const w = new Watches(join(mkdtempSync(join(tmpdir(), 'wb-')), 'w.json'));
    for (let i = 0; i < 50; i++) w.add('local', 'BTCUSD', { kind: 'above', price: 100 + i, tf: 'M15', note: '', hours: 24, recheck: false });
    const b = await boot({ ai: agentOk([{ kind: 'above', price: 999, tf: 'M15', note: '', hours: 24, recheck: false }]), watches: w } as never); const r = (await (await post(b, '/api/ai/agent', { question: 'alert me', symbol: 'BTCUSD' })).json()) as { alerts: Array<{ ok: boolean; text: string }> }; expect(r.alerts[0]).toMatchObject({ ok: false }); expect(r.alerts[0]!.text).toContain('Cancel one first');
  });
});

describe('alerts go only to the person who set them, by email', () => {
  const SECRET = 'x'.repeat(40);
  const ticket = (email: string, o: { x?: number; j?: string; secret?: string } = {}) => { const body = Buffer.from(JSON.stringify({ u: 'user-1', e: email, n: '', x: o.x ?? Date.now() + 60_000, j: o.j ?? Math.random().toString(36).slice(2) })).toString('base64url'); return `${body}.${createHmac('sha256', o.secret ?? SECRET).update(body).digest('base64url')}`; };
  const sso = { secret: SECRET, allowed: '*' as const, loginUrl: 'https://www.bwenge.space/api/auth/trader-sso' };
  const mk = (watches: unknown, extra: object = {}) => ({ ai: { agent: async () => ({ answer: 'ok', unverified: [], steps: [], watches: [{ kind: 'above', price: 100, tf: 'M15', note: '', hours: 24, recheck: false }] }), chat: async () => ({}), analyse: async () => ({}), explain: async () => ({}) }, watches, ...extra });
  const mkWatches = async () => { const { mkdtempSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path'); const { Watches } = await import('./watches.js'); return new Watches(join(mkdtempSync(join(tmpdir(), 'we-')), 'w.json')); };
  it('stores the signed-in account\'s own email (from the signed ticket, lowercased), and shows it back', async () => {
    const w = await mkWatches(); const b = await boot({ sso, ...mk(w, { canEmail: () => true }) } as never); const r = await fetch(`${b}/sso?t=${encodeURIComponent(ticket('Me@X.com'))}`, { redirect: 'manual' }); const cookie = (r.headers.get('set-cookie') ?? '').split(';')[0]!;
    const a = (await (await fetch(`${b}/api/ai/agent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'bwenge', Cookie: cookie }, body: JSON.stringify({ question: 'alert me please', symbol: 'BTCUSD', email: 'victim@evil.com' }) })).json()) as { alerts: Array<{ ok: boolean; email: string; warning?: string }> };
    expect(a.alerts[0]).toMatchObject({ ok: true, email: 'me@x.com' }); expect(a.alerts[0]!.warning).toBeUndefined(); expect(w.active(w.active()[0]!.user)[0]!.email).toBe('me@x.com'); expect(w.active()).toHaveLength(1);
    const l = (await (await fetch(`${b}/api/watches`, { headers: { Cookie: cookie } })).json()) as { active: Array<{ email: string }> }; expect(l.active[0]!.email).toBe('me@x.com');
  });
  it('warns when there is no way to email this person (no mail service, or the owner has no address)', async () => {
    const w = await mkWatches(); const b = await boot(mk(w, { canEmail: () => false }) as never); const a = (await (await fetch(`${b}/api/ai/agent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'bwenge' }, body: JSON.stringify({ question: 'alert me please', symbol: 'BTCUSD' }) })).json()) as { alerts: Array<{ email: string | null; warning: string }> };
    expect(a.alerts[0]!.email).toBeNull(); expect(a.alerts[0]!.warning).toContain('cannot reach you');
  });
});

describe('streamed agent answers', () => {
  const post = (b: string, accept: string) => fetch(`${b}/api/ai/agent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'bwenge', Accept: accept }, body: JSON.stringify({ question: 'what now', symbol: 'XAUUSD' }) });
  const ai = (steps: string[]) => ({ agent: async (_q: string, _h: unknown, _ip: string, _s: unknown, onStep?: (s: string) => void) => { for (const s of steps) { onStep?.(s); await new Promise((r) => setTimeout(r, 5)); } return { answer: 'Neutral for now.', unverified: [], steps }; }, chat: async () => ({ answer: 'c', unverified: [] }), analyse: async () => ({}), explain: async () => ({}) });
  it('sends each step as it happens and the answer on the last line, when the page asks for a stream', async () => {
    const b = await boot({ ai: ai(['Read the market', 'Read the technicals']) } as never); const r = await post(b, 'application/x-ndjson'); expect(r.headers.get('content-type')).toContain('ndjson');
    const lines = (await r.text()).trim().split('\n').map((l) => JSON.parse(l)); expect(lines.slice(0, 2)).toEqual([{ step: 'Read the market' }, { step: 'Read the technicals' }]); expect(lines[2]).toMatchObject({ status: 200, final: { answer: 'Neutral for now.' } });
  });
  it('still answers with plain JSON when no stream is asked for, and when there were no steps', async () => {
    const b = await boot({ ai: ai(['Read the market']) } as never); const j = (await (await post(b, 'application/json')).json()) as { answer: string }; expect(j.answer).toBe('Neutral for now.');
    const none = await boot({ ai: ai([]) } as never); const r = await post(none, 'application/x-ndjson'); expect(r.headers.get('content-type')).toContain('application/json'); expect(((await r.json()) as { answer: string }).answer).toBe('Neutral for now.');
  });
  it('an error after the first step arrives as the final line with its status', async () => {
    const bad = { ...ai(['Read the market']), agent: async (_q: string, _h: unknown, _ip: string, _s: unknown, onStep?: (s: string) => void) => { onStep?.('Read the market'); const { AiError } = await import('./ai.js'); throw new AiError('BUSY', 'The AI is busy.'); } };
    const b = await boot({ ai: bad } as never); const lines = (await (await post(b, 'application/x-ndjson')).text()).trim().split('\n').map((l) => JSON.parse(l)); expect(lines[0]).toEqual({ step: 'Read the market' }); expect(lines.at(-1).status).toBeGreaterThanOrEqual(500); expect(lines.at(-1).final.error).toContain('busy');
  });
});

describe('bitcoin ticks use the same live routes', () => {
  const T = Date.UTC(2026, 11, 13, 9, 0); const tk = (price: number) => ({ price, at: 1, candle: { time: T, open: price, high: price, low: price, close: price } });
  const feed = (price: number) => { const subs = new Set<(t: any) => void>(); return { subs, feed: { subscribe: (cb: (t: any) => void) => { subs.add(cb); return () => { subs.delete(cb); }; }, start() {}, stop() {}, status: () => ({ state: 'live' as const, ticks: 3, lastAt: 1 }), latest: () => tk(price) } }; };
  it('serves bitcoin ticks (market open on a Sunday) and keeps gold on its own feed', async () => {
    const gold = feed(2405), btc = feed(48700.5); const b = await boot({ ticks: { XAUUSD: gold.feed, BTCUSD: btc.feed }, history: async (_tf: string, _l: number, sym?: string) => [{ time: T, open: sym === 'BTCUSD' ? 48600 : 2400, high: 49000, low: 2399, close: 1 }], now: () => T + 60_000 } as never);
    const j = (await (await fetch(`${b}/api/live?symbol=BTCUSD`)).json()) as { source: string; fast: boolean; candle: { open: number; close: number } }; expect(j).toMatchObject({ source: 'ticks', fast: true }); expect(j.candle).toMatchObject({ open: 48700.5, close: 48700.5 });
    const g = (await (await fetch(`${b}/api/live`)).json()) as { candle: { close: number } }; expect(g.candle.close).toBe(2405);
    const st = (await (await fetch(`${b}/api/status`)).json()) as { feeds: Record<string, string> }; expect(st.feeds).toEqual({ XAUUSD: 'live', BTCUSD: 'live' });
  });
  it('streams bitcoin on its own channel, and 404s a market with no feed', async () => {
    const btc = feed(48700.5); const b = await boot({ ticks: { BTCUSD: btc.feed }, history: async () => [{ time: T, open: 1, high: 2, low: 1, close: 1 }], now: () => T + 60_000 } as never);
    const ac = new AbortController(); const res = await fetch(`${b}/api/live/stream?symbol=BTCUSD`, { signal: ac.signal }); expect(res.status).toBe(200); const rd = res.body!.getReader(); let txt = ''; while (!txt.includes('data: ')) { const { value } = await rd.read(); txt += new TextDecoder().decode(value); } ac.abort(); expect(txt).toContain('48700.5');
    expect((await fetch(`${b}/api/live/stream`)).status).toBe(404); expect((await fetch(`${b}/api/live/stream?symbol=NOPEUSD`)).status).toBe(400);
  });
});

describe('the agent on bitcoin reads the chart\'s own data', () => {
  const c = (t: number) => ({ time: t, open: 48000, high: 48100, low: 47900, close: 48050 });
  const post = (b: string) => fetch(`${b}/api/ai/agent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'bwenge' }, body: JSON.stringify({ question: 'draw zones', symbol: 'BTCUSD' }) });
  const ai = (ran: { n: number }) => ({ agent: async () => { ran.n++; return { answer: 'ok', unverified: [], steps: [] }; }, chat: async () => ({}), analyse: async () => ({}), explain: async () => ({}) });
  it('gives the agent the same cached candles the chart loaded (one vendor call per timeframe, not a second burst)', async () => {
    const calls: string[] = [], ran = { n: 0 }; let got: string[] = [];
    const b = await boot({ ai: ai(ran), history: async (tf: string, _l: number, sym?: string) => { calls.push(`${sym}:${tf}`); return [c(1)]; }, warm: async (_s: string, get: (tf: string) => Promise<unknown[]>) => { for (const tf of ['M15', 'H1', 'H4', 'D1']) got.push(`${tf}:${(await get(tf)).length}`); } } as never);
    await fetch(`${b}/api/history?tf=M15&symbol=BTCUSD`); await fetch(`${b}/api/history?tf=H1&symbol=BTCUSD`); expect((await post(b)).status).toBe(200); expect(ran.n).toBe(1); expect(got).toEqual(['M15:1', 'H1:1', 'H4:1', 'D1:1']); expect(calls.sort()).toEqual(['BTCUSD:D1', 'BTCUSD:H1', 'BTCUSD:H4', 'BTCUSD:M15']);
  });
  it('says plainly that the data is not loaded (and does not call the AI or charge) when there is none', async () => {
    const ran = { n: 0 }; const err = Object.assign(new Error('limit'), { code: 'RATE_LIMIT' });
    const b = await boot({ ai: ai(ran), history: async () => { throw err; }, warm: async (_s: string, get: (tf: string) => Promise<unknown[]>) => { await get('M15'); } } as never); const r = await post(b); expect(r.status).toBe(503); expect(((await r.json()) as { error: string }).error).toContain('rate limiting'); expect(ran.n).toBe(0);
  });
});

describe('memory and outlook per market', () => {
  it('asks the outlook for the market in the query (gold by default), warms bitcoin first, and refuses an unknown market', async () => {
    const asked: string[] = [], warmed: string[] = []; const o = (s: string) => ({ buy: { chance: 0.5, expectedR: 0, base: 0.4 }, sell: { chance: 0.4, expectedR: 0, base: 0.4 }, lean: 'none' as const, quality: { buy: { verdict: 'weak' as const, auc: 0.5, testSize: 1, spread: 0, brier: 0, baseBrier: 0, text: '' }, sell: { verdict: 'weak' as const, auc: 0.5, testSize: 1, spread: 0, brier: 0, baseBrier: 0, text: '' } }, asOf: 1, price: s === 'BTCUSD' ? 48000 : 2400, moves: 9 });
    const b = await boot({ outlook: (s: string) => { asked.push(s); return o(s); }, warm: async (s: string) => { warmed.push(s); }, history: async () => [] } as never);
    expect(((await (await fetch(`${b}/api/outlook`)).json()) as { outlook: { price: number } }).outlook.price).toBe(2400); expect(((await (await fetch(`${b}/api/outlook?symbol=BTCUSD`)).json()) as { outlook: { price: number } }).outlook.price).toBe(48000);
    expect(asked).toEqual(['XAUUSD', 'BTCUSD']); expect(warmed).toEqual(['BTCUSD']); expect((await fetch(`${b}/api/outlook?symbol=NOPEUSD`)).status).toBe(400);
  });
  it('reports and exports each market\'s own book', async () => {
    const seen: string[] = []; const info = (s?: string) => { seen.push(`info:${s}`); return { size: s === 'BTCUSD' ? 700 : 9000, wins: 1, builtAt: 1, building: false }; }; const ev = (s?: string) => ({ verdict: 'weak' as const, trainSize: 1, testSize: 1, topHalfAvgR: 0, bottomHalfAvgR: 0, correlation: 0, text: s ?? '' });
    const b = await boot({ memory: { info, evaluate: ev, csv: (_w: boolean, book?: string, s?: string) => `csv:${book}:${s}`, moves: { info, evaluate: ev } } } as never);
    const j = (await (await fetch(`${b}/api/memory?symbol=BTCUSD`)).json()) as { moves: { size: number; check: { text: string } } }; expect(j.moves).toMatchObject({ size: 700, check: { text: 'BTCUSD' } }); expect(await (await fetch(`${b}/api/memory/export.csv?book=moves&symbol=BTCUSD`)).text()).toBe('csv:moves:BTCUSD'); expect(await (await fetch(`${b}/api/memory/export.csv?book=moves`)).text()).toBe('csv:moves:XAUUSD'); expect((await fetch(`${b}/api/memory?symbol=NOPE`)).status).toBe(400);
  });
});

describe('the chart opens instantly', () => {
  const rows = (n: number, close: number): Candle[] => Array.from({ length: n }, (_, i) => ({ time: i * 900_000, open: 1, high: 2, low: 0.5, close }));
  it('answers from the cache at once when it has just expired, asks the vendor in the background, and the next request has the fresh candles', async () => {
    let t = Date.UTC(2026, 11, 14, 10, 1), calls = 0, release: () => void = () => {}; const gate = new Promise<void>((ok) => { release = ok; });
    const b = await boot({ history: async () => { calls++; if (calls > 1) await gate; return rows(3, calls) as never; }, now: () => t } as never); expect(((await (await fetch(`${b}/api/history?tf=M15`)).json()) as { candles: Array<{ close: number }> }).candles[0]!.close).toBe(1);
    t += 20 * 60_000; const r = await fetch(`${b}/api/history?tf=M15`); expect(r.headers.get('x-bwenge-stale')).toBe('1'); expect(((await r.json()) as { candles: Array<{ close: number }> }).candles[0]!.close).toBe(1); expect(calls).toBe(2);
    release(); await new Promise((x) => setTimeout(x, 50)); const r2 = await fetch(`${b}/api/history?tf=M15`); expect(r2.headers.get('x-bwenge-stale')).toBeNull(); expect(((await r2.json()) as { candles: Array<{ close: number }> }).candles[0]!.close).toBe(2); expect(calls).toBe(2);
  });
  it('keeps the cache in a file, so the first chart after a restart is instant even if the vendor is down', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path'); const d = mkdtempSync(join(tmpdir(), 'hc-')), file = join(d, 'cache.json'); let t = Date.UTC(2026, 11, 14, 10, 1);
    const one = await boot({ history: async () => rows(4, 7) as never, now: () => t, cacheFile: file, cacheSaveMs: 10 } as never); await fetch(`${one}/api/history?tf=H1`); await new Promise((x) => setTimeout(x, 120));
    t += 3 * 3_600_000; const two = await boot({ history: async () => { throw Object.assign(new Error('rate'), { code: 'RATE_LIMIT' }); }, now: () => t, cacheFile: file } as never); const r = await fetch(`${two}/api/history?tf=H1`);
    expect(r.status).toBe(200); expect(r.headers.get('x-bwenge-stale')).toBe('1'); expect(((await r.json()) as { candles: unknown[] }).candles).toHaveLength(4); rmSync(d, { recursive: true, force: true });
  });
  it('keeps the charts people have looked at fresh on its own, one request at a time, so the next visit does not wait', async () => {
    let t = Date.UTC(2026, 11, 14, 10, 1), calls = 0; const b = await boot({ history: async () => { calls++; return rows(3, calls) as never; }, now: () => t, keepFresh: true, keepFreshMs: 20 } as never);
    await new Promise((x) => setTimeout(x, 600)); const startup = calls; expect(startup).toBe(10); await fetch(`${b}/api/history?tf=M15`); t += 20 * 60_000; await new Promise((x) => setTimeout(x, 400));
    expect(calls).toBeGreaterThan(startup); const r = await fetch(`${b}/api/history?tf=M15`); expect(r.headers.get('x-bwenge-stale')).toBeNull(); expect(calls - startup).toBeLessThanOrEqual(10);
  });
});

describe('compressed answers', () => {
  it('packs text for a browser that can read it, sends it plain to one that cannot, and leaves small answers and pictures alone', async () => {
    const { request } = await import('node:http'); const { brotliDecompressSync, gunzipSync } = await import('node:zlib'); const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
    const dir = mkdtempSync(join(tmpdir(), 'zip-')), code = 'let price = 1;\n'.repeat(500); mkdirSync(join(dir, 'assets')); writeFileSync(join(dir, 'index.html'), '<p>hi</p>'); writeFileSync(join(dir, 'assets', 'a.js'), code); writeFileSync(join(dir, 'p.png'), Buffer.alloc(5000));
    const app = createApp({ webRoot: dir, history: async () => Array.from({ length: 200 }, (_, i) => ({ time: i * 900_000, open: 1, high: 2, low: 1, close: 1 })) }), s = createServer((q, r) => void app(q, r)); await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok)); const port = (s.address() as { port: number }).port;
    const get = (path: string, accept?: string) => new Promise<{ how?: string; body: Buffer; keep?: unknown }>((ok) => { request({ port, host: '127.0.0.1', path, headers: accept ? { 'Accept-Encoding': accept } : {} }, (r) => { const b: Buffer[] = []; r.on('data', (d) => b.push(d)); r.on('end', () => ok({ how: r.headers['content-encoding'], body: Buffer.concat(b), keep: r.headers['x-keep'] })); }).end(); });
    const br = await get('/assets/a.js', 'gzip, deflate, br'), gz = await get('/assets/a.js', 'gzip'), plain = await get('/assets/a.js'), hist = await get('/api/history?tf=M15', 'gzip, br'), page = await get('/', 'gzip, br'), pic = await get('/p.png', 'gzip, br'); s.close();
    expect(br.how).toBe('br'); expect(brotliDecompressSync(br.body).toString()).toBe(code); expect(gz.how).toBe('gzip'); expect(gunzipSync(gz.body).toString()).toBe(code); expect(plain.how).toBeUndefined(); expect(plain.body.toString()).toBe(code); expect(br.keep).toBeUndefined();
    expect(hist.how).toBe('gzip'); expect(JSON.parse(gunzipSync(hist.body).toString()).candles).toHaveLength(200); expect(page.how).toBeUndefined(); expect(pic.how).toBeUndefined();
  });
});
