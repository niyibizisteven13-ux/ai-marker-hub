import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Signal } from '@bwenge/engine';
import { DEFAULT_SETTINGS } from '@bwenge/core';
import type { SymbolId } from '@bwenge/data';
import { SignalPanel } from './SignalPanel.js';

const signal = (over: Partial<Signal> = {}): Signal => ({ id: 's1', symbol: 'XAUUSD', timeframe: 'M15', time: 0, direction: 'long', entryPrice: 2400, stopLoss: 2395, takeProfits: [2410], riskReward: 2, confidence: 60, reasons: ['Demand zone'], tags: ['demand'], invalidationLevel: 2395, expiresAt: 1, status: 'triggered', ...over });
const text = (s: Signal, symbol: SymbolId, extra: object = {}) => renderToStaticMarkup(createElement(SignalPanel, { symbol, signal: s, analysis: null, settings: { ...DEFAULT_SETTINGS, accountSize: 10_000, riskPercent: 1 }, onCopy: () => {}, ...extra })).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('signal ticket', () => {
  it('sizes gold by 100 ounces a lot and bitcoin by one coin a lot', () => {
    expect(text(signal(), 'XAUUSD')).toMatch(/Size 0\.20? lot/);
    expect(text(signal({ symbol: 'BTCUSD', entryPrice: 100_000, stopLoss: 99_500, takeProfits: [101_000] }), 'BTCUSD')).toMatch(/Size 0\.20? BTC Risk \$100/);
  });
  it('offers a paper trade only while the signal is active', () => {
    const onPaper = () => {};
    expect(text(signal(), 'XAUUSD', { onPaper })).toContain('Paper trade'); expect(text(signal(), 'XAUUSD', { onPaper, followed: true })).toContain('On paper');
    expect(text(signal({ status: 'hit_sl' }), 'XAUUSD', { onPaper })).not.toContain('Paper trade'); expect(text(signal(), 'XAUUSD')).not.toContain('Paper trade');
  });
});
