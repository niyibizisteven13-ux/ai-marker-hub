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
