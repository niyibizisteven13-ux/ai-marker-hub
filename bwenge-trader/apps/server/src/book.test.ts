import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBookFeed, type BookView } from './book.js';
import type { WsLike } from './ticks.js';

class Fake implements WsLike { onopen: any = null; onmessage: any = null; onclose: any = null; onerror: any = null; sent: any[] = []; closed = false; send(d: string) { this.sent.push(JSON.parse(d)); } close() { this.closed = true; } say(o: unknown) { this.onmessage({ data: JSON.stringify(o) }); } }
beforeEach(() => { vi.useFakeTimers(); }); afterEach(() => vi.useRealTimers());
const rig = () => { const socks: Fake[] = [], feed = createBookFeed({ ws: () => { const s = new Fake(); socks.push(s); return s; } }); return { feed, socks }; };
const book = (coin: string, bid: string, ask: string) => ({ channel: 'l2Book', data: { coin, time: 5, levels: [[{ px: bid, sz: '2', n: 1 }, { px: 'x', sz: '1' }], [{ px: ask, sz: '3', n: 1 }]] } });

describe('order book', () => {
  it('connects only while someone looks, and asks for book and trades', () => {
    const { feed, socks } = rig(); expect(socks).toHaveLength(0); const off = feed.watch('BTC', () => {}); socks[0]!.onopen(); expect(socks[0]!.sent.map((x) => [x.method, x.subscription.type, x.subscription.coin])).toEqual([['subscribe', 'l2Book', 'BTC'], ['subscribe', 'trades', 'BTC']]);
    off(); vi.advanceTimersByTime(7000); expect(socks[0]!.closed).toBe(false); vi.advanceTimersByTime(2000); expect(socks[0]!.closed).toBe(true); expect(feed.watching()).toEqual([]);
  });
  it('hands on clean levels and each trade once, newest first', () => {
    const { feed, socks } = rig(), got: BookView[] = []; feed.watch('BTC', (b) => got.push(b)); const s = socks[0]!; s.onopen(); s.say(book('BTC', '100', '101')); s.say(book('ETH', '1', '2')); s.onmessage({ data: '{bad' });
    s.say({ channel: 'trades', data: [{ coin: 'BTC', px: '100.5', sz: '1', side: 'B', time: 10, tid: 1 }, { coin: 'BTC', px: '100', sz: '2', side: 'A', time: 12, tid: 2 }] }); s.say({ channel: 'trades', data: [{ coin: 'BTC', px: '100', sz: '2', side: 'A', time: 12, tid: 2 }] }); vi.advanceTimersByTime(250);
    expect(got).toHaveLength(1); expect(got[0]).toEqual({ at: 5, bids: [[100, 2]], asks: [[101, 3]], trades: [[12, 100, 2, -1], [10, 100.5, 1, 1]] }); feed.stop();
  });
  it('two viewers share one line, a new market joins it, and a drop reconnects', () => {
    const { feed, socks } = rig(); const a = feed.watch('BTC', () => {}); feed.watch('BTC', () => {}); socks[0]!.onopen(); feed.watch('ETH', () => {}); expect(socks).toHaveLength(1); expect(socks[0]!.sent).toHaveLength(4); a(); vi.advanceTimersByTime(9000); expect(feed.watching()).toEqual(['BTC', 'ETH']);
    socks[0]!.onclose({}); vi.advanceTimersByTime(1100); expect(socks).toHaveLength(2); socks[1]!.onopen(); expect(socks[1]!.sent).toHaveLength(4); feed.stop(); expect(socks[1]!.closed).toBe(true);
  });
});
