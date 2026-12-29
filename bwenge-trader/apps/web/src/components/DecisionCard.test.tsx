import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DecisionOrders } from './DecisionCard.js';

const legs = [{ side: 'sell' as const, entry: 42_489, stop: 47_230.6, target: 1 }, { side: 'buy' as const, entry: 51_039, stop: 46_297.4, target: 2 }], text = (extra: object) => renderToStaticMarkup(createElement(DecisionOrders, { symbol: 'BTCUSD', legs, ...extra })).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
describe('orders of a decision', () => {
  it('shows both sides, the higher first, and says it is the demo account', () => { expect(text({ act: async () => null })).toBe(' Buy above 51,039.00 Stop 46,297.40 Sell below 42,489.00 Stop 47,230.60 Place on demo '); });
  it('has no button while the orders wait, or without an account', () => { expect(text({ waiting: true, act: async () => null })).toContain('Waiting on your demo account'); expect(text({})).not.toContain('Place'); });
});
