import { describe, expect, it } from 'vitest';
import { ended, orderAt, snapAt } from './liveMoney.js';
import type { PaperOrder } from './usePaper.js';

const order = (o: Partial<PaperOrder> = {}, direction: 'long' | 'short' = 'long', symbol = 'BTCUSD'): PaperOrder => ({ id: 'a', source: 'ai', signal: { id: 's', symbol, direction, entryPrice: 50_000, stopLoss: direction === 'long' ? 45_000 : 55_000, takeProfits: [60_000], riskReward: 2 }, lots: 0.02, riskAmount: 100, createdAt: 0, status: 'open', floatingPnl: 1, floatingR: 0.01, mark: { price: 50_100, each: 0.02, cost: 1 }, ...o });

describe('profit that moves with the market', () => {
  it('is what closing now would give, both ways, costs included', () => {
    expect(orderAt(order(), 51_000)).toMatchObject({ floatingPnl: 19, floatingR: 0.19, mark: { price: 51_000 } }); expect(orderAt(order(), 49_000).floatingPnl).toBe(-21); expect(orderAt(order({}, 'short'), 49_000).floatingPnl).toBe(19); expect(orderAt(order(), 50_000).floatingPnl).toBe(-1);
  });
  it('a waiting order learns the price and makes no money', () => { const o = orderAt(order({ status: 'pending', floatingPnl: null, floatingR: null, mark: { price: 1 } }), 51_000); expect(o.mark!.price).toBe(51_000); expect(o.floatingPnl).toBeNull(); });
  it('without a live price, the server’s own number stays', () => { for (const p of [null, 0]) expect(orderAt(order(), p)).toEqual(order()); const { mark: _m, ...old } = order(); expect(orderAt(old, 51_000)).toEqual(old); });
  it('each trade follows its own market, and the equity follows them all', () => {
    const s = snapAt({ balance: 10_000, equity: 1, floating: 1, open: [order(), order({ id: 'b' }, 'short', 'ETHUSD'), order({ id: 'c', status: 'pending', floatingPnl: null, mark: { price: 1 } })] }, (x) => (x === 'BTCUSD' ? 51_000 : null));
    expect(s.open.map((o) => o.floatingPnl)).toEqual([19, 1, null]); expect(s).toMatchObject({ floating: 20, equity: 10_020 });
  });
});
describe('how a finished order reads', () => {
  it('shows where it ended, and no money for one that never opened', () => {
    const done = (o: Partial<PaperOrder>) => ended(order({ status: 'closed', ...o }));
    expect(done({ outcome: 'manual', exit: 50_500 })).toEqual({ opened: true, exit: 50_500, word: 'Closed by you' }); expect(done({ outcome: 'manual', note: 'Closed by you at 50400.5' }).exit).toBe(50_400.5); expect(done({ outcome: 'tp' })).toMatchObject({ exit: 60_000, word: 'Target' }); expect(done({ outcome: 'sl', stop: { exit: 44_990 } }).exit).toBe(44_990);
    expect(done({ status: 'cancelled', outcome: 'cancelled' })).toMatchObject({ opened: false, exit: null }); expect(done({ outcome: 'expired' }).opened).toBe(false);
  });
});
