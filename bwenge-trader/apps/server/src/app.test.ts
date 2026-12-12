import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { TF_MS, type Candle } from '@bwenge/engine';
import { createApp, validUntil, type AppOptions } from './app.js';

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
    const b = await boot(); expect(await (await fetch(`${b}/api/status`)).json()).toEqual({ live: false }); expect((await fetch(`${b}/api/history?tf=M15`)).status).toBe(503);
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
  const ticket = (email: string, o: { x?: number; j?: string; secret?: string } = {}) => { const body = Buffer.from(JSON.stringify({ e: email, n: '', x: o.x ?? Date.now() + 60_000, j: o.j ?? Math.random().toString(36).slice(2) })).toString('base64url'); return `${body}.${createHmac('sha256', o.secret ?? SECRET).update(body).digest('base64url')}`; };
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
