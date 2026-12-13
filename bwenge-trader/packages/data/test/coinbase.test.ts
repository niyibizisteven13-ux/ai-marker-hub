import { describe, expect, it } from 'vitest';
import { CoinbaseProvider } from '../src/coinbase.js';

const NOW = Date.UTC(2026, 11, 13, 10, 2, 30), M5 = 300_000;
/** A fake Coinbase: serves the candles inside [start, end) newest first, at most 300, like the real one. */
function fake(opts: { status?: number; rows?: any } = {}) {
  const urls: string[] = [];
  const f = async (u: string) => {
    urls.push(u); if (opts.status && opts.status !== 200) return { ok: false, status: opts.status, json: async () => ({ message: 'nope' }) };
    if (opts.rows) return { ok: true, status: 200, json: async () => opts.rows };
    const q = new URL(u).searchParams, g = Number(q.get('granularity')) * 1000, start = Date.parse(q.get('start')!), end = Date.parse(q.get('end')!), rows: number[][] = [];
    for (let t = Math.floor(end / g) * g; t >= start && rows.length < 300; t -= g) if (t < end) rows.push([t / 1000, 100 + (t / g) % 7, 110 + (t / g) % 7, 105, 106 + (t / g) % 5, 3]);
    return { ok: true, status: 200, json: async () => rows };
  };
  return { f: f as any, urls };
}
describe('Coinbase provider', () => {
  it('pages back to the limit (300 per request), returns closed candles oldest first and drops the one still forming', async () => {
    const { f, urls } = fake(); const c = await new CoinbaseProvider(f, () => NOW, 0).history({ symbol: 'BTCUSD', timeframe: 'M5', limit: 500 });
    expect(c).toHaveLength(500); expect(urls.length).toBe(2); expect(urls[0]).toContain('/products/BTC-USD/candles?granularity=300'); for (let i = 1; i < c.length; i++) expect(c[i]!.time - c[i - 1]!.time).toBe(M5);
    expect(c.at(-1)!.time + M5).toBeLessThanOrEqual(NOW); expect(c.at(-1)!.time).toBe(Math.floor(NOW / M5) * M5 - M5); expect(c[0]).toMatchObject({ volume: 3 }); expect(c.every((x) => x.high >= Math.max(x.open, x.close) && x.low <= Math.min(x.open, x.close))).toBe(true);
  });
  it('builds 4-hour candles from hourly ones (Coinbase has none), aligned to UTC, complete buckets only', async () => {
    const { f, urls } = fake(); const c = await new CoinbaseProvider(f, () => NOW, 0).history({ symbol: 'BTCUSD', timeframe: 'H4', limit: 50 });
    expect(urls[0]).toContain('granularity=3600'); expect(c).toHaveLength(50); expect(c.every((x) => x.time % 14_400_000 === 0)).toBe(true); expect(c.at(-1)!.time + 14_400_000).toBeLessThanOrEqual(NOW + 14_400_000);
  });
  it('serves daily, and reports rate limits, errors and junk with the right code', async () => {
    const d = await new CoinbaseProvider(fake().f, () => NOW, 0).history({ symbol: 'BTCUSD', timeframe: 'D1', limit: 30 }); expect(d).toHaveLength(30); expect(d.every((x) => x.time % 86_400_000 === 0)).toBe(true);
    await expect(new CoinbaseProvider(fake({ status: 429 }).f, () => NOW, 0).history({ symbol: 'BTCUSD', timeframe: 'M5' })).rejects.toMatchObject({ code: 'RATE_LIMIT' }); await expect(new CoinbaseProvider(fake({ status: 500 }).f, () => NOW, 0).history({ symbol: 'BTCUSD', timeframe: 'M5' })).rejects.toMatchObject({ code: 'BAD_RESPONSE' });
    await expect(new CoinbaseProvider(fake({ rows: { oops: 1 } }).f, () => NOW, 0).history({ symbol: 'BTCUSD', timeframe: 'M5' })).rejects.toMatchObject({ code: 'BAD_RESPONSE' }); await expect(new CoinbaseProvider(async () => { throw new Error('offline'); }, () => NOW, 0).history({ symbol: 'BTCUSD', timeframe: 'M5' })).rejects.toMatchObject({ code: 'NETWORK' });
    await expect(new CoinbaseProvider(fake().f, () => NOW, 0).history({ symbol: 'XAUUSD', timeframe: 'M5' })).rejects.toThrow(/No symbol mapping/);
  });
  it('skips rows that are not real prices', async () => {
    const rows = [[(NOW - 2 * M5) / 1000, 1, 2, 1, 2, 0], [(NOW - 3 * M5) / 1000, 'x', 2, 1, 2, 0], [(NOW - 4 * M5) / 1000, 0, 0, 0, 0, 0]]; const c = await new CoinbaseProvider(fake({ rows }).f, () => NOW, 0).history({ symbol: 'BTCUSD', timeframe: 'M5', limit: 5 }); expect(c).toHaveLength(1);
  });
});
