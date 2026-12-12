import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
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
  it('asks for a password on pages and the API, but not on the health check', async () => {
    const b = await boot({ login: { user: 'trader', password: 'p@ss:word' } });
    expect((await fetch(b)).status).toBe(401); expect((await fetch(`${b}/api/status`)).status).toBe(401); expect((await fetch(`${b}/healthz`)).status).toBe(200);
    const auth = (u: string, p: string) => ({ headers: { Authorization: `Basic ${Buffer.from(`${u}:${p}`).toString('base64')}` } });
    expect((await fetch(b, auth('trader', 'p@ss:word'))).status).toBe(200); expect((await fetch(b, auth('trader', 'wrong'))).status).toBe(401); expect((await fetch(b, auth('x', 'p@ss:word'))).status).toBe(401);
    expect((await fetch(b)).headers.get('www-authenticate')).toContain('Basic');
  });
});
