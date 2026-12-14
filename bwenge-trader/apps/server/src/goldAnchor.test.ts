import { describe, expect, it } from 'vitest';
import { createGoldAnchor } from './goldAnchor.js';
import { binanceBookProtocol, createTickHub, type WsLike } from './ticks.js';

const T0 = Date.UTC(2026, 11, 14, 10, 0);
class Fake implements WsLike { onopen: any = null; onmessage: any = null; onclose: any = null; onerror: any = null; sent: string[] = []; constructor(public url: string) {} send(d: string) { this.sent.push(d); } close() {} say(m: unknown) { this.onmessage?.({ data: JSON.stringify(m) }); } }

describe('gold anchor (PAX Gold moves, spot levels)', () => {
  it('gives nothing before it has measured the gap, then takes the gap off every token price', () => {
    let t = T0; const a = createGoldAnchor({ isOpen: () => true, now: () => t });
    a.record(2405, T0 - 2000); a.record(2406, T0); expect(a.adjust(2406)).toBeNull(); expect(a.stale()).toBe(true);
    expect(a.spot(2400, T0 + 500)).toBe(true); expect(a.status().gap).toBe(6); expect(a.adjust(2407.5)).toBe(2401.5); expect(a.stale()).toBe(false);
    // a later close moves the gap gently, not in one jump
    t = T0 + 900_000; a.record(2410, t - 1000); expect(a.spot(2406, t)).toBe(true); expect(a.status().gap).toBeCloseTo(5.2, 5);
  });
  it('stops while spot gold is closed, when the measurement is too old, and refuses a measurement it cannot match or trust', () => {
    let open = true, t = T0; const a = createGoldAnchor({ isOpen: () => open, now: () => t });
    a.record(2406, T0); a.spot(2400, T0); open = false; expect(a.adjust(2406)).toBeNull(); open = true; expect(a.adjust(2406)).toBe(2400);
    t = T0 + 46 * 60_000; expect(a.adjust(2406)).toBeNull(); expect(a.stale()).toBe(true);
    expect(a.spot(2400, T0 + 10 * 60_000)).toBe(false); // no token price near that time
    a.record(2600, t); expect(a.spot(2400, t)).toBe(false); // 8% apart: one price is wrong
  });
});

describe('Binance PAX Gold stream', () => {
  it('reads the best bid and ask (combined-stream frames), sends the mapped mid price and skips what the map refuses', () => {
    const p = binanceBookProtocol((_s, mid) => (mid > 2500 ? null : mid - 5), () => T0);
    expect(p.url()).toBe('wss://data-stream.binance.vision/stream?streams=paxgusdt@bookTicker'); expect(p.subscribe(['PAXGUSDT'])).toEqual([]);
    expect(p.parse(JSON.stringify({ stream: 'paxgusdt@bookTicker', data: { u: 1, s: 'PAXGUSDT', b: '2405.10', B: '1', a: '2405.90', A: '2' } }))).toEqual({ ticks: [{ s: 'PAXGUSDT', p: 2400.5, t: T0 }] });
    expect(p.parse(JSON.stringify({ data: { s: 'PAXGUSDT', b: '2600', a: '2601' } }))).toEqual({ ticks: [] });
    expect(p.parse(JSON.stringify({ data: { s: 'PAXGUSDT', b: '0', a: '1' } }))).toEqual({ ticks: [] });
  });
  it('drives the XAUUSD feed with spot-anchored prices through the tick hub', () => {
    const socks: Fake[] = []; let t = T0; const a = createGoldAnchor({ isOpen: () => true, now: () => t });
    const hub = createTickHub({ protocol: binanceBookProtocol((_s, mid, at) => { a.record(mid, at); return a.adjust(mid); }, () => t), symbols: { XAUUSD: 'PAXGUSDT' }, ws: (u) => { const s = new Fake(u); socks.push(s); return s; }, now: () => t, setTimer: (() => 0) as any });
    const feed = hub.feed('XAUUSD'), seen: number[] = []; feed.subscribe((k) => seen.push(k.price)); hub.start(); const s = socks[0]!; s.onopen(); expect(s.sent).toEqual([]);
    s.say({ data: { s: 'PAXGUSDT', b: '2405', a: '2407' } }); expect(seen).toEqual([]); // not measured yet
    a.spot(2400, t); t += 2000; s.say({ data: { s: 'PAXGUSDT', b: '2407', a: '2409' } }); expect(seen).toEqual([2402]); expect(feed.latest()!.candle.close).toBe(2402);
  });
});
