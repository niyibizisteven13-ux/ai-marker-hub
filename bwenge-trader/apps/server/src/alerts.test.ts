import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@bwenge/core';
import type { CandleSet, Timeframe } from '@bwenge/engine';
import type { MailInput, PushPayload, PushSubscription, SendResult } from '@bwenge/notify';
import { createApp, type AlertsApi } from './app.js';
import { Scanner } from './scanner.js';
import { JsonStore } from './store.js';
import { longScenario } from '../../../packages/engine/test/scenario.js';

const sc = longScenario(); const T = sc.m15.at(-1)!.time + 900_000 + 10_000;
const sub = (n: number): PushSubscription => ({ endpoint: `https://fcm.googleapis.com/fcm/send/dev${n}`, keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' } });
function rig(opts: { pushResult?: SendResult; mailOk?: boolean; subs?: PushSubscription[]; store?: JsonStore } = {}) {
  let count = sc.m15.length - 1; let now = T; const pushed: PushPayload[] = []; const mails: MailInput[] = [];
  const store = opts.store ?? new JsonStore(join(mkdtempSync(join(tmpdir(), 'bw-state-')), 'state.json'));
  if (opts.subs) { const st = store.load(); st.subs = opts.subs; store.save(st); }
  const history = async (tf: Timeframe): Promise<NonNullable<CandleSet[Timeframe]>> => (tf === 'M15' ? sc.m15.slice(0, count) : tf === 'H1' ? sc.h1 : []);
  const scanner = new Scanner({ history, settings: { ...DEFAULT_SETTINGS, sessions: { asia: true, london: true, newyork: true } }, store, kinds: ['created', 'triggered', 'hit_tp', 'hit_sl'], baseUrl: 'https://trader.example.org', now: () => now,
    push: async (_s, p) => { pushed.push(p); return opts.pushResult ?? 'ok'; }, mail: async (m) => { mails.push(m); return opts.mailOk ?? true; }, emailTo: ['me@example.org'] });
  return { scanner, store, pushed, mails, advance: (n = 1) => { count = Math.min(sc.m15.length, count + n); now += 16 * 60_000; } };
}

describe('scanner', () => {
  it('learns history silently, then alerts once on a new signal, on every channel, with a chart', async () => {
    const r = rig({ subs: [sub(1), sub(2)] });
    expect((await r.scanner.tick()).events).toBe(0); expect(r.pushed).toHaveLength(0);
    r.advance(); const t = await r.scanner.tick(); expect(t.events).toBe(1); expect(r.pushed).toHaveLength(2); expect(r.mails).toHaveLength(1);
    expect(r.pushed[0]).toMatchObject({ title: '▲ BUY XAUUSD 2308.60', tag: expect.stringContaining('bwenge-') }); expect(r.pushed[0]!.image).toMatch(/^https:\/\/trader\.example\.org\/snap\/.+\.png$/);
    expect(r.mails[0]!.subject).toBe('Buy XAUUSD at 2308.60'); expect(r.mails[0]!.png && r.mails[0]!.png.length).toBeGreaterThan(5000); expect(r.mails[0]!.html).toContain('cid:chart');
    expect((await r.scanner.tick()).events).toBe(0); expect(r.pushed).toHaveLength(2); // same candles: nothing more
  });
  it('never repeats an alert after a restart', async () => {
    const r = rig({ subs: [sub(1)] }); await r.scanner.tick(); r.advance(); await r.scanner.tick(); expect(r.pushed).toHaveLength(1);
    const again = rig({ store: r.store, subs: [sub(1)] }); again.advance(); await again.scanner.tick(); await again.scanner.tick(); expect(again.pushed).toHaveLength(0); expect(again.mails).toHaveLength(0);
  });
  it('retries a failed delivery a few times, then stops, and drops dead subscriptions', async () => {
    const r = rig({ pushResult: 'error', mailOk: false, subs: [sub(1)] }); await r.scanner.tick(); r.advance(); await r.scanner.tick(); expect(r.store.load().outbox).toHaveLength(1);
    await r.scanner.tick(); await r.scanner.tick(); expect(r.pushed.length).toBe(3); await r.scanner.tick(); expect(r.pushed.length).toBe(3); expect(r.store.load().outbox).toHaveLength(0);
    const gone = rig({ pushResult: 'gone', subs: [sub(1)] }); await gone.scanner.tick(); gone.advance(); await gone.scanner.tick(); expect(gone.store.load().subs).toHaveLength(0);
  });
  it('serves the chart picture only for the right token', async () => {
    const r = rig({ subs: [sub(1)] }); await r.scanner.tick(); r.advance(); await r.scanner.tick();
    const url = r.pushed[0]!.image!; const token = url.split('/snap/')[1]!.replace(/\.png$/, '');
    expect(r.scanner.snapshotByToken(token)?.length).toBeGreaterThan(5000);
    expect(r.scanner.snapshotByToken(token.replace(/.$/, (c) => (c === 'a' ? 'b' : 'a')))).toBeNull(); expect(r.scanner.snapshotByToken('x.y')).toBeNull(); expect(r.scanner.snapshotByToken('')).toBeNull();
  });
  it('with no channels it does not pile up retries', async () => {
    const store = new JsonStore(join(mkdtempSync(join(tmpdir(), 'bw-state-')), 's.json')); const r = rig({ store }); await r.scanner.tick(); r.advance(); const t = await r.scanner.tick(); expect(t.events).toBe(1); expect(store.load().outbox).toHaveLength(0);
  });
});

describe('alert routes', () => {
  const servers: Server[] = []; afterEach(() => { for (const s of servers.splice(0)) s.close(); });
  async function boot() {
    const subs: PushSubscription[] = []; const api: AlertsApi = { publicKey: 'PUBKEY', email: true, kinds: ['created'], subscribe: (s) => { if (subs.length >= 2) return 'full'; subs.push(s); return 'ok'; }, unsubscribe: (e) => { const i = subs.findIndex((x) => x.endpoint === e); if (i >= 0) subs.splice(i, 1); }, test: async () => 'ok', snapshot: (t) => (t === 'good-token-1234567890' ? new Uint8Array([137, 80, 78, 71]) : null) };
    const app = createApp({ webRoot: tmpdir(), alerts: api, history: async () => [] }); const s = createServer((q, r) => void app(q, r)); await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok)); servers.push(s);
    return { base: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, subs };
  }
  const post = (base: string, path: string, body: unknown, header = true) => fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(header ? { 'X-Requested-With': 'bwenge' } : {}) }, body: JSON.stringify(body) });
  it('reports what is configured, without secrets', async () => { const { base } = await boot(); expect(await (await fetch(`${base}/api/alerts/status`)).json()).toEqual({ push: true, key: 'PUBKEY', email: true, kinds: ['created'], ai: false }); });
  it('subscribes, unsubscribes and tests, and refuses bad subscriptions and cross-site posts', async () => {
    const { base, subs } = await boot();
    expect((await post(base, '/api/push/subscribe', { subscription: sub(1) })).status).toBe(200); expect(subs).toHaveLength(1);
    expect((await post(base, '/api/push/subscribe', { subscription: { endpoint: 'https://evil.example.com/x', keys: sub(1).keys } })).status).toBe(400);
    expect((await post(base, '/api/push/subscribe', { subscription: sub(2) }, false)).status).toBe(403); expect(subs).toHaveLength(1);
    expect((await post(base, '/api/push/subscribe', { subscription: sub(2) })).status).toBe(200); expect((await post(base, '/api/push/subscribe', { subscription: sub(3) })).status).toBe(409);
    expect((await post(base, '/api/push/test', { subscription: sub(1) })).status).toBe(200);
    expect((await post(base, '/api/push/unsubscribe', { endpoint: sub(1).endpoint })).status).toBe(200); expect(subs).toHaveLength(1);
    const big = await fetch(`${base}/api/push/subscribe`, { method: 'POST', headers: { 'X-Requested-With': 'bwenge' }, body: 'x'.repeat(20000) }).catch(() => null); expect(big === null || big.status === 400).toBe(true);
  });
  it('limits tests to three a minute', async () => { const { base } = await boot(); const codes: number[] = []; for (let i = 0; i < 5; i++) codes.push((await post(base, '/api/push/test', { subscription: sub(1) })).status); expect(codes).toEqual([200, 200, 200, 429, 429]); });
  it('serves a chart picture for a valid token without a login, and 404 otherwise', async () => {
    const { base } = await boot(); const ok = await fetch(`${base}/snap/good-token-1234567890.png`); expect(ok.status).toBe(200); expect(ok.headers.get('content-type')).toBe('image/png'); expect((await fetch(`${base}/snap/wrong-token-1234567890.png`)).status).toBe(404);
  });
});
