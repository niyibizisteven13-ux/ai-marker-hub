import { describe, expect, it } from 'vitest';
import { mapInterval, readChart, symbolFromTitle } from './tradingview.js';

const doc = (title: string, html = '') => ({ title, querySelector: (sel: string) => (html && sel.includes('header-toolbar-intervals') ? { getAttribute: (n: string) => (n === 'data-value' ? html : null), textContent: html } : null) }) as unknown as Document;
describe('TradingView page reader', () => {
  it('maps the interval labels TradingView uses', () => {
    expect(['1', '5', '15', '60', '240', '1D', 'D', '1h', '4h', '15m'].map(mapInterval)).toEqual(['M1', 'M5', 'M15', 'H1', 'H4', 'D1', 'D1', 'H1', 'H4', 'M15']);
    expect(mapInterval('1S')).toBeNull(); expect(mapInterval('1W')).toBeNull(); expect(mapInterval(null)).toBeNull(); expect(mapInterval('')).toBeNull();
  });
  it('reads the symbol from the page title, with or without an exchange prefix', () => {
    expect(symbolFromTitle('XAUUSD 2,345.67 ▲ +0.32% Unnamed')).toBe('XAUUSD'); expect(symbolFromTitle('OANDA:XAUUSD 2345.1')).toBe('XAUUSD'); expect(symbolFromTitle('GOLD 2345')).toBe('GOLD'); expect(symbolFromTitle('')).toBeNull(); expect(symbolFromTitle(null)).toBeNull();
  });
  it('knows gold from other symbols', () => {
    expect(readChart(doc('XAUUSD 2345 ▲', '15'), 'https://www.tradingview.com/chart/').gold).toBe(true);
    expect(readChart(doc('EURUSD 1.08', '15'), 'https://www.tradingview.com/chart/').gold).toBe(false);
  });
  it('falls back to the URL for the timeframe, and never throws on a page it does not understand', () => {
    expect(readChart(doc('XAUUSD 1'), 'https://www.tradingview.com/chart/abc/?interval=60').timeframe).toBe('H1');
    const broken = { get title(): string { throw new Error('boom'); }, querySelector() { throw new Error('boom'); } } as unknown as Document;
    expect(readChart(broken, 'not a url')).toEqual({ symbol: null, timeframe: null, gold: false });
  });
});
