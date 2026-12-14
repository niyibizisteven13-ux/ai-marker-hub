import { describe, expect, it } from 'vitest';
import { CoinGeckoProvider, daysFor, samplesToCandles } from '../src/coingecko.js';

const NOW = Date.UTC(2026, 11, 14, 10, 2, 30), M5 = 300_000, H1 = 3_600_000;
function fake(opts: { status?: number; body?: any } = {}) {
  const urls: string[] = [];
  const f = async (u: string) => {
    urls.push(u); if (opts.status && opts.status !== 200) return { ok: false, status: opts.status, json: async () => ({ status: { error_message: 'nope' } }) };
    if (opts.body) return { ok: true, status: 200, json: async () => opts.body };
    const days = Number(new URL(u).searchParams.get('days')), step = days <= 1 ? M5 : days <= 90 ? H1 : 86_400_000, prices: number[][] = [];
    for (let t = NOW - days * 86_400_000; t <= NOW; t += step) prices.push([t + 7_000, 3700 + Math.sin(t / step) * 5]);
    return { ok: true, status: 200, json: async () => ({ prices }) };
  };
  return { f: f as any, urls };
}

describe('CoinGecko gold', () => {
  it('builds joined-up candles from price samples and drops the one still forming', () => {
    const c = samplesToCandles([[0, 10], [60_000, 12], [120_000, 9], [300_000, 11], [360_000, 13], [600_000, 14]], M5, 600_000 + 1);
    expect(c).toEqual([{ time: 0, open: 10, high: 12, low: 9, close: 9 }, { time: M5, open: 9, high: 13, low: 9, close: 13 }]);
  });
  it('asks for as many days as the timeframe needs, and refuses 1- and 3-minute candles', () => {
    expect(daysFor('M1', 100)).toBeNull(); expect(daysFor('M3', 100)).toBeNull();
    expect(daysFor('M5', 450)).toBe(1); expect(daysFor('M15', 450)).toBe(1);
    expect(daysFor('H1', 450)).toBe(20); expect(daysFor('H4', 450)).toBe(76); expect(daysFor('H4', 2000)).toBe(90);
    expect(daysFor('D1', 200)).toBe(201); expect(daysFor('D1', 2000)).toBe(365);
  });
  it('serves closed gold candles from PAX Gold, oldest first, and reuses one answer for a minute', async () => {
    const { f, urls } = fake(), p = new CoinGeckoProvider({ fetcher: f, now: () => NOW, spacingMs: 0 });
    const h1 = await p.history({ symbol: 'XAUUSD', timeframe: 'H1', limit: 100 });
    expect(h1).toHaveLength(100); expect(urls[0]).toContain('/coins/pax-gold/market_chart?vs_currency=usd&days=6');
    for (let i = 1; i < h1.length; i++) { expect(h1[i]!.time - h1[i - 1]!.time).toBe(H1); expect(h1[i]!.open).toBe(h1[i - 1]!.close); }
    expect(h1[h1.length - 1]!.time + H1).toBeLessThanOrEqual(NOW);
    const m5 = await p.history({ symbol: 'XAUUSD', timeframe: 'M5', limit: 50 }), m15 = await p.history({ symbol: 'XAUUSD', timeframe: 'M15', limit: 50 });
    expect(m5).toHaveLength(50); expect(m15.length).toBeGreaterThan(20); expect(urls).toHaveLength(2); // M5 and M15 share the one-day samples
  });
  it('is for gold only, and turns vendor problems into clear errors', async () => {
    const p = new CoinGeckoProvider({ fetcher: fake().f, now: () => NOW, spacingMs: 0 });
    await expect(p.history({ symbol: 'BTCUSD', timeframe: 'H1', limit: 10 })).rejects.toThrow(/gold only/);
    await expect(p.history({ symbol: 'XAUUSD', timeframe: 'M1', limit: 10 })).rejects.toThrow(/no M1/);
    await expect(new CoinGeckoProvider({ fetcher: fake({ status: 429 }).f, spacingMs: 0 }).history({ symbol: 'XAUUSD', timeframe: 'H1', limit: 10 })).rejects.toMatchObject({ code: 'RATE_LIMIT' });
    await expect(new CoinGeckoProvider({ fetcher: fake({ status: 401 }).f, spacingMs: 0 }).history({ symbol: 'XAUUSD', timeframe: 'H1', limit: 10 })).rejects.toThrow('nope');
  });
  it('reads the gold tokens and sends the key in the right header', async () => {
    const body = [{ id: 'pax-gold', current_price: 3692.48, price_change_percentage_24h: -0.3753, high_24h: 3712, low_24h: 3680, total_volume: 5.2e7, market_cap: 1.6e9, last_updated: '2026-12-14T10:00:00Z' }, { id: 'tether-gold', current_price: 3697.08, price_change_percentage_24h: -0.317, high_24h: null, low_24h: null, total_volume: 8e7, market_cap: 3e9, last_updated: 'x' }];
    const { f, urls } = fake({ body }), g = await new CoinGeckoProvider({ fetcher: f, now: () => NOW, spacingMs: 0 }).goldTokens();
    expect(urls[0]).toContain('/coins/markets?vs_currency=usd&ids=pax-gold,tether-gold');
    expect(g.tokens.map((t) => [t.symbol, t.price, t.high24h])).toEqual([['PAXG', 3692.48, 3712], ['XAUT', 3697.08, null]]);
    expect(g.tokens[1]!.updatedAt).toBe(NOW);
    const seen: string[] = []; const withKey = new CoinGeckoProvider({ apiKey: 'demo-key', spacingMs: 0 }); (withKey as any).fetcher = async (u: string) => { seen.push(u); return { ok: true, status: 200, json: async () => body }; };
    expect((withKey as any).headers['x-cg-demo-api-key']).toBe('demo-key'); expect(new CoinGeckoProvider({ apiKey: 'k', pro: true }) as any).toMatchObject({ base: 'https://pro-api.coingecko.com/api/v3' });
  });
});
