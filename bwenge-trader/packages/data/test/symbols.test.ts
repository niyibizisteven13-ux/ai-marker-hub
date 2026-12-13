import { describe, expect, it } from 'vitest';
import { SYMBOLS, SYMBOL_IDS, isOpenFor, isSymbolId, specOf, statusFor, vendorSymbol } from '../src/index.js';

describe('symbols', () => {
  it('knows gold and bitcoin, and falls back to gold for anything else', () => {
    expect(SYMBOL_IDS).toEqual(['XAUUSD', 'BTCUSD']); expect(isSymbolId('BTCUSD')).toBe(true); expect(isSymbolId('EURUSD')).toBe(false); expect(specOf('nonsense').id).toBe('XAUUSD'); expect(specOf(undefined).contract).toBe(100); expect(SYMBOLS.BTCUSD.contract).toBe(1);
  });
  it('maps both to the data vendor', () => { expect(vendorSymbol('twelvedata', 'BTCUSD')).toBe('BTC/USD'); expect(vendorSymbol('twelvedata', 'XAUUSD')).toBe('XAU/USD'); });
  it('gold closes at the weekend, bitcoin never does', () => {
    const sat = Date.parse('2026-12-12T13:00:00Z'), wed = Date.parse('2026-12-09T10:00:00Z'); expect(isOpenFor('XAUUSD', sat)).toBe(false); expect(isOpenFor('BTCUSD', sat)).toBe(true); expect(isOpenFor('XAUUSD', wed)).toBe(true);
    expect(statusFor('BTCUSD', sat).open).toBe(true); expect(statusFor('XAUUSD', sat).open).toBe(false); expect(statusFor('XAUUSD', sat).changesAt).toBe(Date.parse('2026-12-13T23:00:00Z'));
  });
  it('gives bitcoin the same full feature set as gold', () => { expect(SYMBOLS.XAUUSD.full).toBe(true); expect(SYMBOLS.BTCUSD.full).toBe(true); });
});
