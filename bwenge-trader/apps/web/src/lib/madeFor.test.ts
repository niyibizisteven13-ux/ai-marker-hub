import { describe, expect, it } from 'vitest';
import { madeFor } from './useAi.js';

const order = { direction: 'long' as const, entry: 1, stop: 0.5, target: 2, rr: 2, risk: 0.5, reason: '' }, plan = { direction: 'long' as const, entry: 1, stop: 0.5, targets: [2], rr: 2, rr2: null, risk: 0.5, reason: '' };
describe('an order in the chat', () => {
  it('keeps the market it was made for, not the one on the chart', () => {
    expect(madeFor({ symbol: 'BTCUSD', proposal: { ...order, symbol: 'BTCUSD' } }, 'XAUUSD').proposals?.[0]?.symbol).toBe('BTCUSD'); expect(madeFor({ proposal: order }, 'XAUUSD').proposals?.[0]?.symbol).toBe('XAUUSD');
    expect(madeFor({ parts: [{ symbol: 'XAUUSD', plan }, { symbol: 'BTCUSD', proposal: { ...order, symbol: 'BTCUSD' } }] }, 'EURUSD')).toMatchObject({ plans: [{ symbol: 'XAUUSD' }], proposals: [{ symbol: 'BTCUSD' }] }); expect(madeFor({}, 'XAUUSD')).toEqual({});
  });
});
