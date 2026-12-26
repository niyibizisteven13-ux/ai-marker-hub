import { describe, expect, it } from 'vitest';
import { isOpenFor, isSymbolId, lotValue, marketOf, newsMatters, priceText, searchMarkets, specOf, statusFor, SYMBOLS, SYMBOL_IDS, tagNews, vendorSymbol } from '../src/index.js';

const at = (s: string) => Date.parse(`${s}Z`);
describe('markets', () => {
  it('names every market at a public feed and has sane costs', () => {
    expect(SYMBOL_IDS.length).toBeGreaterThanOrEqual(25);
    for (const s of Object.values(SYMBOLS)) { expect(s.vendor.hyperliquid ?? s.vendor.kraken).toBeTruthy(); expect(s.spread).toBeGreaterThan(0); expect(s.maxSpread).toBeGreaterThan(s.spread); expect(s.label).not.toMatch(/undefined/); }
    expect(vendorSymbol('hyperliquid', 'USDJPY')).toBe('xyz:JPY'); expect(vendorSymbol('hyperliquid', 'ETHUSD')).toBe('ETH'); expect(() => vendorSymbol('kraken', 'AAPL')).toThrow();
    expect(isSymbolId('constructor')).toBe(false);
  });
  it('turns a price move into dollars, also when the dollar comes first', () => {
    expect(lotValue('EURUSD', 1.1) * 0.0001).toBeCloseTo(10); expect(lotValue('USDJPY', 150) * 0.01).toBeCloseTo(6.667, 2); expect(lotValue('XAUUSD', 4000)).toBe(100); expect(lotValue('AAPL', 200)).toBe(1);
  });
  it('writes prices with the market\'s decimals', () => { expect(priceText('EURUSD', 1.1)).toBe('1.10000'); expect(priceText('BTCUSD', 88000, true)).toBe('88,000.00'); expect(marketOf('EURUSD').digits).toBe(5); expect(marketOf('XAUUSD')).not.toHaveProperty('digits'); });
  it('knows New York hours in winter and summer, holidays and early closes', () => {
    expect(isOpenFor('AAPL', at('2026-12-22T14:29:00'))).toBe(false); expect(isOpenFor('AAPL', at('2026-12-22T14:30:00'))).toBe(true); expect(isOpenFor('AAPL', at('2026-12-22T21:00:00'))).toBe(false);
    expect(isOpenFor('AAPL', at('2026-07-07T13:30:00'))).toBe(true); expect(isOpenFor('AAPL', at('2026-12-25T16:00:00'))).toBe(false); expect(isOpenFor('AAPL', at('2026-12-24T18:30:00'))).toBe(false); expect(isOpenFor('ETHUSD', at('2026-12-26T12:00:00'))).toBe(true); expect(isOpenFor('EURUSD', at('2026-12-26T12:00:00'))).toBe(false);
    expect(statusFor('AAPL', at('2026-12-25T16:00:00'))).toEqual({ open: false, changesAt: at('2026-12-28T14:30:00') });
  });
  it('finds a market by name, ticker or group', () => { expect(searchMarkets('eur')[0]).toBe('EURUSD'); expect(searchMarkets('eur/usd')).toEqual(['EURUSD']); expect(searchMarkets('apple')).toEqual(['AAPL']); expect(searchMarkets('crypto')).toContain('SOLUSD'); expect(searchMarkets('zzz')).toEqual([]); });
  it('ties headlines to markets', () => {
    expect(tagNews('Nvidia lifts outlook')).toEqual(['NVDA']); expect(tagNews('Fed holds rates')).toEqual(['USD']); expect(tagNews('An apple a day')).toEqual([]);
    expect(newsMatters(['USD'], specOf('EURUSD'))).toBe(true); expect(newsMatters(['USD'], specOf('AAPL'))).toBe(false); expect(newsMatters(['crypto'], specOf('SOLUSD'))).toBe(true); expect(newsMatters(['JPY'], specOf('EURUSD'))).toBe(false);
  });
});
