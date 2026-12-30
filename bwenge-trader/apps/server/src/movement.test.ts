import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Candle, Timeframe } from '@bwenge/engine';
import { askForest, chance, growForest, luck, sound, trim } from './forest.js';
import { DAY, HOUR, MOVE, WIDTH, barsOf, forecast, gridOf, lookAt, relearn, soundModel, studyOf, teach, type MovementModel } from './movement.js';
import { createMovement, readMovement } from './movementDesk.js';

const T0 = Date.UTC(2025, 0, 1), model = readMovement(resolve(__dirname, '../brain/movement.json'))!, COINS = ['BTCUSD', 'ETHUSD', 'SOLUSD', 'XRPUSD'];
/** Hourly candles whose days are calm and wild in turn, a few weeks each. */
const walk = (n: number, seed: number, wild = (i: number) => (Math.floor(i / 400) % 2 ? 0.012 : 0.003)): Candle[] => { const r = luck(seed); let p = 100; return Array.from({ length: n }, (_, i) => { const open = p; p *= Math.exp((r() + r() + r() - 1.5) * wild(i)); return { time: T0 + i * HOUR, open, high: Math.max(open, p) * 1.0005, low: Math.min(open, p) * 0.9995, close: p, volume: 10 + r() }; }); };
const market = (n: number) => Object.fromEntries(COINS.map((c, i) => [c, walk(n, i + 1)])), barsAll = (m: Record<string, Candle[]>) => Object.fromEntries(Object.entries(m).map(([k, c]) => [k, barsOf(c)]));
const file = () => join(mkdtempSync(join(tmpdir(), 'mv-')), 'movement.json');

describe('the forest', () => {
  it('learns a rule from examples, the same every time, and says it again after being written down short', () => {
    const r = luck(5), n = 6000, x = Float32Array.from({ length: n * 3 }, () => r()), y = Float64Array.from({ length: n }, (_, i) => (x[i * 3]! > 0.6 !== x[i * 3 + 1]! > 0.5 ? 1 : 0)), use = Int32Array.from({ length: 5000 }, (_, i) => i), o = { trees: 60, leaves: 8, rate: 0.2, least: 50, seed: 1, yes: true }, f = growForest(x, 3, y, use, o), short = trim(f);
    let right = 0; for (let i = 5000; i < n; i++) { right += +(chance(askForest(short, x, i * 3)) > 0.5 === (y[i] === 1)); expect(Math.abs(askForest(f, x, i * 3) - askForest(short, x, i * 3))).toBeLessThan(0.01); }
    expect(right / 1000).toBeGreaterThan(0.95); expect(growForest(x, 3, y, use, o)).toEqual(f); expect(sound(short, 3)).toBe(true); expect(sound(short, 1)).toBe(false);
  });
});

describe('the movement specialist', () => {
  it('ships with a version that has been tested, and refuses a damaged one', () => {
    expect(soundModel(model)).toBe(true); expect(model.past!.far).toBeGreaterThan(model.past!.plain); expect(model.until).toBe(model.trainedAt - MOVE.held * DAY);
    const f = file(); writeFileSync(f, JSON.stringify({ ...model, way: [{ start: 0, trees: [{ f: [99], t: [0], l: [0], r: [0], v: [0] }] }] })); expect(readMovement(f)).toBeNull(); expect(readMovement(`${f}x`)).toBeNull();
  });
  it('never sees what comes after: the same moment looks the same whatever follows', () => {
    const m = market(1200), a = new Float32Array(WIDTH), b = new Float32Array(WIDTH), i = 900; expect(lookAt(gridOf(barsAll(m)), 'ETHUSD', i, a)).toBe(true); const cut = Object.fromEntries(Object.entries(m).map(([k, c]) => [k, c.slice(0, i + 1)])); lookAt(gridOf(barsAll(cut)), 'ETHUSD', i, b); expect([...b]).toEqual([...a]);
    const other = Object.fromEntries(Object.entries(m).map(([k, c]) => [k, c.map((x, j) => (j > i ? { ...x, close: x.close * 3, high: x.high * 3 } : x))])); lookAt(gridOf(barsAll(other)), 'ETHUSD', i, b); expect([...b]).toEqual([...a]); expect([...a].every(Number.isFinite)).toBe(true);
  });
  it('says nothing without a month of candles or without Bitcoin, and a missing hour is an hour without a move', () => {
    const m = market(900), g = gridOf(barsAll(m)); expect(lookAt(g, 'BTCUSD', 500, new Float32Array(WIDTH))).toBe(false); const { BTCUSD: _, ...rest } = barsAll(m); expect(forecast(model, gridOf(rest), 'ETHUSD')).toBeNull();
    const hole = { ...m, ETHUSD: m.ETHUSD!.filter((_, i) => i !== 850) }, f = forecast(model, gridOf(barsAll(hole)), 'ETHUSD')!; expect(Number.isFinite(f.up) && f.far > 0).toBe(true);
  });
  it('studies only what had ended, and keeps a new version only when it is better on weeks neither has studied', () => {
    const s = studyOf(gridOf(barsAll(market(11_000))), 2), now = T0 + 11_000 * HOUR, until = now - MOVE.held * DAY, m = teach(s, until, now)!; expect(m.until).toBe(until); let last = 0; for (let i = 0; i < s.n; i++) if (s.t[i]! + DAY <= until) last++; expect(m.samples).toBe(last);
    const bad: MovementModel = { ...m, until: until - 7 * DAY, far: { ...m.far, start: m.far.start + 3 } }, l = relearn(bad, s, now)!; expect(l.model).not.toBeNull(); expect(l.score).toBeGreaterThan(0); expect(relearn(l.model!, s, now)!.model).toBeNull();
  }, 60_000);

  /** A desk on made-up markets, with a clock that can be moved. */
  const desk = (n = 1000, f = file(), m = model, all = market(n + 200)) => { let t = T0 + n * HOUR + 120_000; const candles = async (s: string, tf: Timeframe, limit: number): Promise<Candle[]> => (tf === 'M1' ? [{ ...all[s]!.find((c) => c.time + HOUR > t)!, time: t - 60_000 }].map((c) => ({ ...c, close: c.open })) : all[s]!.filter((c) => c.time + HOUR <= t).slice(-limit)); const make = (over = {}) => createMovement({ file: f, model: m, coins: COINS, candles, name: (s) => s.slice(0, 3), price: (_, p) => p.toFixed(2), study: async () => null, now: () => t, ...over }); return { make, go: (h: number) => { t += h * HOUR; }, all, f, at: () => t }; };
  const sureUp: MovementModel = { ...model, sure: 0.05, way: [{ start: 1, trees: [{ f: [-1], t: [0], l: [0], r: [0], v: [0] }] }] }, unsure: MovementModel = { ...sureUp, way: [{ start: 0, trees: sureUp.way[0]!.trees }] };
  it('gives how far a coin may go, and no direction when it is not sure', async () => {
    const d = desk(1000, file(), unsure), s = d.make(); expect(s.told('BTCUSD')).toBeNull(); await s.tick(); expect(s.told('BTCUSD')).toMatch(/In the next 24 hours BTC may move about \d+\.\d%.*It is not sure of the direction/); expect(s.calls()).toHaveLength(0); expect(s.record().coins).toBe(4); d.go(3); expect(s.told('BTCUSD')).toBeNull();
  });
  it('follows a sure call for 12 hours on paper, with costs in, also when the server was off, and never two at once', async () => {
    const d = desk(1000, file(), sureUp), s = d.make(); await s.tick(); expect(s.calls()).toHaveLength(4); expect(s.told('ETHUSD')).toMatch(/It leans up for the next 12 hours\. It is on paper only and not proven/); d.go(1); await s.tick(); expect(s.calls()).toHaveLength(4);
    d.go(30); const again = d.make(); await again.tick(); const c = again.calls().find((x) => x.symbol === 'ETHUSD')!, end = d.all.ETHUSD!.find((x) => x.time + HOUR >= c.at + 12 * HOUR)!; expect(c.exit).toBe(end.close); expect(c.end).toBe(end.time + HOUR); expect(c.won).toBeCloseTo(Math.log(end.close / c.price) - MOVE.cost, 10); const r = again.record(); expect([r.calls, r.days, r.open]).toEqual([4, 1, 4]); expect(r.sizes.n).toBe(4);
  });
  it('waits when prices are missing, and keeps a better version after a restart', async () => {
    const d = desk(); const down = d.make({ candles: async () => { throw new Error('no'); } }); await down.tick(); expect(down.told('BTCUSD')).toBeNull();
    const fresh: MovementModel = { ...sureUp, trainedAt: Math.max(d.at(), model.trainedAt) + 1 }, old = { ...unsure, trainedAt: 0 }, s = d.make({ model: old, study: async () => ({ model: fresh, score: 0.5, base: 0.2, n: 10 }) }); await s.tick(); await s.rest(); expect(s.info().better).toBe(1); d.go(1); const back = d.make({ model: old }); expect(back.info().n).toBe(fresh.samples); await back.tick(); expect(back.told('BTCUSD')).toContain('leans up');
  });
  it('has no way to an order', () => { for (const f of ['movement.ts', 'movementDesk.ts', 'movementWorker.ts', 'forest.ts']) expect(readFileSync(resolve(__dirname, f), 'utf8')).not.toMatch(/from '\.\/(?:pending|book|bot|broker|orders|ctrader|mt5)/i); });
});
