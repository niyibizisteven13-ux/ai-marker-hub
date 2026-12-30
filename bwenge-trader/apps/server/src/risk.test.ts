import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RISK, accountOf, examOf, leaks, paused, resultOf, room, sizeOf, type Alike, type Kept } from './risk.js';
import { STOPS, alikeBy, createRisk, type Fed } from './riskDesk.js';

const DAY = 86_400_000, HOUR = 3_600_000, T = Date.UTC(2026, 10, 2, 9) /* a Monday */, one: Alike = (a, b) => (a === b ? 1 : 0), all: Alike = () => 1;
const kept = (o: Partial<Kept> = {}): Kept => ({ id: Math.random().toString(36), way: 'strong', symbol: 'BTCUSD', side: 'long', at: T, percent: 0.5, why: '', ...o });
const open = (n: number, percent = 0.5, side: 'long' | 'short' = 'long') => Array.from({ length: n }, (_, i) => ({ symbol: `M${i}`, side, percent }));
/** `n` closed trades, `each` a week, where every fourth loses. */
const history = (n: number, win: number, o: Partial<Kept> = {}, each = 14) => Array.from({ length: n }, (_, i) => { const at = T - Math.floor((n - i) / each + 1) * 7 * DAY + (i % 5) * DAY; return kept({ id: `h${i}`, at, end: at + 5 * HOUR, r: i % 4 ? win : -1, ...o }); });

describe('the size of a trade', () => {
  it('a normal trade gets the usual size, and never more than asked', () => { expect(room({ open: [], today: 0, week: 0 }, { symbol: 'X', side: 'long' }, one)).toEqual({ percent: 0.5, why: '' }); expect(room({ open: [], today: 0, week: 0 }, { symbol: 'X', side: 'long' }, one, RISK, 0.25).percent).toBe(0.25); expect(room({ open: [], today: 9, week: 9 }, { symbol: 'X', side: 'long' }, one, RISK, 2).percent).toBe(0.5); });
  it('trades that move together share one budget, and the other side does not use it', () => {
    expect(room({ open: open(2), today: 0, week: 0 }, { symbol: 'X', side: 'long' }, all).percent).toBe(0); expect(room({ open: open(2), today: 0, week: 0 }, { symbol: 'X', side: 'long' }, all).why).toMatch(/move together/);
    expect(room({ open: open(1), today: 0, week: 0 }, { symbol: 'X', side: 'long' }, () => 0.8).percent).toBe(0.5); expect(room({ open: open(2), today: 0, week: 0 }, { symbol: 'X', side: 'long' }, () => 0.7).percent).toBe(0.3); expect(room({ open: open(2), today: 0, week: 0 }, { symbol: 'X', side: 'short' }, all).percent).toBe(0.5);
    expect(room({ open: open(2, 0.5, 'short'), today: 0, week: 0 }, { symbol: 'X', side: 'long' }, () => -0.9).percent).toBe(0.1); // short the one, long its opposite: the same bet
  });
  it('what is open and what is lost never add up to more than the day or the week allows', () => {
    expect(room({ open: open(4), today: 0, week: 0 }, { symbol: 'X', side: 'long' }, one)).toMatchObject({ percent: 0, why: 'With the open trades, the day’s loss limit is full.' }); expect(room({ open: open(2), today: -0.8, week: -0.8 }, { symbol: 'X', side: 'long' }, one).percent).toBe(0.2);
    expect(room({ open: [], today: -2, week: -2 }, { symbol: 'X', side: 'long' }, one).why).toBe('The day’s loss limit is reached.'); expect(room({ open: [], today: 0, week: -5 }, { symbol: 'X', side: 'long' }, one).why).toBe('The week’s loss limit is reached.'); expect(room({ open: open(4), today: 3, week: 3 }, { symbol: 'X', side: 'long' }, one).percent).toBe(0); // a good morning is not extra risk
  });
  it('uses only what was known at that moment', () => { const b = [kept({ symbol: 'A', at: T - HOUR, end: T + HOUR, r: -1 }), ...[1, 2, 3].map((i) => kept({ symbol: `B${i}`, at: T - 5 * HOUR, end: T - 4 * HOUR, r: -1 }))]; expect(sizeOf(b, kept({ symbol: 'C' }), one)).toEqual({ percent: 0, why: 'With the open trades, the day’s loss limit is full.' }); expect(sizeOf(b.slice(1), kept({ symbol: 'C' }), one).percent).toBe(0.5); expect(sizeOf(b, kept({ symbol: 'C', at: T + DAY }), one).percent).toBe(0.5); });
  it('a way that lost over its latest trades is paused, the others are not, and it can come back', () => {
    const bad = history(120, 0.2); expect(paused(bad.slice(0, 99))).toBe(false); expect(paused(bad)).toBe(true); expect(sizeOf(bad, kept(), one)).toMatchObject({ percent: 0 }); expect(sizeOf(bad, kept({ way: 'weak' }), one).percent).toBe(0.5); expect(paused([...bad, ...history(200, 1)])).toBe(false);
  });
  it('tells where trades clearly lose, and not where it could be bad luck', () => { const v = Array.from({ length: 400 }, (_, i) => kept({ at: T + i * DAY, end: T + i * DAY + HOUR, r: new Date(T + i * DAY).getUTCDay() === 5 ? -0.9 + (i % 3) * 0.1 : i % 2 ? 1 : -0.8 })); expect(leaks(v.concat(v.map((x) => ({ ...x, at: x.at + HOUR })))).map((l) => l.what)).toEqual(['Fridays']); });
  it('counts an account: gain, deepest fall, worst day', () => { const r = resultOf([{ end: T, r: 2, percent: 0.5 }, { end: T + HOUR, r: -1, percent: 0.5 }, { end: T + DAY, r: -1, percent: 1 }, { end: T, r: 5, percent: 0 }]); expect(r).toMatchObject({ n: 3, won: 1, worstDay: -1 }); expect(r.gain).toBeCloseTo(-0.51, 1); expect(r.drop).toBeCloseTo(1.5, 1); });
});

describe('the exam before real money', () => {
  it('needs enough trades, enough weeks and a clear profit', () => {
    expect(examOf([], T).ok).toBe(false); expect(examOf(history(150, 1), T).steps[0]).toMatchObject({ ok: false, now: '150' }); expect(examOf(history(280, 1), T).ok).toBe(true); expect(examOf(history(280, 1, {}, 60), T).steps[1]!.ok).toBe(false); expect(examOf(history(280, 0.33), T).ok).toBe(false);
    expect(examOf(history(280, 1), T + 60 * DAY).ok).toBe(false); expect(examOf(history(280, 1, { percent: 0 }), T).ok).toBe(false); // left out ideas prove nothing
  });
});

describe('the account at the broker', () => {
  const trade = (o = {}) => ({ id: '1', name: 'XAUUSDm', symbol: 'XAUUSD' as const, side: 'long' as const, lots: 0.1, entry: 2400, price: 2410, sl: 2390, tp: null, profit: 100, time: T, ...o }), desk = (o = {}) => ({ balance: 10_000, equity: 10_000, open: [], wait: [], done: [], ...o });
  it('counts the person’s own trades from their stop, and today’s and this week’s results', () => {
    expect(accountOf(desk({ open: [trade()] }), [], T)).toEqual({ open: [{ symbol: 'XAUUSD', side: 'long', percent: 1 }], today: 0, week: 0 }); expect(accountOf(desk({ open: [trade({ sl: 2405 })] }), [], T)).toMatchObject({ open: [] });
    const done = (time: number, net: number) => ({ id: '9', name: 'x', symbol: null, side: 'long', lots: 1, net, time }); expect(accountOf(desk({ done: [done(T - HOUR, -100), done(T - 2 * DAY, -100), done(T - HOUR, 20)] }), [], T)).toMatchObject({ today: -0.8, week: -0.8 }); expect(accountOf(desk({ done: [done(T, -100)] }), [], T + 2 * DAY)).toMatchObject({ today: 0, week: -1 });
  });
  it('says no when a risk is not known', () => { expect(accountOf(desk({ open: [trade({ sl: null })] }), [], T)).toMatch(/no stop/); expect(accountOf(desk({ open: [trade({ price: 2400, profit: 0 })] }), [], T)).toMatch(/not known yet/); expect(accountOf(desk({ balance: 0 }), [], T)).toMatch(/balance/); expect(accountOf(desk({ wait: [{ id: '5', name: 'EURUSD' }] as never }), [], T)).toMatch(/waits on EURUSD/); expect(accountOf(desk(), [{ symbol: 'XAUUSD', side: 'long', risk: 0 }], T)).toMatch(/not known/); });
  it('the bot’s own order is counted once', () => { expect(accountOf(desk({ open: [trade({ tag: 'B1' })] }), [{ symbol: 'XAUUSD', side: 'long', risk: 50, tag: 'B1' }], T)).toMatchObject({ open: [{ percent: 0.5 }] }); });
});

describe('the risk manager at work', () => {
  const world = (fed: Fed[] = [], real: Array<{ at: number; end: number; symbol: string; side: 'long' | 'short'; r: number }> = []) => { const file = join(mkdtempSync(join(tmpdir(), 'risk-')), 'r.json'), s: { on: number | null } = { on: null }, make = () => createRisk({ file, feed: () => fed, days: () => undefined, kin: () => true, real: () => real, name: (w) => w, market: (m) => m, now: () => T, switch: { get: () => s.on, set: (at) => { s.on = at; } } }); return { fed, s, make, r: make() }; };
  const fresh = (n: number): Fed[] => Array.from({ length: n }, (_, i) => ({ id: `w${i}`, way: 'strong', symbol: `S${i}`, side: 'short', at: T - 100 + i })), broker = { balance: 10_000, equity: 10_000, open: [], wait: [], done: [] } as never, ask = { symbol: 'XAUUSD', sides: ['long' as const, 'short' as const], percent: 1 };
  it('seventeen shorts at once are one bet, and it is all still there after a restart', () => {
    const w = world(fresh(17)); w.r.tick(); expect(w.r.view()).toMatchObject({ open: 2, risk: 1 }); expect(w.r.told('S0')).toBe('My risk rules give it 0.5% of a paper account.'); expect(w.r.told('S9')).toMatch(/leave it out/);
    w.fed.forEach((x, i) => { if (i < 5) { x.end = T; x.r = -1; } }); const r = w.make(); r.tick(); expect(r.view()).toMatchObject({ open: 0, today: -1, with: { n: 2 }, without: { n: 5 } }); w.fed.splice(5); r.tick(); expect(r.book()).toHaveLength(5); // an idea that vanished counts for nothing
  });
  it('real orders are untouched until it is switched on, and that needs the exam and a yes', () => {
    const w = world(fresh(3)); w.r.tick(); expect(w.r.hold(broker, [], ask)).toBeNull(); expect(w.r.real(true, false)).toMatch(/Confirm/); expect(w.r.real(true, true)).toMatch(/not passed/); expect(w.s.on).toBeNull();
    const good = world(history(320, 1, { way: STOPS }).map(({ id, way, side, at, end, r }, i) => ({ id, way, side, at: at + i, end: end! + i, r: r!, symbol: 'XAUUSD' }))); good.r.tick(); expect(good.r.view().real.ok).toBe(true); expect(good.r.real(true, true)).toBeNull(); expect(good.s.on).toBe(T); expect(good.r.hold(broker, [], ask)).toMatchObject({ percent: 0.5 }); expect(good.r.real(false, false)).toMatch(/Confirm/); expect(good.r.real(false, true)).toBeNull();
  });
  it('switched on, it holds back what it cannot know and what loses for real', () => { const w = world(); w.s.on = T; expect(w.r.hold({ ...(broker as object), balance: 0, equity: 0 } as never, [], ask)).toMatchObject({ percent: 0 }); expect(w.r.hold(broker, [{ symbol: 'XAUUSD', side: 'long', risk: 100 }], ask)).toMatchObject({ percent: 0 }); const lost = world([], Array.from({ length: 100 }, (_, i) => ({ at: T - i * DAY, end: T - i * DAY, symbol: 'XAUUSD', side: 'long' as const, r: -0.1 }))); lost.s.on = T; expect(lost.r.hold(broker, [], ask)!.why).toMatch(/real trades lost/); });
  it('markets that move together are found from their prices', () => { const c = (f: (i: number) => number) => Array.from({ length: 60 }, (_, i) => ({ time: T + i * DAY, close: 100 + f(i) })), d: Record<string, ReturnType<typeof c>> = { A: c((i) => Math.sin(i) * 5), B: c((i) => Math.sin(i) * 9), C: c((i) => -Math.sin(i) * 5), D: c((i) => Math.sin(i * 2.7 + 1) * 5) }, k = alikeBy((s) => d[s], () => true); expect(k('A', 'B')).toBeGreaterThan(0.95); expect(k('A', 'C')).toBeLessThan(-0.9); expect(Math.abs(k('A', 'D'))).toBeLessThan(0.4); expect(k('A', 'none')).toBe(1); expect(k('A', '?')).toBe(1); });
});
