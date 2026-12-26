import { describe, expect, it, vi } from 'vitest';
import { Budget, HyperliquidProvider, KrakenProvider, sourceOf, SYMBOL_IDS, SYMBOLS } from '../src/index.js';

const H = 3_600_000, M15 = 900_000, bar = (t: number, p = 100) => ({ t, T: t + 1, s: 'x', i: '15m', o: String(p), h: String(p + 1), l: String(p - 1), c: String(p), v: '5', n: 3 });
/** Answers like the exchange: every candle between the asked times, the forming one included. */
const vendor = (step: number, now: number) => { const calls: any[] = []; return { calls, fetcher: (async (_u: string, init: any) => { const { req } = JSON.parse(init.body); calls.push(req); const out: unknown[] = []; for (let t = Math.ceil(req.startTime / step) * step; t <= Math.min(now, req.endTime); t += step) out.push(bar(t)); return { ok: true, status: 200, json: async () => out.slice(-5000) }; }) as any }; };
const at = (s: string) => Date.parse(`${s}Z`);

describe('public feeds', () => {
  it('gives closed candles only, oldest first, with the exchange\'s name and no key', async () => {
    const now = at('2026-12-22T10:07:00'), v = vendor(M15, now), c = await new HyperliquidProvider({ fetcher: v.fetcher, now: () => now }).history({ symbol: 'XAUUSD', timeframe: 'M15', limit: 10 });
    expect(c).toHaveLength(10); expect(c.at(-1)).toEqual({ time: at('2026-12-22T09:45:00'), open: 100, high: 101, low: 99, close: 100, volume: 5 }); expect(v.calls[0]).toMatchObject({ coin: 'xyz:GOLD', interval: '15m' }); expect(JSON.stringify(v.calls)).not.toMatch(/key|token/i);
  });
  it('removes the weekend from gold, never from bitcoin, and looks further back when only closed hours are near', async () => {
    const now = at('2026-12-26T15:00:00'), v = vendor(M15, now), p = new HyperliquidProvider({ fetcher: v.fetcher, now: () => now });
    const gold = await p.history({ symbol: 'XAUUSD', timeframe: 'M15', limit: 5 }); expect(gold).toHaveLength(5); expect(gold.at(-1)!.time).toBe(at('2026-12-25T21:45:00')); expect((await p.history({ symbol: 'BTCUSD', timeframe: 'M15', limit: 5 })).at(-1)!.time).toBe(at('2026-12-26T14:45:00'));
  });
  it('shows a stock as its New York session, with hourly candles built inside it and no weekend days', async () => {
    const now = at('2026-12-22T22:00:00'), v = vendor(M15, now), p = new HyperliquidProvider({ fetcher: v.fetcher, now: () => now }), m = await p.history({ symbol: 'AAPL', timeframe: 'M15', limit: 26 });
    expect(m).toHaveLength(26); expect(m[0]!.time).toBe(at('2026-12-22T14:30:00')); expect(m.at(-1)!.time).toBe(at('2026-12-22T20:45:00')); expect((await p.history({ symbol: 'AAPL', timeframe: 'H1', limit: 3 })).at(-1)!.time).toBe(at('2026-12-22T20:00:00'));
    const d = vendor(24 * H, now), days = await new HyperliquidProvider({ fetcher: d.fetcher, now: () => now }).history({ symbol: 'AAPL', timeframe: 'D1', limit: 10 }); expect(days.every((c) => ![0, 6].includes(new Date(c.time).getUTCDay()))).toBe(true);
  });
  it('asks a closed market from its last open hour, once', async () => {
    const sat = Date.UTC(2026, 11, 26, 16), ends: number[] = [];
    const p = new HyperliquidProvider({ now: () => sat, fetcher: (async (_u: string, i: { body: string }) => { const { endTime } = JSON.parse(i.body).req; ends.push(endTime); return { ok: true, status: 200, json: async () => Array.from({ length: 50 }, (_, k) => ({ t: endTime - (k + 1) * 60_000, o: '1', h: '1', l: '1', c: '1', v: '1' })) }; }) as never });
    expect((await p.history({ symbol: 'EURUSD', timeframe: 'M1', limit: 10 })).length).toBe(10); expect(ends).toHaveLength(1); expect(sat - ends[0]!).toBeGreaterThan(12 * 3_600_000);
    await p.history({ symbol: 'BTCUSD', timeframe: 'M1', limit: 10 }); expect(ends[1]).toBe(sat);
  });
  it('says so when the exchange asks to slow down or sends nonsense', async () => {
    const p = (status: number, body: unknown) => new HyperliquidProvider({ fetcher: (async () => ({ ok: status < 400, status, json: async () => body })) as any }).history({ symbol: 'BTCUSD', timeframe: 'M5', limit: 5 });
    vi.useFakeTimers(); try { const slow = expect(p(429, null)).rejects.toMatchObject({ code: 'RATE_LIMIT' }); await vi.advanceTimersByTimeAsync(20_000); await slow; } finally { vi.useRealTimers(); } await expect(p(200, { nope: 1 })).rejects.toMatchObject({ code: 'BAD_RESPONSE' });
  });
  it('keeps requests inside the limit and lets a waiting person go first', async () => {
    vi.useFakeTimers(); try { const b = new Budget(600, Date.now, 100), done: string[] = []; void b.take(100).then(() => done.push('first')); void b.take(100).then(() => done.push('later')); void b.take(100, true).then(() => done.push('person')); await vi.advanceTimersByTimeAsync(0); expect(done).toEqual(['first']); await vi.advanceTimersByTimeAsync(10_050); expect(done).toEqual(['first', 'person']); await vi.advanceTimersByTimeAsync(10_050); expect(done).toEqual(['first', 'person', 'later']); } finally { vi.useRealTimers(); }
  });
  it('keeps some room so background work never makes a person wait', async () => {
    vi.useFakeTimers(); try { const b = new Budget(600, Date.now, 200, 80), done: string[] = []; for (const n of ['a', 'b', 'c']) void b.take(60).then(() => done.push(n)); await vi.advanceTimersByTimeAsync(0); expect(done).toEqual(['a', 'b']); void b.take(70, true).then(() => done.push('person')); await vi.advanceTimersByTimeAsync(0); expect(done).toEqual(['a', 'b', 'person']); } finally { vi.useRealTimers(); }
  });
  it('uses Kraken only when it was turned on', async () => {
    expect(sourceOf('AUDUSD')).toBeNull(); expect(sourceOf('AUDUSD', true)).toBe('kraken'); expect(sourceOf('EURUSD')).toBe('hyperliquid'); expect(sourceOf('XAUUSD', true)).toBe('hyperliquid'); for (const id of SYMBOL_IDS) expect(sourceOf(id, true)).toBeTruthy(); expect(Object.values(SYMBOLS).filter((s) => sourceOf(s.id)).length).toBeGreaterThanOrEqual(40);
    const now = at('2026-12-22T10:07:00'), row = (t: number) => [t / 1000, '0.65', '0.66', '0.64', '0.651', '0.65', '10', 4]; let url = '';
    const c = await new KrakenProvider({ now: () => now, fetcher: (async (u: string) => { url = u; return { ok: true, status: 200, json: async () => ({ error: [], result: { last: 1, ZAUDZUSD: [row(at('2026-12-22T09:45:00')), row(at('2026-12-22T10:00:00'))] } }) }; }) as any }).history({ symbol: 'AUDUSD', timeframe: 'M15', limit: 10 }); expect(url).toContain('pair=AUDUSD&interval=15'); expect(c).toHaveLength(1);
  });
});
