import { describe, expect, it } from 'vitest';
import { emptyRun, type RunState } from '@bwenge/core';
import type { Candle } from '@bwenge/engine';
import { createAnalyst } from './ai.js';
import { createLite } from './lite.js';
import { eachMarket, marketsFor, piecesOf, whichOne } from './perMarket.js';
import { followUp, lastPlan } from './talkMemory.js';

const PRICE: Record<string, number> = { XAUUSD: 3500, BTCUSD: 88_000, EURUSD: 1.16, XAGUSD: 60 }, at = (id: string) => PRICE[id] ?? 0, on = (q: string, here = 'XAUUSD') => marketsFor(q, here as 'XAUUSD', at);
describe('which market a request is for', () => {
  it('reads one request for each market, and keeps every number with its own', () => {
    expect(piecesOf('buy gold and sell bitcoin at 90,000 with stop 91,000')).toEqual([{ symbol: 'XAUUSD', q: 'buy gold' }, { symbol: 'BTCUSD', q: 'sell bitcoin at 90,000 with stop 91,000' }]);
    expect(piecesOf('sell gold with stop 3520 and target 3450, then buy silver')).toEqual([{ symbol: 'XAUUSD', q: 'sell gold with stop 3520 and target 3450' }, { symbol: 'XAGUSD', q: 'buy silver' }]);
    expect(piecesOf('buy gold and bitcoin').map((p) => p.q)).toEqual(['buy gold', 'buy bitcoin']); expect(piecesOf('plan a trade for gold and silver')[1]).toEqual({ symbol: 'XAGUSD', q: 'plan a trade for silver' });
  });
  it('sends an order, a plan or an alert to the market it names', () => {
    for (const q of ['buy bitcoin', 'plan a trade on bitcoin', 'alert me when bitcoin reaches 90000', 'sell bitcoin when it reaches 90000', 'set a buy stop and a sell stop on bitcoin']) expect(on(q), q).toEqual([{ symbol: 'BTCUSD', q }]);
    expect(on('buy gold and sell bitcoin')).toHaveLength(2); expect(on('buy gold and sell bitcoin', 'EURUSD')).toHaveLength(2);
  });
  it('leaves the rest as it was', () => { for (const q of ['buy gold', 'plan a trade', 'how is bitcoin moving', 'compare gold and bitcoin', 'why did bitcoin fall', 'open bitcoin', 'hi', 'what is a pip']) expect(on(q), q).toBeNull(); });
  it('never makes an order out of a market they said not to trade', () => { const p = on('do not buy gold, buy bitcoin'); expect(p?.some((x) => x.symbol === 'XAUUSD') ?? false).toBe(false); });
  it('an order beside a question about another market goes to the right one', () => { for (const here of ['XAUUSD', 'BTCUSD']) expect(on('buy gold and tell me how bitcoin is doing', here)?.map((p) => p.symbol)).toEqual(['XAUUSD', 'BTCUSD']); });
  it('asks when one order names two markets', () => { for (const q of ['buy gold or bitcoin', 'buy gold when bitcoin reaches 90000']) expect(whichOne(q, at), q).toContain('Gold and Bitcoin'); for (const q of ['buy gold and bitcoin', 'is gold or bitcoin better', 'buy gold', 'buy eur usd']) expect(whichOne(q, at), q).toBeNull(); });
  it('one market that fails does not take the other one with it', async () => {
    const r = await eachMarket([{ symbol: 'XAUUSD', q: 'a' }, { symbol: 'BTCUSD', q: 'b' }], async (p) => { if (p.symbol === 'XAUUSD') throw new Error('x'); return { answer: 'Done.', unverified: [] }; });
    expect(r.answer).toBe('**Gold**\nThat did not work. Try again.\n\n**Bitcoin**\nDone.'); expect(r.parts?.map((p) => p.symbol)).toEqual(['BTCUSD']);
  });
});

const WED = Date.UTC(2026, 5, 10, 14), M = 900_000, bars = (p: number): Candle[] => Array.from({ length: 200 }, (_, i) => ({ time: WED - (200 - i) * M, open: p, close: p, high: p * 1.001, low: p * 0.999, volume: 1 }));
const runOf = (id: string) => ({ ...emptyRun('M15'), updatedAt: WED, price: at(id), trends: { H1: 'up' }, bias: 'up', rejections: [], log: [], drawings: [] }) as unknown as RunState;
async function lite() {
  const l = createLite({ url: 'http://x', fetcher: (async () => new Response('ok')) as unknown as typeof fetch }); await l.check(); l.stop();
  const ai = createAnalyst({ apiKey: 'k', getRun: (s) => runOf(s ?? 'XAUUSD'), getCandles: (_tf, s) => bars(at(s ?? 'XAUUSD')), now: () => WED }); return (q: string, here = 'XAUUSD', history: Array<{ role: 'user' | 'assistant'; text: string }> = []) => ai.lite(l, q, history, here, 'u', { agent: true });
}
describe('orders keep their market', () => {
  it('an order for another market is made there, at that market\'s price', async () => {
    const ask = await lite(), r = await ask('buy bitcoin'); expect(r.proposal).toMatchObject({ symbol: 'BTCUSD', direction: 'long', entry: 88_000 }); expect(r).toMatchObject({ symbol: 'BTCUSD', ui: { symbol: 'BTCUSD' } });
    expect((await ask('buy gold')).proposal).toMatchObject({ symbol: 'XAUUSD', entry: 3500 }); expect((await ask('buy it', 'EURUSD')).proposal?.symbol).toBe('EURUSD');
  });
  it('two orders in one sentence stay two orders', async () => {
    const r = await (await lite())('buy gold and sell bitcoin'); expect(r.proposal).toBeUndefined(); expect(r.ui).toBeUndefined();
    expect(r.parts?.map((p) => [p.symbol, p.proposal?.symbol, p.proposal?.direction, p.proposal?.entry])).toEqual([['XAUUSD', 'XAUUSD', 'long', 3500], ['BTCUSD', 'BTCUSD', 'short', 88_000]]);
  });
  it('asks which market, on every chart, and makes no order', async () => { for (const here of ['XAUUSD', 'BTCUSD', 'EURUSD']) { const r = await (await lite())('buy gold or bitcoin', here); expect(r.answer).toContain('Which one is it for?'); expect(r.proposal ?? null).toBeNull(); } });
  it('an order starts from the price of this moment, not from the last saved one', async () => {
    const l = createLite({ url: 'http://x', fetcher: (async () => new Response('ok')) as unknown as typeof fetch }); await l.check(); l.stop(); const ai = createAnalyst({ apiKey: 'k', getPrice: () => 87_700, getRun: (s) => runOf(s ?? 'XAUUSD'), getCandles: (_tf, s) => bars(at(s ?? 'XAUUSD')), now: () => WED });
    expect((await ai.lite(l, 'buy bitcoin', [], 'XAUUSD', 'u', { agent: true })).proposal).toMatchObject({ symbol: 'BTCUSD', entry: 87_700 });
  });
  it('a price saved long ago is loaded again before an order is made from it', async () => {
    const l = createLite({ url: 'http://x', fetcher: (async () => new Response('ok')) as unknown as typeof fetch }); await l.check(); l.stop(); let price = 88_000, seen = WED - 3_600_000, loads = 0;
    const ai = createAnalyst({ apiKey: 'k', getPrice: () => undefined, getRun: () => ({ ...runOf('BTCUSD'), price, updatedAt: seen }), getCandles: () => bars(price), ensureData: async () => { loads++; price = 87_000; seen = WED; }, now: () => WED }), r = await ai.lite(l, 'buy it', [], 'BTCUSD', 'u', { agent: true }); expect(loads).toBe(1); expect(r.proposal?.entry).toBe(87_000);
  });
  it('an alert for another market is set on that market', async () => { const r = await (await lite())('alert me when bitcoin reaches 90000'); expect(r).toMatchObject({ symbol: 'BTCUSD', watches: [{ kind: 'above', price: 90_000 }] }); expect(r.ui).toBeUndefined(); });
  it('"sell it when it gets there" uses the plan of the market on the chart', () => {
    const say = (n: string, a: number, b: number, c: number) => `**Buy ${n}, waiting at ${a}**\n- Stop ${b}\n- Target ${c}`, h = [{ role: 'assistant' as const, text: `### Gold\n${say('Gold', 3490, 3480, 3510)}\n\n### Bitcoin\n${say('Bitcoin', 87000, 86000, 89000)}` }];
    expect(lastPlan(h, undefined, 'Bitcoin')?.entry).toBe(87000); expect(followUp('buy it when it gets there', h, 'Bitcoin')?.jobs[0]?.input).toMatchObject({ entry: 87000 }); expect(followUp('buy it when it gets there', h, 'Gold')?.jobs[0]?.input).toMatchObject({ entry: 3490 }); expect(followUp('buy it when it gets there', h, 'Silver')).toBeNull();
  });
});
