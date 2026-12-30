import { describe, expect, it } from 'vitest';
import type { Candle } from '@bwenge/engine';
import { AGENT_EXAM } from './agentExam.js';
import { pineFault } from './ai.js';
import { cleanPlan, fibMark, ideaFrom, isEnglish, isLesson, marketIn, placesNear, pricesIn, route, tfIn, trendMark } from './liteAgent.js';
import { nearest, STARTS } from './litePine.js';

const gold = { symbol: 'XAUUSD', price: 2403.7 }, tools = (q: string, at = gold) => route(q, at)?.jobs.map((j) => j.tool);
describe('what a request needs', () => {
  it('every exam line the rules take on is right', () => { let n = 0; for (const [q, right] of AGENT_EXAM) { const got = tools(q); if (!got) continue; n++; const want = right.split(' ').filter(Boolean); expect(got.length ? got.every((g) => want.includes(g)) : !want.length, `${q} -> ${got.join()}`).toBe(true); } expect(n).toBeGreaterThan(30); });
  it('reads markets, timeframes and prices', () => {
    expect([marketIn('show EUR/USD'), marketIn('go to tesla'), marketIn('is it near the entry'), marketIn('open META'), marketIn('a link to the coin'), marketIn('S&P 500 now?')]).toEqual(['EURUSD', 'TSLA', null, 'META', null, 'US500']); expect([tfIn('on 4h'), tfIn('15 min chart'), tfIn('daily'), tfIn('H1'), tfIn('buy 1 lot')]).toEqual(['H4', 'M15', 'D1', 'H1', null]);
    expect(pricesIn('risk $50 from 2,401.5 stop 2396 on 4h for 30 days', 2403.7)).toEqual([2401.5, 2396]); expect(pricesIn('at 48k', 47000)).toEqual([48000]);
  });
  it('knows which side an alert is on', () => {
    expect(route('alert me at 2410', gold)!.jobs[0]!.input).toEqual({ kind: 'above', price: 2410 }); expect(route('tell me when it closes below 2390 on h1', gold)!.jobs[0]!.input).toEqual({ kind: 'close_below', price: 2390, tf: 'H1' }); expect(route('notify me when RSI drops under 30', gold)!.jobs[0]!.input).toEqual({ kind: 'rsi_below', price: 30 }); expect(tools('alert me')).toEqual(['ask_price']);
  });
  it('an order needs an order: questions and stop orders do not count', () => {
    expect(route('sell 0.2 lots stop 2410 target 2390', gold)!.jobs[0]).toEqual({ tool: 'paper_order', input: { direction: 'short', lots: 0.2, stop: 2410, target: 2390 } });
    for (const q of ['should I buy gold now?', 'buy or sell?', 'what is a buy stop?', 'is it a good time to sell', 'sell stops are what?', 'why did you say buy']) expect(tools(q) ?? [], q).not.toContain('paper_order'); for (const q of ['what is auto trading?', 'how does auto trading work']) expect(tools(q) ?? [], q).not.toContain('auto_trade');
  });
  it('explaining is left to the model', () => { expect(route('draw the key levels', gold)!.exact).toBe(true); expect(route('draw the key levels and explain them', gold)!.exact).toBe(false); });
  it('takes nothing unsafe from the model', () => {
    const at = gold, c = (o: object, q: string) => cleanPlan(JSON.stringify(o), q, at).jobs; expect(c({ tools: ['paper_order', 'auto_trade', 'rm'] }, 'x')).toEqual([]); expect(cleanPlan('not json', 'x', at).jobs).toEqual([]); expect(c({ tools: ['set_watch'], price: 2500 }, 'wake me if it moves')).toEqual([{ tool: 'ask_price', input: {} }]); expect(c({ tools: ['set_watch'], price: 2500 }, 'wake me at 2420')[0]!.input).toMatchObject({ price: 2420 }); expect(c({ tools: ['open_market'], market: 'NOPE' }, 'x')).toEqual([]);
  });
  it('knows a question about a word from one about this chart', () => { expect(['What is a stop loss?', 'Explain RSI', 'What does 1:2 risk reward mean?'].every(isLesson)).toBe(true); expect(['What are the targets?', 'What is the trend?', 'What is my risk?', 'What are the levels here'].some(isLesson)).toBe(false); });
  it('tells English from other languages', () => { expect(['Draw the key levels', 'What should I buy?'].every(isEnglish)).toBe(true); expect(['Trace les zones importantes', 'Chora viwango muhimu', '画出关键位'].some(isEnglish)).toBe(false); });
});

/** A rise in steps: each low and high above the last. */
const rise: Candle[] = Array.from({ length: 160 }, (_, i) => { const p = 2300 + i * 0.6 + 8 * Math.sin(i / 6), n = 2300 + (i + 1) * 0.6 + 8 * Math.sin((i + 1) / 6); return { time: i * 900_000, open: p, close: n, high: Math.max(p, n) + 0.5, low: Math.min(p, n) - 0.5 }; });
const say = (n: number) => n.toFixed(2), zone = (low: number, high: number) => ({ low, high, kind: high < 2403.7 ? 'support' as const : 'resistance' as const, label: high < 2403.7 ? 'Demand' : 'Supply', zone: true });
describe('the steps before a trade', () => {
  const picks = (q: string) => route(q, gold)?.jobs.map((j) => j.tool) ?? [];
  it('a question with both sides in it is never an order', () => {
    for (const q of ['Choose for me: buy, sell or do nothing', 'long, short or sit out?', 'just tell me, buy, sell or wait', 'make a long or a short of it', 'put me long or short, your pick', 'buy or stay out']) expect(picks(q), q).not.toContain('paper_order');
    for (const q of ['buy gold now', 'make a buy', 'open a short', 'sell 0.1 lots']) expect(picks(q), q).toContain('paper_order');
  });
  it('counts the steps on this chart, and explains the method without looking anything up', () => {
    for (const q of ['go down the checklist for gold', 'which reasons are missing here', 'what is the daily bias on gold']) expect(picks(q), q).toEqual(['technical_read']);
    expect(route('is there enough confluence on silver', gold)!.jobs[0]).toMatchObject({ tool: 'decide', input: { symbol: 'XAGUSD' } });
    for (const q of ['how do i review my trades', 'do indicators tell me when to buy', 'what hours should i trade in kigali', 'when is a chart pattern confirmed']) expect(route(q, gold)!.jobs, q).toEqual([]);
  });
  it('knows what is meant by everyday words', () => {
    for (const q of ['how far could bitcoin move tomorrow', 'How much will ETH move today', 'how volatile will solana be tomorrow']) expect(picks(q)).toEqual(['market_state']); expect(picks('how much did my trades move today')).not.toEqual(['market_state']);
    expect(picks('Colour the spots where price reversed')).toEqual(['draw_levels']); expect(picks('pull up silver')).toEqual(['open_market']); expect(picks('Find a place to enter and message me when we are there')).toEqual(['entry_alert']); expect(picks('what is the worst of my closed trades')).toEqual(['chart_memory']); expect(picks('bullish or bearish here?')).toEqual(['market_state']);
  });
});

describe('drawing and planning', () => {
  it('finds a rising line and the last real move', () => { const m = trendMark(rise, 'up')!; expect(m).toMatchObject({ kind: 'trend', label: 'Rising support' }); if (m.kind === 'trend') { expect(m.toPrice).toBeGreaterThan(m.fromPrice); expect(m.fromBars).toBeGreaterThan(m.toBars); expect(rise[159 - m.toBars]!.low).toBeCloseTo(m.toPrice, 5); } const f = fibMark(rise, 3)!; expect(Math.abs(f.fromPrice - f.toPrice)).toBeGreaterThanOrEqual(6); expect(trendMark(rise.slice(0, 5))).toBeNull(); });
  it('keeps one of two levels that say the same, and prefers the zone', () => { const run = { drawings: [{ type: 'zone', kind: 'demand', low: 2398, high: 2401 }, { type: 'zone', kind: 'demand', low: 2398.5, high: 2401.2 }, { type: 'zone', kind: 'supply', low: 2412, high: 2414 }, { type: 'zone', kind: 'supply', low: 2900, high: 2905 }] } as never, p = placesNear({ run, price: 2403.7, atr: 3, sets: [] }); expect(p.below).toHaveLength(1); expect(p.above.map((x) => x.low)).toEqual([2412]); });
  it('plans with the trend, from a real place, or says why not', () => {
    const o = { price: 2403.7, atr: 3, say }; const i = ideaFrom({ ...o, bias: 'up', places: { below: [zone(2399.5, 2401)], above: [zone(2408, 2410)] } }); expect(i).toMatchObject({ direction: 'long', entry: 2401, targets: [2408] }); if (typeof i !== 'string') expect(i.stop).toBeLessThan(2399.5);
    expect(ideaFrom({ ...o, bias: 'range', places: { below: [zone(2399, 2401)], above: [] } })).toContain('sideways'); expect(ideaFrom({ ...o, bias: 'up', places: { below: [zone(2380, 2382)], above: [] } })).toContain('too far'); expect(ideaFrom({ ...o, bias: 'up', places: { below: [zone(2399, 2401)], above: [zone(2403.8, 2405)] } })).toContain('in the way');
  });
});
describe('scripts', () => {
  it('every start runs, also with other numbers', () => { for (const s of STARTS) { expect(pineFault(s.code(s.numbers)), s.name).toBeNull(); expect(pineFault(s.code(s.numbers.map((n) => n + 3))), s.name).toBeNull(); } });
  it('gives one at once only when nothing more was asked', () => { expect(nearest('EMA 20 and 50 cross')).toMatchObject({ whole: true, start: { name: 'EMA cross' } }); expect(nearest('EMA 20 and 50 cross')!.code).toMatch(/int\(20[\s\S]*int\(50/); expect(nearest('ema cross with rsi filter')!.whole).toBe(false); expect(nearest('sma 10 and sma 30 cross strategy')!.whole).toBe(false); expect(nearest('a poem about rain')).toBeNull(); });
});

describe('the app itself', () => {
  it('plans the entry and sets the alert in one go, and never reads a price out of an address', () => {
    for (const q of ['can you set entry and put an alert at my email joe13@example.com', 'alert me at the entry', 'set entry and alert me by email joe2400@example.com']) expect([q, tools(q)]).toEqual([q, ['entry_alert']]);
    for (const q of ['alert my email when there is a signal', 'send alerts to my email']) expect([q, tools(q)]).toEqual([q, ['mail_signals']]); expect(tools('email me when a new signal comes')).toEqual(['use_app']);
    expect(tools('alert me at 2425 on joe13@example.com')).toEqual(['set_watch']);
  });
  it('reads the prices of a signal from the signal', () => { for (const q of ['Tell me the entry price of the signal', 'what is the stop loss for this trade?', 'where is the stop?', "what's the target"]) expect([q, tools(q)]).toEqual([q, ['signal_now']]); for (const q of ['What is a stop loss?', 'why is the stop there?', 'where is my stop?', 'should I move the stop of the trade?']) expect([q, tools(q)?.includes('signal_now') ?? false]).toEqual([q, false]); });
  it('answers the state of the market from the numbers, and leaves the rest', () => { for (const q of ['is the trend up?', 'what is the trend on 4h', 'is gold bullish', 'price?', 'which way is gold going', 'is the market open?']) expect([q, tools(q)]).toEqual([q, ['market_now']]); for (const q of ['Which way does a triangle break?', 'why is the trend up?', 'will the trend change?', 'is the trend strong enough to buy?', 'what is the trend of bitcoin']) expect([q, tools(q)?.includes('market_now') ?? false]).toEqual([q, false]); expect(tools('What should I do on this market?')).toEqual(['signal_now']); });
  it('looks at an open trade and the chart when a trade hurts, and at the chart for a strategy', () => {
    for (const q of ['my trade is losing what should i do', 'should i close my losing position', 'my position is going against me', 'should i hold or close', 'do i cut this loss']) { expect(tools(q), q).toEqual(['my_orders', 'technical_read']); expect(route(q, gold)!.exact, q).toBe(false); }
    for (const q of ['what is the best strategy for gold in london session', 'where is liquidity on gold right now?', 'how should i trade this today']) expect(tools(q), q).toEqual(['technical_read']);
    expect(tools('why do i keep losing') ?? []).not.toContain('technical_read'); expect(tools('close my trade when it reaches 2410') ?? []).not.toContain('technical_read');
  });
  it('knows a question from an alert', () => { expect(tools('tell me if the trend is up') ?? []).not.toContain('ask_price'); expect(tools('tell me if it breaks 2410')).toEqual(['set_watch']); expect(tools('tell me when it moves')).toEqual(['ask_price']); });
  const at = { symbol: 'XAUUSD' as const, price: 2403.7 };
  it('does what the rules read, and lets the model use only what is easy to undo', () => {
    expect(route('add RSI and EMA 50', at)).toEqual({ jobs: [{ tool: 'use_app', input: { acts: [{ do: 'study', id: 'rsi', on: true }, { do: 'study', id: 'ema', on: true, nums: [50] }] } }], exact: true }); expect(route('where is the screener?', at)?.jobs[0]?.tool).toBe('app_help');
    const pick = (o: object, q = 'make it calmer') => cleanPlan(JSON.stringify({ tools: ['use_app'], ...o }), q, at).jobs; expect(pick({ do: 'remove all indicators' })[0]?.input).toEqual({ acts: [{ do: 'nostudies' }] });
    for (const d of ['set risk to 10%', 'close all my trades', 'cancel all my alerts', 'email me new signals', 'buy gold', 'delete my account', '', 'open bitcoin']) expect([d, pick({ do: d })]).toEqual([d, []]);
  });
});
