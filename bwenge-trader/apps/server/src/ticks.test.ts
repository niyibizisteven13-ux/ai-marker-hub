import { describe, expect, it } from 'vitest';
import { coinbaseProtocol, createTickFeed, createTickHub, type WsLike } from './ticks.js';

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
    for (let k = 0; k < 4; k++) { await (f as any).__fn(); await new Promise((r) => setImmediate(r)); } expect(waits.at(-1)).toBeGreaterThanOrEqual(3000); expect(f.latest()).toBeNull();
  });
});

describe('tick feed: journal lines', () => {
  it('writes one line when ticks start flowing (and again after a silence), not one per tick', () => {
    const lines: string[] = []; let t = T0 + 1000; const socks: Fake[] = []; const f = createTickFeed({ apiKey: 'SECRETKEY123', ws: (u) => { const s = new Fake(u); socks.push(s); return s; }, now: () => t, silentMs: 10_000, log: (m) => lines.push(m), setTimer: (() => 0) as never });
    f.start(); const s = socks[0]!; s.say({ type: 'trade', data: [{ p: 2400, t: T0 }] }); s.say({ type: 'trade', data: [{ p: 2401, t: T0 + 5 }] }); expect(lines.filter((l) => l.includes('live'))).toHaveLength(1); expect(lines.join()).toContain('2400');
    t += 60_000; s.say({ type: 'trade', data: [{ p: 2402, t: T0 + 60_000 }] }); expect(lines.filter((l) => l.includes('live'))).toHaveLength(2); expect(lines.join()).not.toContain('SECRETKEY123');
  });
});

describe('tick hub: gold and bitcoin on one socket', () => {
  const mkHub = () => { const socks: Fake[] = []; let t = T0 + 1000; const lines: string[] = []; const hub = createTickHub({ apiKey: 'K', symbols: { XAUUSD: 'OANDA:XAU_USD', BTCUSD: 'BINANCE:BTCUSDT' }, ws: (u) => { const s = new Fake(u); socks.push(s); return s; }, now: () => t, silentMs: 10_000, log: (m) => lines.push(m), setTimer: (() => 0) as never }); return { hub, socks, lines, at: (x: number) => { t = x; } }; };
  it('opens ONE socket, subscribes to both, and routes each tick to its own market', () => {
    const { hub, socks, lines } = mkHub(); const g = hub.feed('XAUUSD'), b = hub.feed('BTCUSD'); g.start(); b.start(); expect(socks).toHaveLength(1); socks[0]!.onopen(); expect(socks[0]!.sent.map((x) => JSON.parse(x).symbol)).toEqual(['OANDA:XAU_USD', 'BINANCE:BTCUSDT']);
    const seen: number[] = []; b.subscribe((t) => seen.push(t.price)); socks[0]!.say({ type: 'trade', data: [{ p: 2400, t: T0, s: 'OANDA:XAU_USD' }, { p: 48700.5, t: T0 + 1, s: 'BINANCE:BTCUSDT' }, { p: 1, t: T0, s: 'OTHER:THING' }, { p: 2, t: T0 }] });
    expect(g.latest()!.price).toBe(2400); expect(b.latest()!.price).toBe(48700.5); expect(b.latest()!.candle.open).toBe(48700.5); expect(seen).toEqual([48700.5]); expect(g.status().ticks).toBe(1); expect(lines.filter((l) => l.includes('live'))).toHaveLength(2); expect(lines.join()).toContain('BTCUSD live');
  });
  it('one market going quiet does not silence the other, and a vendor error marks both', () => {
    const { hub, socks, at } = mkHub(); const g = hub.feed('XAUUSD'), b = hub.feed('BTCUSD'); g.start(); socks[0]!.say({ type: 'trade', data: [{ p: 2400, t: T0, s: 'OANDA:XAU_USD' }, { p: 48000, t: T0, s: 'BINANCE:BTCUSDT' }] });
    at(T0 + 8000); socks[0]!.say({ type: 'trade', data: [{ p: 48010, t: T0 + 8000, s: 'BINANCE:BTCUSDT' }] }); at(T0 + 15_000); expect(g.latest()).toBeNull(); expect(b.latest()!.price).toBe(48010);
    socks[0]!.say({ type: 'error', msg: 'nope' }); expect(g.status().state).toBe('error'); expect(b.status().state).toBe('error');
  });
  it('polls the price endpoint per market, only the ones whose socket is silent, and backs off the one that refuses', async () => {
    const calls: string[] = []; let t = T0 + 1000; const timers: Array<() => void> = [];
    const hub = createTickHub({ apiKey: 'K', symbols: { XAUUSD: 'OANDA:XAU_USD', BTCUSD: 'BINANCE:BTCUSDT' }, ws: () => new Fake('x'), now: () => t, silentMs: 10_000, setTimer: ((fn: () => void) => { timers.push(fn); return 0 as never; }) as never,
      rest: { isOpen: (a) => a === 'BTCUSD', fetcher: (async (u: string) => { calls.push(decodeURIComponent(u.split('symbol=')[1]!.split('&')[0]!)); return { ok: true, status: 200, json: async () => ({ c: 48000 + calls.length, t: calls.length }) }; }) as unknown as typeof fetch } });
    hub.start(); for (let i = 0; i < 3; i++) { const fn = timers.pop()!; await fn(); await new Promise((r) => setImmediate(r)); t += 3000; }
    expect(calls.every((c) => c === 'BINANCE:BTCUSDT')).toBe(true); expect(calls.length).toBe(3); expect(hub.feed('BTCUSD').latest()!.price).toBeGreaterThan(48000); expect(hub.feed('XAUUSD').latest()).toBeNull();
  });
});

describe('tick feed: journal lines', () => {
  it('writes one line when ticks start flowing (and again after a silence), not one per tick', () => {
    const lines: string[] = []; let t = T0 + 1000; const socks: Fake[] = []; const f = createTickFeed({ apiKey: 'SECRETKEY123', ws: (u) => { const s = new Fake(u); socks.push(s); return s; }, now: () => t, silentMs: 10_000, log: (m) => lines.push(m), setTimer: (() => 0) as never });
    f.start(); const s = socks[0]!; s.say({ type: 'trade', data: [{ p: 2400, t: T0 }] }); s.say({ type: 'trade', data: [{ p: 2401, t: T0 + 5 }] }); expect(lines.filter((l) => l.includes('live'))).toHaveLength(1); expect(lines.join()).toContain('2400');
    t += 60_000; s.say({ type: 'trade', data: [{ p: 2402, t: T0 + 60_000 }] }); expect(lines.filter((l) => l.includes('live'))).toHaveLength(2); expect(lines.join()).not.toContain('SECRETKEY123');
  });
});

describe('Coinbase tick feed (no key)', () => {
  it('connects to the public feed, subscribes to the BTC-USD ticker, and builds the forming candle from each trade', () => {
    const socks: Fake[] = []; let t = T0 + 1000; const lines: string[] = [];
    const hub = createTickHub({ protocol: coinbaseProtocol, symbols: { BTCUSD: 'BTC-USD' }, ws: (u) => { const s = new Fake(u); socks.push(s); return s; }, now: () => t, log: (m) => lines.push(m), setTimer: (() => 0) as never }); const f = hub.feed('BTCUSD'); f.start();
    expect(socks[0]!.url).toBe('wss://ws-feed.exchange.coinbase.com'); socks[0]!.onopen(); expect(JSON.parse(socks[0]!.sent[0]!)).toEqual({ type: 'subscribe', product_ids: ['BTC-USD'], channels: ['ticker'] });
    const iso = (ms: number) => new Date(ms).toISOString(); socks[0]!.say({ type: 'subscriptions', channels: [] }); socks[0]!.say({ type: 'ticker', product_id: 'BTC-USD', price: '48700.50', time: iso(T0 + 100) }); socks[0]!.say({ type: 'ticker', product_id: 'BTC-USD', price: '48710.00', time: iso(T0 + 900) }); socks[0]!.say({ type: 'ticker', product_id: 'BTC-USD', price: '48695.25', time: iso(T0 + 2000) });
    expect(f.latest()!.candle).toEqual({ time: T0, open: 48700.5, high: 48710, low: 48695.25, close: 48695.25 }); expect(f.status().ticks).toBe(3); expect(lines.join()).toContain('BTCUSD live'); expect(lines.join()).toContain('coinbase');
    socks[0]!.say({ type: 'ticker', product_id: 'ETH-USD', price: '3000', time: iso(T0) }); expect(f.status().ticks).toBe(3); socks[0]!.say({ type: 'error', message: 'Failed to subscribe', reason: 'bad' }); expect(f.status()).toMatchObject({ state: 'error', error: 'Failed to subscribe' });
  });
});

describe('the 1-minute candle from ticks', () => {
  it('builds the forming M1 candle alongside the M5 one and starts a new minute at the boundary', () => {
    const { f, socks } = rig(); f.start(); const s = socks[0]!; s.say({ type: 'trade', data: [{ p: 2400, t: T0 + 1_000 }, { p: 2403, t: T0 + 30_000 }, { p: 2399, t: T0 + 59_000 }] });
    expect(f.latest()!.candle1).toEqual({ time: T0, open: 2400, high: 2403, low: 2399, close: 2399 }); expect(f.latest()!.candle).toEqual({ time: T0, open: 2400, high: 2403, low: 2399, close: 2399 });
    s.say({ type: 'trade', data: [{ p: 2401, t: T0 + 61_000 }] }); expect(f.latest()!.candle1).toEqual({ time: T0 + 60_000, open: 2401, high: 2401, low: 2401, close: 2401 }); expect(f.latest()!.candle).toMatchObject({ time: T0, high: 2403, close: 2401 });
  });
});
