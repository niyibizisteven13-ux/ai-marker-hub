import { describe, expect, it } from 'vitest';
import { createTickFeed, type WsLike } from './ticks.js';

class Fake implements WsLike { onopen: any = null; onmessage: any = null; onclose: any = null; onerror: any = null; sent: string[] = []; closed = false; constructor(public url: string) {} send(d: string) { this.sent.push(d); } close() { this.closed = true; } say(o: unknown) { this.onmessage?.({ data: JSON.stringify(o) }); } }
const T0 = Date.UTC(2026, 2, 11, 10, 0);
function rig() { const socks: Fake[] = []; let t = T0 + 1000; const timers: Array<() => void> = []; const f = createTickFeed({ apiKey: 'k e/y', ws: (u) => { const s = new Fake(u); socks.push(s); return s; }, now: () => t, silentMs: 10_000, setTimer: ((fn: () => void) => { timers.push(fn); return 0 as never; }) as never }); return { f, socks, timers, at: (ms: number) => { t = ms; } }; }

describe('finnhub tick feed', () => {
  it('connects with the key (encoded), subscribes to gold, and builds the forming candle from ticks', () => {
    const { f, socks } = rig(); f.start(); const s = socks[0]!; expect(s.url).toBe('wss://ws.finnhub.io?token=k%20e%2Fy'); s.onopen(); expect(JSON.parse(s.sent[0]!)).toEqual({ type: 'subscribe', symbol: 'OANDA:XAU_USD' }); expect(f.latest()).toBeNull();
    s.say({ type: 'trade', data: [{ p: 2400, t: T0 + 500, v: 0 }, { p: 2402.5, t: T0 + 900 }, { p: 2399, t: T0 + 1500 }] }); const l = f.latest()!; expect(l.price).toBe(2399); expect(l.candle).toEqual({ time: T0, open: 2400, high: 2402.5, low: 2399, close: 2399 });
    s.say({ type: 'trade', data: [{ p: 2401, t: T0 + 300_500 }] }); expect(f.latest()!.candle).toEqual({ time: T0 + 300_000, open: 2401, high: 2401, low: 2401, close: 2401 }); expect(f.status()).toMatchObject({ state: 'live', ticks: 4 });
  });
  it('ignores pings, bad frames and bad prices, and reports a vendor error', () => {
    const { f, socks } = rig(); f.start(); const s = socks[0]!; s.say({ type: 'ping' }); s.onmessage({ data: 'not json' }); s.say({ type: 'trade', data: [{ p: 0, t: T0 }, { p: NaN, t: T0 }] }); expect(f.latest()).toBeNull(); s.say({ type: 'error', msg: 'Subscribing to a forbidden symbol' }); expect(f.status()).toMatchObject({ state: 'error', error: 'Subscribing to a forbidden symbol' });
  });
  it('goes quiet (null) when ticks stop, so the app falls back to the slower vendor', () => {
    const { f, socks, at } = rig(); f.start(); socks[0]!.say({ type: 'trade', data: [{ p: 2400, t: T0 }] }); expect(f.latest()).not.toBeNull(); at(T0 + 30_000); expect(f.latest()).toBeNull(); expect(f.status().state).toBe('silent');
  });
  it('reconnects after a drop, and stops cleanly', () => {
    const { f, socks, timers } = rig(); f.start(); socks[0]!.onclose(); expect(timers).toHaveLength(1); timers[0]!(); expect(socks).toHaveLength(2); f.stop(); expect(socks[1]!.closed).toBe(true); socks[1]!.onclose?.({}); expect(timers).toHaveLength(1); expect(f.status().state).toBe('off');
  });
});

describe('tick feed: listeners and the free price-endpoint fallback', () => {
  const quote = (c: number, t: number, ok = true) => (async () => ({ ok, status: ok ? 200 : 403, json: async () => ({ c, t }) })) as unknown as typeof fetch;
  it('tells subscribers about every tick, until they unsubscribe', () => {
    const { f, socks } = rig(); const seen: number[] = []; const off = f.subscribe((t) => seen.push(t.price)); f.start(); socks[0]!.say({ type: 'trade', data: [{ p: 2400, t: T0 }, { p: 2401, t: T0 + 10 }] }); off(); socks[0]!.say({ type: 'trade', data: [{ p: 2402, t: T0 + 20 }] }); expect(seen).toEqual([2400, 2401]);
  });
  it('polls the price endpoint while the socket is silent, counts only readings whose time moved, and skips a closed market', async () => {
    let t = T0 + 1000, open = true, seq = [[2400, 1], [2400, 1], [2401, 2]], i = 0; const timers: Array<() => void> = []; const f = createTickFeed({ apiKey: 'k', ws: () => new Fake('x'), now: () => t, silentMs: 10_000, setTimer: ((fn: () => void) => { timers.push(fn); return 0 as never; }) as never, rest: { fetcher: (async () => { const [c, ts] = seq[Math.min(i++, seq.length - 1)]!; return { ok: true, status: 200, json: async () => ({ c, t: ts }) }; }) as unknown as typeof fetch, isOpen: () => open } });
    f.start(); const run = async () => { const fn = timers.pop()!; await fn(); await new Promise((r) => setImmediate(r)); };
    await run(); expect(f.latest()!.price).toBe(2400); const n = f.status().ticks; await run(); expect(f.status().ticks).toBe(n); await run(); expect(f.latest()!.price).toBe(2401); open = false; const before = i; await run(); expect(i).toBe(before);
  });
  it('backs off to every five minutes when the endpoint refuses (plan without gold)', async () => {
    let t = T0 + 1000; const waits: number[] = []; const f = createTickFeed({ apiKey: 'k', ws: () => new Fake('x'), now: () => t, setTimer: ((fn: () => void, ms: number) => { waits.push(ms); (f as any).__fn = fn; return 0 as never; }) as never, rest: { fetcher: quote(0, 0, false) } }); f.start();
    for (let k = 0; k < 4; k++) { await (f as any).__fn(); await new Promise((r) => setImmediate(r)); } expect(waits.at(-1)).toBe(300_000); expect(f.latest()).toBeNull();
  });
});

describe('tick feed: journal lines', () => {
  it('writes one line when ticks start flowing (and again after a silence), not one per tick', () => {
    const lines: string[] = []; let t = T0 + 1000; const socks: Fake[] = []; const f = createTickFeed({ apiKey: 'SECRETKEY123', ws: (u) => { const s = new Fake(u); socks.push(s); return s; }, now: () => t, silentMs: 10_000, log: (m) => lines.push(m), setTimer: (() => 0) as never });
    f.start(); const s = socks[0]!; s.say({ type: 'trade', data: [{ p: 2400, t: T0 }] }); s.say({ type: 'trade', data: [{ p: 2401, t: T0 + 5 }] }); expect(lines.filter((l) => l.includes('live'))).toHaveLength(1); expect(lines.join()).toContain('2400');
    t += 60_000; s.say({ type: 'trade', data: [{ p: 2402, t: T0 + 60_000 }] }); expect(lines.filter((l) => l.includes('live'))).toHaveLength(2); expect(lines.join()).not.toContain('SECRETKEY123');
  });
});
