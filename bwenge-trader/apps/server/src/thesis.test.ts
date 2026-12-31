import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Candle, Timeframe } from '@bwenge/engine';
import { TF_MS } from '@bwenge/engine';
import { playChannel, type Tested } from './channelLab.js';
import { METHODS } from './methods.js';
import { BREAK, PaperBook } from './paper.js';
import { forAccount, methodsFor, onTrial, sayThesis, think, type Methods, type ThinkInput } from './thesis.js';
import { createThesisDesk, tieOf, venuesFrom } from './thesisDesk.js';
import { cleanPlan, route } from './liteAgent.js';
import { createAnalyst } from './ai.js';

const DAY = 86_400_000, NOW = Date.UTC(2026, 11, 29, 12), wave = (tf: Timeframe, n: number, mid = 48_000, amp = 1500): Candle[] => { const ms = TF_MS[tf], end = Math.floor(NOW / ms) * ms; return Array.from({ length: n }, (_, i) => { const time = end - (n - i) * ms, f = (t: number) => mid + amp * Math.sin(t / (4 * DAY)), open = f(time), close = f(time + ms), pad = amp * Math.min(1, ms / DAY) * 0.3 + 5; return { time, open, close, high: Math.max(open, close) + pad, low: Math.min(open, close) - pad, volume: 100 }; }); };
const sets = () => ({ D1: wave('D1', 120), H4: wave('H4', 300), H1: wave('H1', 300), M15: wave('M15', 300) }), t = (r: number, give = 0.1): Tested['before'] => ({ n: 500, won: 0.4, r, give, worst: 10 }), METHOD: Methods = { D1: { crypto: { before: t(0.5), since: t(0.2, 0.4), markets: ['BTCUSD', 'ETHUSD', 'SOLUSD', 'XRPUSD', 'BNBUSD'] }, forex: { before: t(-0.2), since: t(-0.4), markets: ['EURUSD'] } } };
const input = (o: Partial<ThinkInput> = {}): ThinkInput => ({ symbol: 'BTCUSD', now: NOW, price: 48_000, open: true, sets: sets(), methods: METHOD, ...o }), free = { trades: [], full: false, resting: false };

describe('the decision', () => {
  it('waits inside the range, with an order on each side', () => { const x = think(input()); expect(x.decision).toBe('wait'); expect(x.legs).toHaveLength(2); const [b, s] = [x.legs.find((l) => l.side === 'buy')!, x.legs.find((l) => l.side === 'sell')!]; expect(b.entry).toBeGreaterThan(48_000); expect(b.stop).toBeLessThan(b.entry); expect(s.entry).toBeLessThan(48_000); expect(s.stop).toBeGreaterThan(s.entry); expect(x.scenarios.map((q) => q.way)).toEqual(['up', 'down', 'flat']); });
  it('acts on a fresh break and lets a late one go', () => { const high = think(input()).legs.find((l) => l.side === 'buy')!.entry; expect(think(input({ price: high + 20 }))).toMatchObject({ decision: 'buy', legs: [{ side: 'buy' }] }); expect(think(input({ price: high + 5000 }))).toMatchObject({ decision: 'none', legs: [] }); });
  it.each([['old prices', { problem: 'The newest price is too old' }, 'too old'], ['no price', { price: null }, 'No price now'], ['a closed market', { open: false }, 'Closed'], ['big news', { event: { title: 'Fed rate decision', time: NOW + 10 * 60_000 } }, 'Fed rate decision'], ['a market it was never tried on', { symbol: 'HYPEUSD' }, 'No method'], ['a market where it lost', { symbol: 'EURUSD', price: 1.1 }, 'No method'], ['too few days', { sets: { ...sets(), D1: wave('D1', 12) } }, 'too few days']] as const)('says no trade with %s', (_, o, why) => { const x = think(input(o as Partial<ThinkInput>)); expect(x).toMatchObject({ decision: 'none', legs: [] }); expect(x.why).toContain(why); });
  it('gives chances only where they were tested', () => { expect(think(input()).scenarios.every((s) => s.chance === undefined)).toBe(true); expect(think(input({ chances: [0.4, 0.35, 0.25] })).scenarios.map((s) => s.chance)).toEqual([40, 35, 25]); });
  it('says what it has no source for, instead of guessing', () => { const x = think(input()); expect(x.reports.filter((r) => r.quality === 'missing').map((r) => r.id)).toEqual(['positions', 'related', 'figures']); expect(sayThesis(x, true)).toContain('Missing here: positions, other markets, network.'); });
  it('admits it when the calendar did not load', () => { const c = think(input({ calendar: false })).checks.find((x) => x.ask.startsWith('Is big news'))!; expect(c.ok).toBe('note'); expect(c.say).toContain('Not known'); });
  it('a method must win clearly before and still win since', () => { expect(onTrial({ before: t(0.5), since: t(0.2), markets: [] })).toBe(true); expect(onTrial({ before: t(0.5, 0.6), since: t(0.2), markets: [] })).toBe(false); expect(onTrial({ before: t(0.5), since: t(-0.1), markets: [] })).toBe(false); expect(methodsFor('BTCUSD', METHODS)[0]!.status).toBe('trial'); expect(methodsFor('XAUUSD', METHODS)[0]!.status).toBe('failed'); expect(methodsFor('EURUSD', METHODS)[0]!.status).toBe('failed'); expect(methodsFor('NVDA', METHODS)[0]!.status).toBe('untested'); });
  it('the account can stop a trade and never start one', () => {
    const x = think(input()), kin = (n: number) => ['ETHUSD', 'SOLUSD', 'XRPUSD'].slice(0, n).map((symbol) => ({ symbol, side: 'long' as const, status: 'open' as const, stop: 1 })); expect(forAccount(x, free).decision).toBe('wait'); expect(forAccount(x, { ...free, trades: kin(2) }).decision).toBe('wait'); expect(forAccount(x, { ...free, trades: kin(3) })).toMatchObject({ decision: 'none', legs: [] }); expect(forAccount(x, { ...free, resting: true }).decision).toBe('none'); expect(forAccount(x, { ...free, full: true }).decision).toBe('none'); expect(forAccount(x, { ...free, done: ['BTCUSD|D1'] }).decision).toBe('none');
    expect(forAccount(x, { ...free, trades: [{ symbol: 'BTCUSD', side: 'long', status: 'open', stop: 46_000 }] })).toMatchObject({ decision: 'hold', legs: [] }); expect(forAccount(think(input({ open: false })), free).decision).toBe('none');
  });
});

describe('the orders of a decision on paper', () => {
  const book = () => { let now = NOW; const b = new PaperBook(join(mkdtempSync(join(tmpdir(), 'brk-')), 'p.json'), { now: () => now }); return { b, at: (x: number) => { now = x; } }; }, LEGS = [{ side: 'buy' as const, entry: 51_000, stop: 47_000, target: 83_000 }, { side: 'sell' as const, entry: 43_000, stop: 47_000, target: 11_000 }];
  it('fills one side, takes the other off, and lets the stop follow', () => {
    const { b } = book(); expect(b.breakout('ann', 'BTCUSD', LEGS)).toHaveLength(2); expect(b.breakout('ann', 'BTCUSD', LEGS)).toBe('busy'); expect(b.standing('ann').full).toBe(false); b.tick('BTCUSD', 50_000, NOW + 1000); b.tick('BTCUSD', 51_100, NOW + 2000);
    const o = b.account('ann').orders; expect(o.map((x) => x.status)).toEqual(['open', 'cancelled']); const l = { high: 53_000, low: 45_000, day: 1500, under: 49_000, over: 53_000 }; expect(b.renew('BTCUSD', l)).toBe(1); expect(o[0]!.signal.stopLoss).toBe(49_000); expect(b.renew('BTCUSD', { ...l, under: 48_000 })).toBe(0); expect(o[0]!.signal.stopLoss).toBe(49_000);
    b.tick('BTCUSD', 48_900, NOW + 3000); expect(o[0]).toMatchObject({ status: 'closed', outcome: 'sl', tag: BREAK }); expect(o[0]!.rNet).toBeGreaterThan(-0.7); expect(o[0]!.rNet).toBeLessThan(-0.4); expect(b.standing('ann').done).toEqual(['BTCUSD|D1']);
  });
  it('moves waiting orders to the new edges with the same risk', () => { const { b } = book(); b.breakout('ann', 'BTCUSD', LEGS); expect(b.renew('BTCUSD', { high: 50_000, low: 44_000, day: 1000, under: 45_000, over: 49_000 })).toBe(2); const [buy, sell] = b.account('ann').orders; expect(buy!.signal).toMatchObject({ entryPrice: 50_000, stopLoss: 48_000 }); expect(sell!.signal).toMatchObject({ entryPrice: 44_000, stopLoss: 46_000 }); for (const o of [buy!, sell!]) { expect(o.riskAmount).toBeLessThanOrEqual(100); expect(o.riskAmount).toBeGreaterThan(70); } });
  it('counts a pair as one trade, and never touches orders it did not make', () => { const { b } = book(), at = (p: number) => LEGS.map((l) => ({ ...l, entry: (l.entry * p) / 48_000, stop: (l.stop * p) / 48_000, target: (l.target * p) / 48_000 })); for (const [s, p] of [['BTCUSD', 48_000], ['ETHUSD', 1500], ['SOLUSD', 100], ['XRPUSD', 1], ['BNBUSD', 600]] as const) expect([s, b.breakout('ann', s, at(p))]).toMatchObject([s, [{}, {}]]); expect(b.standing('ann').full).toBe(false); expect(b.breakout('ann', 'ADAUSD', at(0.3))).toHaveLength(2); expect(b.breakout('ann', 'LTCUSD', at(60))).toHaveLength(2); expect(b.breakout('bob', 'LTCUSD', at(60))).toHaveLength(2); expect(b.account('bot').orders).toHaveLength(0); });
});

describe('the lab', () => {
  it('never looks ahead: the same past gives the same trades', () => { const m = Array.from({ length: 96 * 80 }, (_, i) => { const p = 100 + 20 * Math.sin(i / 700) + i / 300, q = 100 + 20 * Math.sin((i + 1) / 700) + (i + 1) / 300; return { time: i * 900_000, open: p, close: q, high: Math.max(p, q) + 0.1, low: Math.min(p, q) - 0.1 }; }), all = playChannel('BTCUSD', m, () => 0.01), cut = 60 * DAY, part = playChannel('BTCUSD', m.filter((c) => c.time < cut), () => 0.01); expect(all.length).toBeGreaterThan(1); expect(part.length).toBeGreaterThan(0); expect(all.slice(0, part.length)).toEqual(part); });
});

describe('the desk', () => {
  const desk = (o: object = {}) => { const calls: string[] = []; return { calls, d: createThesisDesk({ file: join(mkdtempSync(join(tmpdir(), 'dec-')), 'd.json'), methods: METHOD, now: () => NOW, price: () => 48_000, open: () => true, around: () => ({}), fetcher: (async () => new Response('[]')) as unknown as typeof fetch, candles: async (s, tf, n) => { calls.push(`${s}|${tf}`); return wave(tf, n); }, ...o }) }; };
  it('fetches each candle list once, and writes down a change of mind once', async () => { const { d, calls } = desk(); expect((await d.get('BTCUSD')).decision).toBe('wait'); await d.get('BTCUSD'); expect(new Set(calls).size).toBe(calls.length); expect(d.turns('BTCUSD')).toHaveLength(1); expect(d.traded).toEqual(expect.arrayContaining(['BTCUSD'])); expect(d.traded).not.toContain('EURUSD'); });
  it('does not trade when the prices fail or are old', async () => { expect((await desk({ candles: async () => { throw new Error('down'); } }).d.get('BTCUSD'))).toMatchObject({ decision: 'none', legs: [] }); expect((await desk({ candles: async (_: string, tf: Timeframe, n: number) => wave(tf, n).map((c) => ({ ...c, time: c.time - 3 * DAY })) }).d.get('BTCUSD')).why).toContain('too old'); });
  it('reads funding and ties between markets', () => { const v = venuesFrom([{ universe: [{ name: 'BTC' }, { name: 'X' }] }, [{ funding: '0.0000125', openInterest: '10', markPx: '100', dayNtlVlm: '5' }, {}]]); expect(v.get('BTC')!.funding).toBeCloseTo(10.95); expect(v.get('BTC')!.held).toBe(1000); expect(v.has('X')).toBe(false); const a = wave('D1', 100); expect(tieOf(a, a, 30)).toBeCloseTo(1); expect(tieOf(a, a.slice(-10), 30)).toBeNull(); });
});

describe('the decision in the chat', () => {
  const at = { symbol: 'XAUUSD' as const, price: 3560 }, thesis = think(input()), analyst = () => createAnalyst({ apiKey: 'k', getRun: () => undefined, now: () => NOW, getCandles: (tf: Timeframe) => wave(tf, 300), getPrice: () => 48_000, getDecision: async () => ({ thesis, waiting: false }) } as never), lite = { ready: () => true, spent: () => false, counted: () => {} } as never;
  it.each(['what is your decision on bitcoin', 'give me a full analysis of bitcoin', 'show me the scenarios for bitcoin', 'what would you do on bitcoin'])('%s', (q) => { expect(route(q, at)).toEqual({ jobs: [{ tool: 'decide', input: { symbol: 'BTCUSD', long: true } }], exact: true }); });
  it('is a tool the small model may name', () => { expect(cleanPlan('{"tools":["decide"]}', 'tell me honestly what is best to do here', at).jobs).toEqual([{ tool: 'decide', input: { symbol: 'XAUUSD', long: true } }]); });
  it('answers "plan a trade" with the decision, hands over the orders, and "do it" opens nothing by itself', async () => {
    const a = analyst(), r = await a.lite(lite, 'plan a trade', [], 'BTCUSD', 'ann', { agent: true }); expect(r.answer).toMatch(/^\*\*Wait: Bitcoin\*\*/); expect(r.decision).toMatchObject({ symbol: 'BTCUSD', legs: [{}, {}] }); expect(r.plan).toBeNull();
    const again = await a.lite(lite, 'do it', [{ role: 'user', text: 'plan a trade' }, { role: 'assistant', text: r.answer }], 'XAUUSD', 'ann', { agent: true }); expect(again.decision?.symbol).toBe('BTCUSD'); expect(again.proposal).toBeNull(); expect(again.answer).toContain('Press the button');
  });
});
