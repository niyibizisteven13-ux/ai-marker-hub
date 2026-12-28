import { describe, expect, it } from 'vitest'; import { factsIn, followUp, lastPlan, plainWarning, recentTurns, type Turn } from './talkMemory.js'; import { PersonMemory } from './personMemory.js'; import { route } from './liteAgent.js';
import { validateOrder } from '@bwenge/core'; import { PaperBook } from './paper.js'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const PLAN: Turn = { role: 'assistant', text: '**Sell Gold, waiting at 3599.47**\n- Stop 3603.14\n- Target 3586.43\n- Pays 3.55 for each 1 at risk\n\nWhy: Resistance.' }, h: Turn[] = [{ role: 'user', text: 'Plan a trade for me' }, PLAN], file = () => join(tmpdir(), `tm-${process.pid}-${Math.random()}.json`);
const job = (q: string, x = h) => followUp(q, x, 'Gold')?.jobs[0], SELL = { direction: 'short', entry: 3599.47, stop: 3603.14, target: 3586.43 };
describe('the memory of a chat', () => {
  it('knows the plan it just made', () => { expect(lastPlan(h)).toMatchObject({ side: 'short', name: 'Gold', entry: 3599.47, stop: 3603.14, target: 3586.43, ago: 0 }); expect(lastPlan([])).toBeNull(); });
  it('the other side', () => { for (const q of ['can you do buy also?', 'what about a buy', 'do a long instead', 'and the other side?']) expect([q, job(q)]).toEqual([q, { tool: 'plan_trade', input: { direction: 'long' } }]); });
  it('"sell it when it gets there" is a waiting order, also one answer later', () => {
    for (const q of ['when you reach to our target sell it right away', 'sell it when it gets there', 'do it', 'ok place it', 'yes please', 'open the trade']) expect([q, job(q)]).toEqual([q, { tool: 'wait_trade', input: SELL }]);
    const later: Turn[] = [...h, { role: 'user', text: 'can you do buy also?' }, { role: 'assistant', text: 'Nothing to buy on Gold now.' }]; expect(job('when you reach to our target sell it right away', later)?.tool).toBe('wait_trade'); expect(job('do it', later)).toBeUndefined();
  });
  it('with two plans, the side that is named', () => { const two: Turn[] = [...h, { role: 'user', text: 'a buy too' }, { role: 'assistant', text: '**Buy Gold, waiting at 3586.43**\n- Stop 3582.86\n- Target 3599.47' }]; expect(job('sell it when it gets there', two)?.input.direction).toBe('short'); expect(job('buy it when it gets there', two)?.input.direction).toBe('long'); expect(job('do it', two)?.input.direction).toBe('long'); });
  it('changes one number, and watches the entry', () => { expect(job('move the stop to 3605')).toEqual({ tool: 'plan_trade', input: { given: { ...SELL, stop: 3605 } } }); expect(job('tell me when it gets there')).toEqual({ tool: 'set_watch', input: { at: 'plan', price: 3599.47 } }); });
  it('leaves everything else alone', () => { for (const q of ['why?', 'should I sell now', 'draw the key levels', 'what is a stop loss', 'thanks', 'is gold up', 'any buy signals too?']) expect([q, job(q)]).toEqual([q, undefined]); expect(followUp('do it', h, 'Bitcoin')).toBeNull(); expect(job('do it', [])).toBeUndefined(); });
});
describe('orders that wait', () => {
  const at = { symbol: 'XAUUSD' as const, price: 3592 }, r = (q: string) => route(q, at)?.jobs[0];
  it('are read from plain words', () => {
    expect(r('sell when it reaches 3600')).toEqual({ tool: 'wait_trade', input: { direction: 'short', entry: 3600, how: 'typed' } }); expect(r('when price hits 3580 buy it with stop 3575 and target 3595')).toEqual({ tool: 'wait_trade', input: { direction: 'long', entry: 3580, how: 'typed', stop: 3575, target: 3595 } });
    expect(r('place a buy stop at 3610')).toMatchObject({ tool: 'wait_trade', input: { direction: 'long', entry: 3610 } }); expect(r('set a buy stop and a sell stop for me')).toEqual({ tool: 'stop_pair', input: { sides: 'both' } });
    expect(r('buy now')?.tool).toBe('paper_order'); for (const q of ['what is a buy stop?', 'difference between buy stop and buy limit', 'tell me when it reaches 3600']) expect([q, ['wait_trade', 'stop_pair'].includes(r(q)?.tool ?? '')]).toEqual([q, false]);
  });
  const c = { price: 100, atr: 1, open: true, minRR: 1.5, digits: 2 };
  it('are checked on both sides', () => {
    expect(validateOrder({ direction: 'short', entry: 102, stop: 104, target: 97 }, c)).toMatchObject({ ok: true, order: { wait: 'limit', entry: 102 } }); expect(validateOrder({ direction: 'long', entry: 102, stop: 98, target: 142, pair: { entry: 98, stop: 102, target: 58 } }, c)).toMatchObject({ ok: true, order: { wait: 'stop', pair: { entry: 98 } } });
    expect(validateOrder({ direction: 'long', entry: 102, stop: 98, target: 142, pair: { entry: 101, stop: 103, target: 90 } }, c).ok).toBe(false); expect(validateOrder({ direction: 'long', entry: 130, stop: 128, target: 140 }, c).ok).toBe(false); expect(validateOrder({ direction: 'long', stop: 98, target: 104 }, c)).toEqual({ ok: true, order: { direction: 'long', entry: 100, stop: 98, target: 104, rr: 2, risk: 2 } });
  });
  it('wait on paper, one cancels the other, and close by themselves', () => {
    let t = 1_800_000_000_000; const b = new PaperBook(file(), { now: () => t }), last = { time: t - 900_000, open: 3592, high: 3593, low: 3591, close: 3592, volume: 0 }, base = { rr: 10, risk: 20, source: 'ai' as const, symbol: 'XAUUSD' };
    const o = b.waitFor('ann', { ...base, direction: 'long', entry: 3602, stop: 3582, target: 3802, wait: 'stop', pair: { entry: 3582, stop: 3602, target: 3382 } }, last, 'M15', 900_000); expect(typeof o).toBe('object'); expect(b.account('ann').orders.map((x) => [x.source, x.status])).toEqual([['ai', 'pending'], ['ai', 'pending']]);
    t += 60_000; b.tick('XAUUSD', 3603, t); expect(b.account('ann').orders.map((x) => x.status)).toEqual(['open', 'cancelled']); t += 60_000; b.tick('XAUUSD', 3580, t); expect(b.account('ann').orders[0]).toMatchObject({ status: 'closed', outcome: 'sl' });
    const l = b.waitFor('bob', { ...base, rr: 3.5, direction: 'short', entry: 3599.47, stop: 3603.14, target: 3586.43, wait: 'limit' }, last, 'M15', 900_000) as any; expect(l.status).toBe('pending'); const k = (n: number, open: number, high: number, low: number, close: number) => ({ time: last.time + n * 900_000, open, high, low, close, volume: 0 });
    b.advance([k(1, 3592, 3600, 3591, 3598)], 'XAUUSD'); expect(l.status).toBe('open'); b.advance([k(2, 3598, 3599, 3585, 3586)], 'XAUUSD'); expect(l).toMatchObject({ status: 'closed', outcome: 'tp' });
  });
});
describe('what somebody says about themselves', () => {
  it('is kept, one per topic, and never guessed from a question', () => {
    expect(factsIn('I risk 1% per trade').map((f) => [f.topic, f.text])).toEqual([['risk', 'I risk 1% per trade']]); expect(factsIn("I'm a beginner and my account is $500").map((f) => f.topic).sort()).toEqual(['account', 'style']); expect(factsIn('I only trade London, can you plan one?')[0]?.text).toBe('I only trade London');
    for (const q of ['should I risk 5%?', 'how much do I risk', 'I risk 50 on this trade', 'plan a trade', 'what is my account balance']) expect([q, factsIn(q)]).toEqual([q, []]);
    const m = new PersonMemory(file()); m.remember('a', 'I risk 1%', 'risk'); m.remember('a', 'I risk 2%', 'risk'); m.remember('a', 'I like gold'); expect(m.notes('a').map((n) => n.text)).toEqual(['I risk 2%', 'I like gold']);
  });
  it('a chat goes on after a reload, until a new one is started, and nobody sees another one', () => {
    let t = 1_800_000_000_000; const m = new PersonMemory(file(), { now: () => t }); m.talk('a', { symbol: 'XAUUSD', question: 'one', answer: 'A', chat: true }); m.talk('a', { symbol: 'XAUUSD', question: 'analyse', answer: 'B' }); t += 1000; expect(m.chat('a').map(({ role, text }) => ({ role, text }))).toEqual([{ role: 'user', text: 'one' }, { role: 'assistant', text: 'A' }]); expect(m.chat('b')).toEqual([]);
    m.newChat('a'); t += 1000; expect(m.chat('a')).toEqual([]); expect(m.searchTalks('a', 'one')).toHaveLength(1);
  });
  it('finds the talk that matters, not the one that shares small words', () => {
    let t = 1_800_000_000_000; const m = new PersonMemory(file(), { now: () => t }); m.talk('a', { symbol: 'BTCUSD', question: 'Is the halving important', answer: 'It halves new supply' }); for (let i = 0; i < 20; i++) { t += 60_000; m.talk('a', { symbol: 'XAUUSD', question: 'What did the price do', answer: 'The price of gold was up and you said wait' }); }
    expect(m.searchTalks('a', 'what did you say about the halving last time', 1)[0]!.question).toBe('Is the halving important');
  });
  it('keeps the newest turns that fit, and says a warning plainly', () => {
    expect(recentTurns([{ role: 'user', text: 'old '.repeat(50) }, { role: 'assistant', text: 'x' }, { role: 'user', text: 'new' }, { role: 'assistant', text: 'y' }, { role: 'system', text: 'z' }], { turns: 20, each: 500, all: 60 })).toEqual([{ role: 'user', text: 'new' }, { role: 'assistant', text: 'y' }]); expect(recentTurns('no', { turns: 1, each: 1, all: 1 })).toEqual([]);
    expect(plainWarning('TRADE MEMORY WARNING: 6 past sells on Gold in these conditions (everything looked good (bias, h1 and h4 trend all agreed), trending) won only 0 (avg -1.03R).')).toBe('**Careful:** the last 6 sells like this on Gold all lost. Risk less, or leave it.'); expect(plainWarning(null)).toBe('');
  });
});
