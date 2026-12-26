import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTickHub, hyperliquidProtocol, krakenProtocol, type WsLike } from './ticks.js';

class Fake implements WsLike { onopen: any = null; onmessage: any = null; onclose: any = null; onerror: any = null; sent: any[] = []; closed = false; constructor(public url: string) {} send(d: string) { this.sent.push(JSON.parse(d)); } close() { this.closed = true; } say(o: unknown) { this.onmessage({ data: JSON.stringify(o) }); } bbo(coin: string, bid: string | null, ask: string | null, time: number) { this.say({ channel: 'bbo', data: { coin, time, bbo: [bid && { px: bid }, ask && { px: ask }] } }); } }
const T0 = Date.UTC(2026, 2, 11, 10, 0);
function rig(extra: object = {}) {
  const socks: Fake[] = [], timers: Array<() => void> = [], lines: string[] = []; let t = T0 + 1000;
  const hub = createTickHub({ protocol: hyperliquidProtocol, symbols: { XAUUSD: 'xyz:GOLD', BTCUSD: 'BTC' }, ws: (u) => { const s = new Fake(u); socks.push(s); return s; }, now: () => t, silentMs: 10_000, log: (m) => lines.push(m), setTimer: ((f: () => void) => { timers.push(f); return 0; }) as never, ...extra });
  return { hub, socks, timers, lines, at: (n: number) => { t = n; }, gold: hub.feed('XAUUSD'), btc: hub.feed('BTCUSD') };
}
afterEach(() => vi.useRealTimers());

describe('live prices', () => {
  it('opens one socket without any key and asks for every market', () => {
    const { hub, socks } = rig(); hub.start(); hub.start(); expect(socks).toHaveLength(1); expect(socks[0]!.url).toBe('wss://api.hyperliquid.xyz/ws'); socks[0]!.onopen();
    expect(socks[0]!.sent).toEqual(['xyz:GOLD', 'BTC'].flatMap((coin) => [{ method: 'subscribe', subscription: { type: 'bbo', coin } }, { method: 'subscribe', subscription: { type: 'candle', coin, interval: '1m' } }])); hub.stop();
  });
  it('takes the middle of bid and ask, sends each tick to its own market, and builds the forming 1- and 5-minute candles', () => {
    const { hub, socks, gold, btc } = rig(); hub.start(); const s = socks[0]!, seen: number[] = [], off = gold.subscribe((x) => seen.push(x.price));
    s.bbo('xyz:GOLD', '3643.9', '3644.1', T0 + 500); s.bbo('xyz:GOLD', '3646', '3646.2', T0 + 30_000); s.bbo('xyz:GOLD', '3641', '3641.2', T0 + 61_000); s.bbo('BTC', '49403', '49404', T0 + 1); s.bbo('OTHER', '1', '1', T0);
    expect(gold.latest()!.candle).toEqual({ time: T0, open: 3644, high: 3646.1, low: 3641.1, close: 3641.1 }); expect(gold.latest()!.candle1).toEqual({ time: T0 + 60_000, open: 3641.1, high: 3641.1, low: 3641.1, close: 3641.1 }); expect(btc.latest()!.price).toBe(49403.5);
    s.bbo('xyz:GOLD', '3650', '3650', T0 + 300_000); expect(gold.latest()!.candle).toMatchObject({ time: T0 + 300_000, open: 3650 }); off(); s.bbo('xyz:GOLD', '3651', '3651', T0 + 300_001); expect(seen).toEqual([3644, 3646.1, 3641.1, 3650]); hub.stop();
  });
  it('ignores an empty or crossed book, answers to pings and broken frames, and reports an error', () => {
    const { hub, socks, gold } = rig(); hub.start(); const s = socks[0]!; s.bbo('xyz:GOLD', null, '3644', T0); s.bbo('xyz:GOLD', '3645', '3644', T0); s.say({ channel: 'pong' }); s.onmessage({ data: 'nope' }); expect(gold.latest()).toBeNull(); s.say({ channel: 'error', data: 'bad coin' }); expect(gold.status()).toMatchObject({ state: 'error', error: 'bad coin' }); hub.stop();
  });
  it('leaves out ticks while a market is closed', () => { const { hub, socks, gold, btc } = rig({ isOpen: (id: string) => id === 'BTCUSD' }); hub.start(); socks[0]!.bbo('xyz:GOLD', '1', '1', T0); socks[0]!.bbo('BTC', '2', '2', T0); expect(gold.latest()).toBeNull(); expect(btc.latest()!.price).toBe(2); hub.stop(); });
  it('one quiet market does not silence the other', () => { const { hub, socks, gold, btc, at } = rig(); hub.start(); socks[0]!.bbo('xyz:GOLD', '1', '1', T0); at(T0 + 12_000); socks[0]!.bbo('BTC', '2', '2', T0); expect(gold.latest()).toBeNull(); expect(gold.status().state).toBe('silent'); expect(btc.latest()).not.toBeNull(); hub.stop(); });
  it('reconnects after a drop, and stops cleanly', () => { const { hub, socks, timers } = rig(); hub.start(); socks[0]!.onclose({}); expect(timers).toHaveLength(1); timers[0]!(); expect(socks).toHaveLength(2); hub.stop(); expect(socks[1]!.closed).toBe(true); socks[1]!.onclose?.({}); expect(timers).toHaveLength(1); });
  it('pings, and starts over when the line is dead but never closed', () => {
    vi.useFakeTimers(); const { hub, socks, timers, at } = rig({ pingMs: 1000 }); hub.start(); vi.advanceTimersByTime(1000); expect(socks[0]!.sent).toEqual([{ method: 'ping' }]);
    at(T0 + 10_000); vi.advanceTimersByTime(1000); expect(socks[0]!.closed).toBe(true); expect(timers).toHaveLength(1); timers[0]!(); expect(socks).toHaveLength(2); hub.stop();
  });
  it('reads Kraken currency pairs the same way when they are on', () => {
    expect(JSON.parse(krakenProtocol.subscribe(['AUD/USD'])[0]!).params).toEqual({ channel: 'ticker', symbol: ['AUD/USD'], event_trigger: 'bbo' });
    expect(krakenProtocol.parse(JSON.stringify({ channel: 'ticker', type: 'update', data: [{ symbol: 'AUD/USD', bid: 0.6514, ask: 0.6515, timestamp: '2026-03-11T10:00:00.5Z' }] })).ticks).toEqual([{ s: 'AUD/USD', p: 0.65145, t: T0 + 500 }]); expect(krakenProtocol.parse('{"channel":"heartbeat"}').ticks).toEqual([]);
  });
});
