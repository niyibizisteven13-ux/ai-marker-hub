import { describe, expect, it } from 'vitest';
import { DataProviderError, TwelveDataProvider } from '../src/twelvedata.js';

const ok = (values: unknown[]) => async () => ({ ok: true, status: 200, json: async () => ({ status: 'ok', values }) });
const NOW = Date.UTC(2024, 0, 2, 10, 7);
describe('TwelveDataProvider', () => {
  it('builds the request with the gold symbol, interval and key, and parses closed candles only', async () => {
    let url = '';
    const p = new TwelveDataProvider('KEY', async (u) => { url = u; return ok([
      { datetime: '2024-01-02 09:30:00', open: '2060.1', high: '2061', low: '2059', close: '2060.5' },
      { datetime: '2024-01-02 09:45:00', open: '2060.5', high: '2062', low: '2060', close: '2061.2' },
      { datetime: '2024-01-02 10:00:00', open: '2061.2', high: '2063', low: '2061', close: '2062' }, // still forming at 10:07
    ])(); }, () => NOW);
    const c = await p.history({ symbol: 'XAUUSD', timeframe: 'M15', limit: 3 });
    expect(c).toHaveLength(2); expect(c[0]).toEqual({ time: Date.UTC(2024, 0, 2, 9, 30), open: 2060.1, high: 2061, low: 2059, close: 2060.5 });
    expect(url).toContain('symbol=XAU%2FUSD'); expect(url).toContain('interval=15min'); expect(url).toContain('apikey=KEY'); expect(url).toContain('timezone=UTC'); expect(url).toContain('order=asc');
  });
  it('reads daily dates and skips rows it cannot read, and repairs a high below the body', async () => {
    const p = new TwelveDataProvider('K', ok([{ datetime: '2024-01-01', open: '10', high: '9', low: '8', close: '10.5' }, { datetime: 'bad', open: '1', high: '1', low: '1', close: '1' }]), () => NOW);
    const c = await p.history({ symbol: 'XAUUSD', timeframe: 'D1' }); expect(c).toHaveLength(1); expect(c[0]).toMatchObject({ time: Date.UTC(2024, 0, 1), high: 10.5, low: 8 });
  });
  it('explains auth, rate-limit and missing-key problems in plain words', async () => {
    const fail = (code: number) => new TwelveDataProvider('K', async () => ({ ok: true, status: 200, json: async () => ({ status: 'error', code, message: 'm' }) }));
    await expect(fail(401).history({ symbol: 'XAUUSD', timeframe: 'H1' })).rejects.toMatchObject({ code: 'AUTH' });
    await expect(fail(429).history({ symbol: 'XAUUSD', timeframe: 'H1' })).rejects.toMatchObject({ code: 'RATE_LIMIT' });
    await expect(new TwelveDataProvider(undefined).history({ symbol: 'XAUUSD', timeframe: 'H1' })).rejects.toBeInstanceOf(DataProviderError);
    await expect(new TwelveDataProvider('K', async () => { throw new Error('offline'); }).history({ symbol: 'XAUUSD', timeframe: 'H1' })).rejects.toMatchObject({ code: 'NETWORK' });
  });
  it('never puts the key in an error message', async () => {
    const p = new TwelveDataProvider('SECRETKEY', async () => { throw new Error('boom'); });
    try { await p.history({ symbol: 'XAUUSD', timeframe: 'H1' }); } catch (e) { expect(String((e as Error).message)).not.toContain('SECRETKEY'); }
  });
});
