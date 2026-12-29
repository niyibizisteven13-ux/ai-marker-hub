import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { TF_MS, type Candle, type Timeframe } from '@bwenge/engine';
import { FRAMES, type Frame } from '@bwenge/core';
import { createAnalyst } from './ai.js';
import { deepResearch, topicsFor } from './deepResearch.js';
import { route } from './liteAgent.js';
import { METHODS } from './methods.js';
import { PaperBook } from './paper.js';
import { choose, frameNear, think } from './thesis.js';

const DAY = 86_400_000, NOW = Date.UTC(2026, 11, 29, 12), wave = (tf: Timeframe, n: number): Candle[] => { const ms = TF_MS[tf], end = Math.floor(NOW / ms) * ms; return Array.from({ length: n }, (_, i) => { const time = end - (n - i) * ms, f = (t: number) => 48_000 + 1500 * Math.sin(t / (4 * DAY)), open = f(time), close = f(time + ms), pad = 450 * Math.min(1, ms / DAY) + 5; return { time, open, close, high: Math.max(open, close) + pad, low: Math.min(open, close) - pad, volume: 100 }; }); };
const sets = { D1: wave('D1', 120), H4: wave('H4', 300), H1: wave('H1', 300), M15: wave('M15', 300) }, edge = (tf: 'H4', k: 'high' | 'low') => sets[tf].slice(-20).map((c) => c[k]).reduce((a, b) => (k === 'high' ? Math.max(a, b) : Math.min(a, b))), mid = (edge('H4', 'high') + edge('H4', 'low')) / 2;
const on = (frame: Frame, price = mid) => think({ symbol: 'BTCUSD', now: NOW, price, open: true, sets, methods: METHODS, frame }), all = (price?: number) => Object.fromEntries(FRAMES.map((f) => [f, on(f, price)])) as Record<Frame, ReturnType<typeof on>>;

describe('a decision on another timeframe', () => {
  it('uses the candles of that timeframe and its own record', () => { const d = on('D1'), h = on('H4'); expect(h.frame).toBe('H4'); expect(h.why).toContain('20 candles of 4 hours'); expect(d.why).toContain('20 days'); expect(h.methods[0]!.say).not.toBe(d.methods[0]!.say); expect(h.legs.length).toBeGreaterThan(0); const risk = (t: typeof d) => Math.abs(t.legs[0]!.entry - t.legs[0]!.stop); expect(risk(h)).toBeLessThan(risk(d)); expect(d.frames.map((f) => f.frame)).toEqual(['D1', 'H4', 'H1']); });
  it('goes by the day, and by four hours only while they break', () => { expect(choose(all()).frame).toBe('D1'); const up = edge('H4', 'high') + 3; expect(on('H4', up).decision).toBe('buy'); expect(on('D1', up).decision).toBe('wait'); expect(choose(all(up))).toMatchObject({ frame: 'H4', decision: 'buy' }); });
  it('never offers a timeframe where the method lost', () => { expect(think({ symbol: 'EURUSD', now: NOW, price: 1.1, open: true, sets, methods: METHODS, frame: 'H4' })).toMatchObject({ decision: 'none', frames: [] }); expect(think({ symbol: 'XAUUSD', now: NOW, price: 3500, open: true, sets, methods: METHODS, frame: 'H1' }).decision).toBe('none'); });
  it('finds the nearest tested candle', () => { expect((['M5', 'H1', 'H2', 'H4', 'D1'] as Timeframe[]).map(frameNear)).toEqual(['H1', 'H1', 'H1', 'H4', 'D1']); });
});

describe('orders on another timeframe', () => {
  it('follow only their own candles', () => {
    let now = NOW; const b = new PaperBook(join(mkdtempSync(join(tmpdir(), 'frm-')), 'p.json'), { now: () => now }), legs = [{ side: 'buy' as const, entry: 51_000, stop: 49_000, target: 67_000 }], l = { high: 50_500, low: 47_000, day: 900, under: 49_500, over: 50_400 }; expect(b.breakout('ann', 'BTCUSD', legs, undefined, 'H4')).toHaveLength(1); expect(b.following()).toEqual([{ symbol: 'BTCUSD', frame: 'H4' }]);
    expect(b.renew('BTCUSD', l)).toBe(0); expect(b.renew('BTCUSD', l, 'H4')).toBe(1); const o = b.account('ann').orders[0]!; expect(o.signal).toMatchObject({ entryPrice: 50_500, stopLoss: 48_700, timeframe: 'H4' }); expect(o.stop!.holdMs).toBe(90 * TF_MS.H4);
    b.tick('BTCUSD', 50_000, now += 1000); b.tick('BTCUSD', 50_600, now += 1000); expect(o.status).toBe('open'); b.tick('BTCUSD', 48_600, now += 1000); expect(b.standing('ann').done).toEqual(['BTCUSD|H4']); now += TF_MS.H4; expect(b.standing('ann').done).toEqual([]); expect(b.following()).toEqual([]);
  });
});

describe('deep research', () => {
  const news = (x: string) => ({ fact: x, say: `The news on **${x}**, last seven days:\n- Story about ${x} (Reuters, 2 hours ago)\n- Shared story (AP, 1 day ago)` }), decide = vi.fn(async (f?: Frame) => ({ thesis: on(f ?? 'D1'), waiting: false }));
  it('gathers three timeframes, the reason, the news and what news did, and keeps the decision', async () => {
    const steps: string[] = [], r = await deepResearch('BTCUSD', undefined, { decide, why: async () => ({ fact: '', say: '**Bitcoin**: -2% in 24 hours.' }), facts: () => ({ fact: '', say: 'Fed news moves it.' }), lookup: async (w) => news(w), step: (s) => steps.push(s) });
    expect(r.say).toMatch(/^\*\*Wait: Bitcoin\*\*/); for (const x of ['**Timeframes**', '- Day: wait', '- 4 hours: wait', '- 1 hour: ', '**Why it moved**\n-2% in 24 hours.', '**In the news**', 'Story about crypto regulation', '**What news did before**\nFed news moves it.', '**How it can go**']) expect(r.say).toContain(x); expect(r.say.match(/Shared story/g)).toHaveLength(1); expect(r.say.match(/I use this one/g)).toHaveLength(1); expect(steps).toHaveLength(4); expect(r.thesis.legs).toEqual(on('D1').legs);
  });
  it('says what it could not find and still decides', async () => { const r = await deepResearch('BTCUSD', 'H4', { decide, why: async () => { throw new Error('down'); }, lookup: async () => { throw new Error('down'); }, step: () => {} }); expect(r.thesis.frame).toBe('H4'); expect(r.say).toContain('I found no news on Bitcoin'); expect(r.say).not.toContain('Why it moved'); });
  it('searches plain public words only', () => { expect(topicsFor('XAUUSD')).toEqual(['Gold price', 'Federal Reserve rates']); expect(topicsFor('EURUSD')).toContain('ECB rates'); });
  it.each([['do deep research on bitcoin', 'deep_research', 'BTCUSD', undefined], ['research bitcoin on 4h', 'deep_research', 'BTCUSD', 'H4'], ['deep dive on ethereum please', 'deep_research', 'ETHUSD', undefined], ['research this market deeply', 'deep_research', 'XAUUSD', undefined], ['what is your decision on bitcoin on the 1 hour', 'decide', 'BTCUSD', 'H1']])('%s', (q, tool, symbol, tf) => { const r = route(q, { symbol: 'XAUUSD', price: 3560 })!; expect(r.jobs).toHaveLength(1); expect(r.jobs[0]).toMatchObject({ tool, input: { symbol } }); expect(r.jobs[0]!.input.timeframe).toBe(tf); });
  it.each(['research opec decisions', 'look into the bitcoin etf approval', 'research trump tariffs'])('a topic stays a news search: %s', (q) => { expect(route(q, { symbol: 'XAUUSD', price: 3560 })!.jobs[0]!.tool).toBe('research'); });
  it('moves the chart to the candles it used, says so for one it has not tested, and "do it" keeps them', async () => {
    const got: Array<Frame | undefined> = [], a = createAnalyst({ apiKey: 'k', getRun: () => undefined, now: () => NOW, getCandles: (tf: Timeframe) => wave(tf, 300), getPrice: () => mid, getDecision: async (_: string, __: string, f?: Frame) => { got.push(f); return { thesis: on(f ?? 'D1'), waiting: false }; } } as never), lite = { ready: () => true, spent: () => false, counted: () => {} } as never;
    const r = await a.lite(lite, 'your decision on the 4 hours', [], 'BTCUSD', 'ann', { agent: true }); expect(r.ui).toEqual({ timeframe: 'H4' }); expect(r.decision).toMatchObject({ frame: 'H4' }); expect(r.answer).toContain('The chart is on 4 hours now.');
    const d = await a.lite(lite, 'do it', [{ role: 'user', text: 'x' }, { role: 'assistant', text: r.answer }], 'BTCUSD', 'ann', { agent: true }); expect(d.decision).toMatchObject({ frame: 'H4' }); expect((await a.lite(lite, 'your decision on 15 minutes', [], 'BTCUSD', 'ann', { agent: true })).answer).toContain('no tested method on M15'); expect((await a.lite(lite, 'do deep research', [], 'BTCUSD', 'ann', { agent: true })).ui).toEqual({ timeframe: 'D1' }); expect(got).toContain('H1');
  });
});
