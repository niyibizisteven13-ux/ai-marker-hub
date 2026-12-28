import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Candle, Timeframe } from '@bwenge/engine';
import { DAY, RULES, daysOf, equityOf, newTrendBook, fitMoves, improve, judgeMoves, rebalance, signs, stopOut, type MoveRow, viewOf, voteOf, type View } from './trend.js';
import { TrendDesk, readMoves } from './trendDesk.js';

const H4 = 14_400_000, M15 = 900_000, T0 = Date.UTC(2026, 0, 1), model = readMoves(resolve(__dirname, '../brain/trend.json'))!;
/** 4-hour candles that drift by `drift` a day, with a wobble of `wild`. */
const run = (n: number, drift: number, wild = 0.01, p0 = 100): Candle[] => { let p = p0; return Array.from({ length: n * 6 }, (_, i) => { const open = p; p *= Math.exp(drift / 6 + (i % 2 ? wild : -wild)); return { time: T0 + i * H4, open, high: Math.max(open, p), low: Math.min(open, p), close: p, volume: 1 }; }); };
const view = (vote: number, size = Math.max(0, vote), week = 0.1): View => ({ vote, daily: week / Math.sqrt(7), week, size });

describe('the trend brain', () => {
  it('reads whole days only, and says nothing when days are missing or too few', () => {
    const c = run(100, 0.01), d = daysOf(c); expect(d).toHaveLength(100); expect(d[99]!.close).toBe(c[599]!.close); expect(daysOf(c.slice(0, -1))).toHaveLength(99); expect(voteOf(d, 89)).toBeNull(); expect(voteOf(d, 99)).toBe(1);
    const hole = daysOf(c.filter((x) => Math.floor((x.time - T0) / DAY) !== 95)); expect(voteOf(hole, hole.length - 1)).toBeNull(); expect(signs(hole, hole.length - 1)).toBeNull();
  });
  it('the trained forecast sees a wild coin move more, so it holds less of it, and holds nothing that points down', () => {
    const calm = viewOf(model, daysOf(run(100, 0.01, 0.005)))!, wild = viewOf(model, daysOf(run(100, 0.01, 0.04)))!, down = viewOf(model, daysOf(run(100, -0.01)))!;
    expect(wild.daily).toBeGreaterThan(calm.daily * 3); expect(wild.size).toBeLessThan(calm.size); expect(down.vote).toBe(-1); expect(down.size + 0).toBe(0); expect(model.score).toBeGreaterThan(model.plain);
  });
  it('keeps the books: money moves only by price and fees, once a day', () => {
    const b = newTrendBook(10_000, 0), price: Record<string, number> = { A: 100, B: 50 }, p = (s: string) => price[s] ?? null;
    expect(rebalance(b, 1, { A: view(1), B: view(-1) }, p, 1, 2)).toEqual(['A buy']); expect(b.held.A!.units).toBeCloseTo(50); expect(b.held.B).toBeUndefined(); expect(equityOf(b, p)).toBeCloseTo(10_000 - 5000 * RULES.cost); expect(b.held.A!.stop).toBeCloseTo(100 * (1 - 0.3));
    expect(rebalance(b, 1, { A: view(-1) }, p, 1, 2)).toEqual([]); price.A = 110; expect(equityOf(b, p)).toBeCloseTo(10_495); const fees = b.fees; rebalance(b, 2, { A: view(1), B: view(-1) }, p, 2, 2); expect(b.fees).toBe(fees); // too small a change to pay for
    rebalance(b, 3, { A: view(-1), B: view(1) }, p, 3, 2); expect(b.done[0]).toMatchObject({ symbol: 'A', long: true, entry: 100, exit: 110, why: 'turned' }); expect(b.done[0]!.pnl).toBeCloseTo(500); expect(Object.keys(b.held)).toEqual(['B']); expect(b.cash + b.held.B!.units * 50).toBeCloseTo(10_500 - b.fees); expect(b.curve).toHaveLength(3); expect(b.curve[2]!.hold).toBeCloseTo(10_500);
  });
  it('a missing price stops the day, instead of a guessed one', () => {
    const b = newTrendBook(10_000, 0); rebalance(b, 1, { A: view(1) }, () => 100, 1, 1); const before = JSON.stringify(b); expect(rebalance(b, 2, { A: view(-1) }, () => null, 2, 1)).toEqual([]); expect(JSON.stringify(b)).toBe(before);
  });
  it('a stopped coin stays out until its trend has turned, and a stop never moves away', () => {
    const b = newTrendBook(10_000, 0); let now = 100; const p = () => now; rebalance(b, 1, { A: view(1) }, p, 1, 1); now = 90; rebalance(b, 2, { A: view(1, 1, 0.2) }, p, 2, 1); expect(b.held.A!.stop).toBeCloseTo(70);
    expect(stopOut(b, 'A', 71, 3)).toBeNull(); now = 65; expect(stopOut(b, 'A', 65, 3)).toMatchObject({ exit: 65, why: 'stopped' }); rebalance(b, 3, { A: view(1) }, p, 4, 1); expect(b.held.A).toBeUndefined(); rebalance(b, 4, { A: view(-1) }, p, 5, 1); rebalance(b, 5, { A: view(1) }, p, 6, 1); expect(b.held.A).toBeDefined();
  });
});

describe('the trend brain improves itself', () => {
  /** Days that follow `w`, with some noise. */
  const lessons = (w: number[], n = 3000, seed = 5): MoveRow[] => { let s = seed; const r = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648 - 0.5; }; return Array.from({ length: n }, (_, i) => { const x = [1, r() - 3, r() - 3, r() - 3, Math.max(0, r() / 5)]; return { day: Math.floor(i / 5), x, y: x.reduce((a, v, k) => a + v * w[k]!, 0) + r() * 0.4 }; }); };
  const truth = [-0.6, 0.2, 0.2, 0.4, 0];
  it('takes the new forecast when the market has changed, and keeps its own when it has not', () => { const w = improve([0, 0.1, 0.1, 0.1, 0], lessons(truth))!; w.slice(0, 4).forEach((v, i) => expect(v).toBeCloseTo(truth[i]!, 0)); expect(improve(truth, lessons(truth))).toBeNull(); expect(improve(truth, lessons(truth, 300))).toBeNull(); });
  it('says how good it is on weeks it never saw', () => { const l = judgeMoves([0, 0.1, 0.1, 0.1, 0], lessons(truth))!; expect(l.w).not.toBeNull(); expect(l.score).toBeGreaterThan(l.was); expect(l.score).toBeGreaterThan(l.plain); expect(l.score).toBeLessThanOrEqual(1); const same = judgeMoves(truth, lessons(truth))!; expect(same.score).toBe(same.was); });
  it('learns more from what is new', () => { const old = lessons([0, 0.1, 0.1, 0.1, 0], 3000), now = lessons(truth, 3000, 9).map((r) => ({ ...r, day: r.day + 600 })), all = [...old, ...now]; expect(Math.abs(fitMoves(all, { days: 60, now: 1200 })[3]! - 0.4)).toBeLessThan(Math.abs(fitMoves(all)[3]! - 0.4)); });
});

describe('the trend desk', () => {
  const setup = (over: Partial<ConstructorParameters<typeof TrendDesk>[0]> = {}) => {
    const st = { now: T0 + 100 * DAY + 5 * 60_000, on: true, down: false, low: 1, asked: [] as string[] }, up = run(100, 0.01), fall = run(100, -0.01), said: string[] = [], file = join(mkdtempSync(join(tmpdir(), 'trend-')), 't.json');
    const candles = async (s: string, tf: Timeframe, limit: number): Promise<Candle[]> => { st.asked.push(`${s} ${tf}`); if (st.down) throw new Error('no answer'); const d = s === 'BTCUSD' ? up : fall; if (tf === 'H4') return d.slice(-limit); const p = d[d.length - 1]!.close, end = Math.floor(st.now / M15) * M15; return Array.from({ length: limit }, (_, i) => ({ time: end - (limit - i) * M15, open: p, high: p, low: i === limit - 1 ? p * st.low : p, close: p * (i === limit - 1 ? st.low : 1), volume: 1 })); };
    const make = () => new TrendDesk({ file, model, coins: ['BTCUSD', 'ETHUSD'], candles, on: () => st.on, note: (s, t) => said.push(`${s} ${t}`), now: () => st.now, ...over }); return { st, said, file, make, desk: make() };
  };
  it('buys what points up, once a day, and remembers it after a restart', async () => {
    const { st, said, desk, make } = setup(); await desk.tick(); const s = desk.status(); expect(s.coins.find((c) => c.symbol === 'BTCUSD')!.value).toBeGreaterThan(0); expect(s.coins.find((c) => c.symbol === 'ETHUSD')).not.toHaveProperty('value'); expect(said).toEqual(['BTCUSD trend: BTCUSD buy. Holds 1 of 2 coins.']);
    st.asked = []; await desk.tick(); expect(st.asked).toEqual([]); st.now += M15; await desk.tick(); expect(said).toHaveLength(1); const again = make(); st.now += M15; await again.tick(); expect(said).toHaveLength(1); expect(again.status().equity).toBeCloseTo(s.equity!, 1);
  });
  it('waits when the prices do not answer, and shows no money it cannot know', async () => {
    const { st, desk } = setup(); st.down = true; await desk.tick(); expect(desk.status().coins).toEqual([]); st.down = false; st.now += M15; await desk.tick(); expect(desk.status().equity).not.toBeNull(); st.down = true; st.now += 2 * 3_600_000; await desk.tick(); expect(desk.status().equity).toBeNull();
  });
  it('switched off, it opens nothing but still guards what it holds', async () => {
    const off = setup(); off.st.on = false; await off.desk.tick(); expect(off.st.asked).toEqual([]);
    const { st, said, desk } = setup(); await desk.tick(); st.on = false; st.low = 0.3; st.now += M15; await desk.tick(); expect(said[1]).toMatch(/BTCUSD trend: emergency stop/); expect(desk.status()).toMatchObject({ trades: 1, won: 0 });
  });
  it('a damaged book is put aside, not written over', () => { const { file, make } = setup(); writeFileSync(file, '{oops'); make(); expect(() => readFileSync(file)).toThrow(); });
});
