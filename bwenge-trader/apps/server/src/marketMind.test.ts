import { describe, expect, it } from 'vitest'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { afterBreak, chancesOf, forecastFeatures, outcomeAfter, prepare, prepareTf, stateAt, trainForecast, type Candle, type Case } from '@bwenge/engine';
import { createMarketMind, sayState, tune } from './marketMind.js'; import { fitAndJudge, setsOf } from './marketLab.js'; import { shiftSays, type Planned } from './planTalk.js'; import { route } from './liteAgent.js'; import { FORECAST_MODELS } from './forecastModels.js';
const HOUR = 3_600_000, T0 = Date.UTC(2026, 0, 5), M = HOUR / 12;
/** Five minute candles that follow a way of prices, one point an hour, with a little noise that is always the same. */
const walk = (way: number[]): Candle[] => way.slice(1).flatMap((to, h) => Array.from({ length: 12 }, (_, k) => { const from = way[h]!, n = (i: number) => from + ((to - from) * i) / 12 + Math.sin((h * 12 + i) * 1.7) * 0.15, o = n(k), c = n(k + 1); return { time: T0 + h * HOUR + k * M, open: o, close: c, high: Math.max(o, c) + 0.1, low: Math.min(o, c) - 0.1, volume: 1 }; }));
/** A trend with waves: `n` hours, `step` up an hour, waves of 24 hours. */
const trend = (from: number, n: number, step: number) => Array.from({ length: n }, (_, i) => from + i * step + Math.sin((i / 24) * 2 * Math.PI) * 6);
const down = trend(1000, 900, -0.3), up = (() => { const a = down.at(-1)!; return [...down, ...trend(a, 200, 1.2)]; })(), at = (c: Candle[]) => c.at(-1)!.time + M;
describe('the state of a market', () => {
  it('a long fall is bearish, and one green hour does not turn it', () => { const c = walk([...down, down.at(-1)! + 2]), s = stateAt(prepare(setsOf(c)), at(c))!; expect(s.trends.H4).toBe('down'); expect(['bearish', 'transition']).toContain(s.regime); expect(s.regime).not.toBe('bullish'); });
  it('a turn goes from bearish over transition to bullish, and the small chart sees it first', () => {
    const c = walk(up), p = prepare(setsOf(c)), seen: string[] = []; for (let t = T0 + 880 * HOUR; t <= at(c); t += HOUR) { const s = stateAt(p, t); if (s && seen.at(-1) !== s.regime) seen.push(s.regime); }
    expect(seen).toContain('transition'); expect(seen.at(-1)).toBe('bullish'); expect(seen.indexOf('transition')).toBeLessThan(seen.lastIndexOf('bullish'));
  });
  it('nothing looks ahead: the state at a moment is the same when later candles are cut off', () => {
    const c = walk(up), whole = prepare(setsOf(c)); for (const h of [700, 905, 930, 960, 1000]) { const t = T0 + h * HOUR, cut = prepare(setsOf(c.filter((x) => x.time + M <= t))); expect(stateAt(cut, t)).toEqual(stateAt(whole, t)); expect(forecastFeatures(cut, t)?.x).toEqual(forecastFeatures(whole, t)?.x); }
  });
  it('a break that falls back through its level has failed', () => {
    const c = (closes: number[]) => closes.map((x, i) => ({ time: i * 900_000, open: i ? closes[i - 1]! : x, close: x, high: Math.max(x, closes[i - 1] ?? x) + 0.5, low: Math.min(x, closes[i - 1] ?? x) - 0.5, volume: 1 })), flat = Array.from({ length: 20 }, (_, i) => 100 + (i % 2)), b = { kind: 'CHoCH' as const, direction: 'up' as const, level: 102, swingIndex: 1, swingTime: 0, breakIndex: 20, breakTime: 0 };
    const read = (after: number[]) => { const s = prepareTf(c([...flat, 104, ...after]), 'M15'); return afterBreak(s, b, s.c.length - 1); }; expect(read([99])).toBeNull(); expect(read([102.2, 105])?.confirmed).toBe('held'); expect(read([107, 109, 111])?.confirmed).toBe('ran');
  });
});
describe('the chances', () => {
  const k = (i: number, high: number, low: number) => ({ time: i * 900_000, high, low });
  it('what came: the first side reached, both at once is neither, and nothing is said before the day is over', () => { expect(outcomeAfter([k(0, 101, 99), k(1, 103, 99)], 0, 0, 100, 2, 1e9, 5)).toBe(0); expect(outcomeAfter([k(0, 103, 97)], 0, 0, 100, 2, 1e9, 5)).toBe(2); expect(outcomeAfter([k(0, 101, 99)], 0, 0, 100, 2, 1e9, 5)).toBeNull(); expect(outcomeAfter([k(0, 101, 99)], 0, 0, 100, 2, 5e5, 1e6)).toBe(2); });
  const cases = (n: number, from = 0): Case[] => Array.from({ length: n }, (_, i) => { const x = Math.sin(i * 12.9898) * 2; return { x: [x, Math.cos(i * 7.1)], y: x > 0.3 ? 0 : x < -0.3 ? 1 : 2, t: from + i * HOUR }; });
  it('learns what is there to learn, adds up to one, and beats the averages on days it had not seen', () => { const m = fitAndJudge(cases(1500), 1000 * HOUR, 0.02); expect(m.test.own).toBeLessThan(m.test.plain - 0.2); const p = chancesOf(m, [2, 0]); expect(p[0]).toBeGreaterThan(0.8); expect(p[0] + p[1] + p[2]).toBeCloseTo(1); });
  it('noise teaches it nothing: it stays at the averages', () => { const m = trainForecast(cases(900).map((c, i) => ({ ...c, y: (i % 3) as 0 | 1 | 2 })), 200, 0.1), p = chancesOf(m, [1, 0]); for (const v of p) expect(v).toBeGreaterThan(0.25); });
  it('the shipped models were better than the averages on what they had not seen', () => { for (const m of Object.values(FORECAST_MODELS)) { expect(m.w).toHaveLength(3); expect(m.w[0]).toHaveLength(m.mean.length + 1); expect(m.test.own).toBeLessThan(m.test.plain); expect(m.test.n).toBeGreaterThan(5000); } });
  it('writes each prediction down once, judges it a day later, and keeps the record over a restart', async () => {
    const c = walk(up), file = join(tmpdir(), `mm-${process.pid}.json`), start = T0 + 1000 * HOUR; let t = start; const make = () => createMarketMind({ file, models: { XAUUSD: FORECAST_MODELS.XAUUSD! }, sets: async () => setsOf(c.filter((x) => x.time + M <= t)), open: () => true, name: () => 'Gold', digits: () => 2, now: () => t }), a = make();
    await a.tick(); t += 5 * 60_000; await a.tick(); expect(a.record()[0]).toMatchObject({ made: 1, n: 0, own: null }); for (let i = 0; i < 8; i++) { t += 4 * HOUR; await a.tick(); } expect(a.record()[0]!.made).toBe(9); expect(a.record()[0]!.n).toBeGreaterThan(0); expect(make().record()[0]).toEqual(a.record()[0]);
    const said = (await a.told('XAUUSD')).say; expect(said).toContain('Next 24 hours'); const n = /Up (\d+)%, down (\d+)%, quiet (\d+)%/.exec(said)!; expect(Number(n[1]) + Number(n[2]) + Number(n[3])).toBe(100); expect(said).not.toMatch(/undefined|NaN/);
  });
  it('a market that was not tested gets no chances', () => { const c = walk(down), s = stateAt(prepare(setsOf(c)), at(c))!; expect(sayState('EURUSD', 'Euro', { at: 0, state: s, price: 1, unit: 1, chances: null }, String)).toContain('I give no chances here'); });
  it('tuning stays near where it began', () => { const m = FORECAST_MODELS.XAUUSD!, few = Array.from({ length: 50 }, (_, i) => ({ x: m.mean, y: 0 as const, t: i })), a = chancesOf(m, m.mean), b = chancesOf(tune(m, few), m.mean); expect(b[0]).toBeGreaterThan(a[0]); expect(b[0]).toBeLessThan(0.95); });
});
describe('in talk', () => {
  const p: Planned = { id: 'a', symbol: 'XAUUSD', name: 'Gold', side: 'short', entry: 100, stop: 105, target: 90, state: 'open', at: 0 }, s = { dir: 'up' as const, level: 98, at: 1, weak: true, strong: true, swept: false, confirmed: 'held' as const, agrees: false, stage: 4 as const };
  it('says a turn against a plan, and nothing for one that helps it or is not confirmed', () => { expect(shiftSays(p, s, String)?.text).toContain('Often it is only a pullback'); expect(shiftSays({ ...p, side: 'long' }, s, String)).toBeNull(); expect(shiftSays(p, { ...s, stage: 3 }, String)).toBeNull(); });
  const at0 = { symbol: 'XAUUSD' as const, price: 2400 } as any, tools = (q: string) => route(q, at0)?.jobs.map((j) => j.tool) ?? null;
  it('does not guess who wins or an old price', () => { for (const q of ['Will this trade win?', 'What was the price in 2019?', 'how much was gold worth in june 2020']) expect(tools(q), q).toEqual(['no_answer']); for (const q of ['alert me at 2019', 'sell when it reaches 2020', 'What is the price?']) expect(tools(q) ?? [], q).not.toContain('no_answer'); });
  it('questions about turns and chances read the state, lessons stay lessons, and orders stay orders', () => {
    for (const q of ['Is this a pullback or a reversal?', 'what are the chances gold goes up tomorrow', 'will gold rise today?', 'is the market changing direction', 'is bitcoin trending or ranging']) expect(tools(q), q).toEqual(['market_state']);
    for (const q of ['What is a pullback?', 'sell when it reaches 2450', 'Will this trade win?', 'why did gold drop today?', 'draw the levels', 'Which news moves gold the most?']) expect(tools(q) ?? [], q).not.toContain('market_state');
  });
});
