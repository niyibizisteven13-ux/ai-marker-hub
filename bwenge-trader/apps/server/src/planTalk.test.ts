import { describe, expect, it } from 'vitest'; import { candleOdds, candleSays, createPlanTalk, readPlan, type Planned, type Say } from './planTalk.js'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { route } from './liteAgent.js'; import { PersonMemory } from './personMemory.js'; import { recentTurns } from './talkMemory.js';
const MS = 900_000, T0 = Date.UTC(2026, 0, 6, 8), say = (n: number) => n.toFixed(2), k = (i: number, open: number, high: number, low: number, close: number) => ({ time: T0 + i * MS, open, high, low, close, volume: 1 }), flat = Array.from({ length: 30 }, (_, i) => k(i, 3590, 3592, 3588, 3590.2)), after = (...x: Array<[number, number, number, number]>) => [...flat, ...x.map((v, i) => k(30 + i, ...v))];
const SELL: Planned = { id: 'o1', symbol: 'XAUUSD', name: 'Gold', side: 'short', entry: 3599.47, stop: 3603.14, target: 3586.43, state: 'waiting', at: T0 }, PIN: [number, number, number, number] = [3596, 3600.2, 3595, 3595.4], file = () => join(tmpdir(), `pt-${process.pid}-${Math.random()}.json`);
describe('the AI follows a plan and writes first', () => {
  it('says what a candle did, which way it points, and how often that is right', () => {
    const w = readPlan(SELL, after(PIN), MS, say, { n: 400, right: 192 })!; expect(w).toMatchObject({ key: 'with', loud: true }); expect(w.text).toContain('Gold is at your sell entry. The 15:45 candle rose to 3600.20 and closed back down at 3595.40'); expect(w.text).toContain('points down'); expect(w.text).toContain('right only 48 times in 100'); expect(w.text).not.toMatch(/\bwill (?:go|fall|rise)|guarantee/i);
  });
  it('says it just as plainly when the candle is against the plan, or the plan is over, or gone', () => {
    expect(readPlan(SELL, after([3593, 3600, 3592.5, 3599.8]), MS, say)).toMatchObject({ key: 'against', text: expect.stringContaining('against your plan') }); expect(readPlan(SELL, after([3599, 3607, 3598, 3606]), MS, say)?.key).toBe('over'); expect(readPlan(SELL, after([3590, 3591, 3585, 3586]), MS, say)?.key).toBe('missed');
    expect(readPlan({ ...SELL, state: 'open' }, after([3593, 3600, 3592.5, 3599.8]), MS, say)?.key).toBe('against'); expect(readPlan(SELL, flat, MS, say)).toBeNull();
  });
  it('an ordinary candle says nothing, and the odds never count an unclear one as right', () => { expect(candleSays(flat, 4, say)).toBeNull(); const wild = after(PIN, [3595, 3610, 3580, 3595]); expect(candleOdds(wild)).toEqual({ n: 1, right: 0 }); });
  it('writes once for each thing, only for new candles, not too often, and never when told not to', () => {
    let c = flat, t = T0 + 30 * MS, plans: Planned[] = [{ ...SELL, at: t }]; const said: Array<[string, Say]> = [], a = createPlanTalk({ file: file(), users: () => ['ann'], plans: () => plans, candles: () => c, barMs: MS, digits: () => 2, now: () => t, speak: (u, _p, w) => said.push([u, w]) });
    a.tick(); expect(said).toEqual([]); c = after(PIN); t += MS; a.tick(); a.tick(); expect(said.map((x) => x[1].key)).toEqual(['with']); c = after(PIN, PIN); t += MS; a.tick(); expect(said).toHaveLength(1);
    plans = [{ ...plans[0]!, state: 'open' }]; a.tick(); a.tick(); expect(said.map((x) => x[1].key)).toEqual(['with', 'in']); expect(a.view('ann')).toContain('open from 3599.47');
    a.quiet('ann', true); t += 5 * MS; c = after(PIN, PIN, PIN, PIN, PIN, PIN, [3593, 3600, 3592.5, 3599.8]); a.tick(); expect(said).toHaveLength(2);
  });
  it('is part of the conversation, so "why?" after it makes sense', () => {
    let t = T0; const m = new PersonMemory(file(), { now: () => t }); m.talk('a', { symbol: 'XAUUSD', question: '', answer: 'Gold is near your sell entry', chat: true, first: true }); t += 1; expect(m.chat('a')).toEqual([{ role: 'assistant', text: 'Gold is near your sell entry', at: T0, first: true }]); expect(m.chat('a', T0)).toEqual([]);
    expect(recentTurns([{ role: 'assistant', text: 'Gold is near your sell entry' }], { turns: 20, each: 500, all: 900 })).toEqual([{ role: 'user', text: '(You wrote first.)' }, { role: 'assistant', text: 'Gold is near your sell entry' }]);
  });
  it('is asked about in plain words', () => { const j = (q: string) => route(q, { symbol: 'XAUUSD', price: 3590 })?.jobs[0]; for (const q of ['how is my plan?', 'should i still sell?', 'is my entry still good']) expect([q, j(q)?.tool]).toEqual([q, 'my_plan']); expect(j("don't write me first")).toEqual({ tool: 'write_first', input: { on: false } }); expect(j('write me first')).toEqual({ tool: 'write_first', input: { on: true } }); });
});
