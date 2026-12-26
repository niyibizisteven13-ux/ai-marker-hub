import { describe, expect, it } from 'vitest';
import { TF_MS } from '@bwenge/engine';
import { BinanceArchive } from '../src/index.js';

const NOW = Date.UTC(2026, 11, 26, 10, 30), LISTED = Date.UTC(2017, 7, 17), M: Record<string, number> = { '1m': 60_000, '15m': 900_000, '1h': 3_600_000 };
function site(status = 200) {
  const urls: URL[] = []; const fetcher = (async (u: string) => { const url = new URL(u); urls.push(url); const q = url.searchParams, ms = M[q.get('interval')!]!, rows: unknown[] = []; for (let t = Math.max(LISTED, Number(q.get('startTime'))); t <= Number(q.get('endTime')) && rows.length < 1000; t += ms) rows.push([t, '10', '12', '9', '11', '5']); return { status, json: async () => (status === 200 ? rows : { code: -1003 }) }; }) as never;
  return { urls, a: new BinanceArchive({ fetcher, now: () => NOW }) };
}
describe('the crypto archive', () => {
  it('gives thousands of candles in order with none missing or twice, and never one that is still open', async () => {
    const { a, urls } = site(), c = await a.history({ symbol: 'BTCUSD', timeframe: 'M15', to: NOW, limit: 3500 }); expect(c).toHaveLength(3500); expect(c.every((x, i) => !i || x.time - c[i - 1]!.time === 900_000)).toBe(true); expect(c.at(-1)!.time + 900_000).toBeLessThanOrEqual(NOW); expect(urls).toHaveLength(4); expect(urls[0]!.searchParams.get('symbol')).toBe('BTCUSDT');
  });
  it('stops where the market began, builds the sizes the archive does not have, and leaves other markets alone', async () => {
    const { a, urls } = site(); expect((await a.history({ symbol: 'BTCUSD', timeframe: 'H1', to: LISTED + 5 * TF_MS.H1, limit: 1000 }))).toHaveLength(5);
    const m10 = await a.history({ symbol: 'BTCUSD', timeframe: 'M2', to: Date.UTC(2020, 0, 2), limit: 100 }); expect(m10).toHaveLength(100); expect(m10[1]!.time - m10[0]!.time).toBe(120_000); const n = urls.length; expect(await a.history({ symbol: 'XAUUSD', timeframe: 'H1', to: NOW, limit: 10 })).toEqual([]); expect(urls).toHaveLength(n);
  });
  it('goes quiet when it is told to slow down', async () => { const { a, urls } = site(429); await expect(a.history({ symbol: 'BTCUSD', timeframe: 'H1', to: NOW, limit: 10 })).rejects.toThrow(/slow down/); await expect(a.history({ symbol: 'BTCUSD', timeframe: 'H1', to: NOW, limit: 10 })).rejects.toThrow(/slow down/); expect(urls).toHaveLength(1); });
});
