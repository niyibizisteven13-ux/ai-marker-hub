import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** Runs the real service worker file against a stand-in for the browser's worker scope and fires events at it. */
function boot() {
  const handlers: Record<string, (e: any) => void> = {}; const shown: Array<[string, any]> = []; const opened: string[] = []; let focused = 0;
  const self: any = {
    addEventListener: (n: string, h: (e: any) => void) => { handlers[n] = h; }, skipWaiting: () => {}, location: { origin: 'https://trader.example.org' },
    registration: { showNotification: async (t: string, o: any) => { shown.push([t, o]); } },
    clients: { claim: async () => {}, matchAll: async () => (focused === -1 ? [] : [{ focus: async () => { focused++; } }]), openWindow: async (u: string) => { opened.push(u); } },
  };
  new Function('self', 'caches', 'fetch', 'location', readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8'))(self, { open: async () => ({ addAll: async () => {}, put: async () => {} }), keys: async () => [], match: async () => undefined }, async () => ({}), self.location);
  const waits: Promise<unknown>[] = []; const ev = (extra: object) => ({ waitUntil: (p: Promise<unknown>) => waits.push(p), ...extra });
  return { handlers, shown, opened, focus: () => focused, ev, settle: () => Promise.all(waits), setNoWindows: () => { focused = -1; } };
}
describe('service worker push handling', () => {
  it('shows a notification with title, body, tag and the chart image', async () => {
    const w = boot(); w.handlers.push!(w.ev({ data: { json: () => ({ title: '▲ BUY XAUUSD 2308.60', body: 'SL 2304.34 · TP 2317.30', tag: 'bwenge-1', image: 'https://trader.example.org/snap/a.png' }) } })); await w.settle();
    expect(w.shown).toHaveLength(1); expect(w.shown[0]![0]).toBe('▲ BUY XAUUSD 2308.60'); expect(w.shown[0]![1]).toMatchObject({ body: 'SL 2304.34 · TP 2317.30', tag: 'bwenge-1', image: 'https://trader.example.org/snap/a.png', renotify: true });
  });
  it('ignores images from other sites, trims long text, and copes with a broken payload', async () => {
    const w = boot(); w.handlers.push!(w.ev({ data: { json: () => ({ title: 'x'.repeat(500), body: 'y'.repeat(900), image: 'https://evil.example.com/p.png' }) } })); w.handlers.push!(w.ev({ data: { json: () => { throw new Error('plain text'); } } })); w.handlers.push!(w.ev({ data: null })); await w.settle();
    expect(w.shown[0]![0].length).toBe(120); expect(w.shown[0]![1].body.length).toBe(300); expect(w.shown[0]![1].image).toBeUndefined(); expect(w.shown[1]![0]).toBe('Fidxtrade'); expect(w.shown).toHaveLength(3);
  });
  it('a tap focuses the open app or opens it', async () => {
    const w = boot(); let closed = false; w.handlers.notificationclick!(w.ev({ notification: { close: () => { closed = true; } } })); await w.settle(); expect(closed).toBe(true); expect(w.focus()).toBe(1);
    const n = boot(); n.setNoWindows(); n.handlers.notificationclick!(n.ev({ notification: { close: () => {} } })); await n.settle(); expect(n.opened).toEqual(['/']);
  });
  it('never caches API or chart-picture requests', async () => {
    const w = boot(); let responded = false; for (const p of ['/api/history?tf=M15', '/snap/abc.png']) w.handlers.fetch!({ request: { method: 'GET', url: `https://trader.example.org${p}` }, respondWith: () => { responded = true; } }); expect(responded).toBe(false);
  });
});

/** The worker with a real little cache and a server whose files can change. */
function shell(site: Record<string, { body: string; ok?: boolean; redirected?: boolean }>) {
  const store = new Map<string, any>(), path = (k: any) => new URL(typeof k === 'string' ? k : k.url, 'https://t.example').pathname, asked: string[] = [], handlers: Record<string, (e: any) => void> = {}; let down = false;
  const res = (body: string, x: { ok?: boolean; redirected?: boolean } = {}): any => ({ ok: x.ok ?? true, redirected: !!x.redirected, type: 'basic', text: async () => body, clone() { return res(body, x); } });
  const c = { match: async (k: any) => store.get(path(k))?.clone(), put: async (k: any, r: any) => { store.set(path(k), r); }, keys: async () => [...store.keys()].map((k) => ({ url: `https://t.example${k}` })), delete: async (k: any) => store.delete(path(k)) };
  const caches = { open: async () => c, keys: async () => ['fidxtrade-shell-v1'], match: c.match, delete: async () => true };
  const fetch = async (k: any) => { if (down) throw new TypeError('offline'); const p = path(k); asked.push(p); const f = site[p]; return f ? res(f.body, f) : res('', { ok: false }); };
  const self: any = { addEventListener: (n: string, h: any) => { handlers[n] = h; }, skipWaiting() {}, clients: { claim: async () => {} } };
  new Function('self', 'caches', 'fetch', 'location', 'Response', readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8'))(self, caches, fetch, { origin: 'https://t.example' }, class { constructor(b: string) { return res(b); } static error() { return res('', { ok: false }); } });
  const go = async (n: string, extra: object = {}) => { const waits: Promise<unknown>[] = []; let out: any; handlers[n]!({ waitUntil: (p: Promise<unknown>) => waits.push(p), respondWith: (p: any) => { out = p; }, ...extra }); const r = await out; await Promise.all(waits); return r ? (r.ok ? await r.text() : 'error') : undefined; };
  return { store, asked, site, offline: (x: boolean) => { down = x; }, install: () => go('install'), open: (p = '/') => go('fetch', { request: { method: 'GET', mode: 'navigate', url: `https://t.example${p}` } }), get: (p: string) => go('fetch', { request: { method: 'GET', mode: 'cors', url: `https://t.example${p}` } }) };
}
const v = (n: number) => ({ '/': { body: `page /assets/index-${n}.js` }, '/shell.json': { body: JSON.stringify({ entry: `/assets/index-${n}.js`, files: [`/assets/index-${n}.js`, '/assets/same.css'] }) }, [`/assets/index-${n}.js`]: { body: `code ${n}` }, '/assets/same.css': { body: 'css' } });
describe('the app opens from the device', () => {
  it('opens and runs without any connection once it is installed', async () => {
    const w = shell(v(1)); await w.install(); w.offline(true); expect(await w.open()).toContain('index-1'); expect(await w.open('/?open=signals')).toContain('index-1'); expect(await w.get('/assets/index-1.js')).toBe('code 1');
  });
  it('answers with the saved page, brings the new version in behind it and uses it the next time', async () => {
    const w = shell(v(1)); await w.install(); Object.assign(w.site, v(2)); w.asked.length = 0;
    expect(await w.open()).toContain('index-1'); expect(w.asked).not.toContain('/assets/same.css'); expect(await w.open()).toContain('index-2'); expect(await w.get('/assets/index-1.js')).toBe('code 1'); // a window still open on the old version keeps its files
    Object.assign(w.site, v(3)); await w.open(); expect(w.store.has('/assets/index-1.js')).toBe(false);
  });
  it('never puts half a version in place', async () => {
    const w = shell(v(1)); await w.install(); const next = v(2) as Record<string, any>; delete next['/assets/index-2.js']; Object.assign(w.site, next); await w.open(); expect(await w.open()).toContain('index-1');
    const x = shell(v(1)); await x.install(); Object.assign(x.site, v(2), { '/': { body: 'page /assets/index-1.js' } }); await x.open(); expect(await x.open()).toContain('index-1'); // the list and the page do not belong together yet
  });
  it('never keeps the sign-in page as the app, and leaves signing in to the server', async () => {
    const w = shell({ ...v(1), '/': { body: 'sign in', redirected: true } }); await w.install(); expect(w.store.has('/')).toBe(false); expect(await w.open('/login')).toBeUndefined(); expect(await w.open('/sso')).toBeUndefined();
    const s = shell({ ...v(1), '/shell.json': { body: '{"error":"Sign in required."}', ok: false } }); await s.install(); expect(s.store.size).toBe(0);
  });
});
