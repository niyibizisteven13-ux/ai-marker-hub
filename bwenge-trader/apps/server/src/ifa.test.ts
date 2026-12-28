import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import type { Candle } from '@bwenge/engine';
import { DEFAULT_BOT, PRACTICE, decide, type MarketView } from './bot.js';
import { IfaBrain, ifaText, windowOf } from './ifaBrain.js';
import { chanceOf, learnSide, roomFor, sizeOf, type Moment } from './ifaLearn.js';
import { IfaNet, STEP_IN } from './ifaNet.js';
import { outcomeAt, readCandles, SEEN, WARM, WINDOW } from './ifaRead.js';
import { rng } from './shadow.js';
import type { Outlook, Quality } from './predict.js';

const T0 = Date.UTC(2026, 0, 5), M15 = 900_000;
const walk = (n: number, seed = 1, price = 2000): Candle[] => { const r = rng(seed); let p = price; return Array.from({ length: n }, (_, i) => { const open = p, close = p + (r() - 0.5) * 6; p = close; return { time: T0 + i * M15, open, close, high: Math.max(open, close) + r() * 2, low: Math.min(open, close) - r() * 2, volume: 1 } as Candle; }); };
/** A small brain with random numbers in the real file format: 1 layer, 16 wide. */
const f16 = (v: number) => { if (v === 0) return 0; const s = v < 0 ? 0x8000 : 0; v = Math.abs(v); const e = Math.max(-14, Math.floor(Math.log2(v))); return s | (((e + 15) << 10) + Math.round((v / 2 ** e - 1) * 1024)); };
const tiny = (knownUntil = 0) => {
  const r = rng(5), d = 16, at: Record<string, [number, number]> = {}, all: number[] = [], put = (k: string, n: number, one = false) => { at[k] = [all.length, n]; for (let i = 0; i < n; i++) all.push(one ? 1 : (r() - 0.5) * 0.4 + 0.01); }, pair = (k: string, i: number, o: number) => { put(`${k}.weight`, i * o); put(`${k}.bias`, o); }, ln = (k: string) => { put(`${k}.weight`, d, true); put(`${k}.bias`, d); };
  put('pos', WINDOW * d); pair('inp', STEP_IN, d); ln('h.0.ln_1'); pair('h.0.c_attn', d, 3 * d); pair('h.0.a_proj', d, d); ln('h.0.ln_2'); pair('h.0.c_fc', d, 4 * d); pair('h.0.m_proj', 4 * d, d); ln('ln_f'); pair('trade', d, 2); pair('shape', d, 20);
  const head = Buffer.from(JSON.stringify({ info: { layers: 1, width: d, heads: 2, shapes: 20, parameters: all.length, knownUntil, trainedOn: 1, markets: 1 }, at })), top = Buffer.alloc(8), nums = Buffer.alloc(all.length * 2); top.writeUInt32LE(0x31414649, 0); top.writeUInt32LE(head.length, 4); all.forEach((v, i) => nums.writeUInt16LE(f16(v), i * 2)); return Buffer.concat([top, head, nums]);
};
const onDisk = (known = 0) => { const dir = mkdtempSync(`${tmpdir()}/ifa-`), file = `${dir}/brain.bin`; writeFileSync(file, tiny(known)); return { dir, file }; };

describe('reading candles', () => {
  it('uses closed candles only: later ones change nothing before them', () => { const c = walk(1500), a = readCandles(c), b = readCandles(c.slice(0, 1200)); expect([...b.x]).toEqual([...a.x.subarray(0, 1200 * SEEN)]); });
  it('is the same with a longer history before it', () => { const c = walk(4000), a = readCandles(c), cut = 4000 - WARM - WINDOW, b = readCandles(c.slice(cut)); for (let i = 3999 * SEEN; i < 4000 * SEEN; i++) expect(b.x[i - cut * SEEN]!).toBeCloseTo(a.x[i]!, 4); });
  it('does not depend on the price of the market', () => { const c = walk(1300), k = c.map((x) => ({ ...x, open: x.open * 40, high: x.high * 40, low: x.low * 40, close: x.close * 40 })), a = readCandles(c), b = readCandles(k), x = windowOf(c, a, 1300 - WINDOW), y = windowOf(k, b, 1300 - WINDOW); for (let i = 0; i < x.length; i++) expect(y[i]!).toBeCloseTo(x[i]!, 3); });
  it('a stop and a target in one candle is a loss, and a missing end is unknown', () => { const c = walk(100).map((x) => ({ ...x, open: 100, close: 100, high: 100.1, low: 99.9 })); c[11] = { ...c[11]!, high: 110, low: 90 }; expect(outcomeAt(c, 10, 1, true)).toBe(-1); expect(outcomeAt(c, 10, 1, false)).toBe(-1); expect(outcomeAt(c, 90, 1, true)).toBeNull(); expect(outcomeAt(c, 20, 1, true)).toBeCloseTo(0); });
});
describe('the network', () => {
  it('a step never knows what comes after it', () => { const net = new IfaNet(tiny()), c = walk(1300), w = windowOf(c, readCandles(c), 1300 - WINDOW), full = net.think(w), part = net.think(w.slice(0, 100 * STEP_IN)); for (let i = 0; i < part.length; i++) expect(part[i]!).toBeCloseTo(full[i]!, 5); });
  it('refuses a file that is not a brain', () => { expect(() => new IfaNet(Buffer.from('hello, not a brain'))).toThrow('Not an IFA brain'); expect(() => new IfaNet(tiny().subarray(0, 3000))).toThrow('missing'); });
});
describe('learning', () => {
  const moments = (skill: number, n = 4000, seed = 3): Moment[] => { const r = rng(seed); return Array.from({ length: n }, (_, i) => { const h = Float32Array.from({ length: 8 }, () => r() * 2 - 1), win = r() < 0.4 + skill * h[2]!; return { t: T0 + i * M15 * 4, h, buy: win ? 1.5 : -1, sell: win ? -1 : 1.5 }; }); }, start = { w: new Float32Array(8), b: Math.log(0.4 / 0.6) };
  it('finds what works and keeps it', () => { const l = learnSide(start, moments(0.3), 'buy', 0); expect(l.learned).toBe(true); expect(l.quality.verdict).toBe('useful'); const h = new Float32Array(8); h[2] = 1; expect(chanceOf(l.head, h)).toBeGreaterThan(0.5); h[2] = -1; expect(chanceOf(l.head, h)).toBeLessThan(0.35); });
  it('changes nothing when there is nothing to learn', () => { let kept = 0; for (const s of [3, 4, 5, 6, 7, 8]) { const l = learnSide(start, moments(0, 4000, s), 'buy', 0); if (l.learned) kept++; expect(l.quality.verdict).toBe('weak'); } expect(kept).toBeLessThanOrEqual(1); });
  it('grows as lessons add up, and keeps the new neurons only when they help', () => {
    expect([0, 1199, 1200, 5000, 90_000].map(roomFor)).toEqual([0, 0, 8, 32, 64]); // an "either or" that one straight line cannot learn
    const r = rng(9), m: Moment[] = Array.from({ length: 6000 }, (_, i) => { const h = Float32Array.from({ length: 8 }, () => r() * 4 - 2), win = r() < (h[1]! * h[2]! > 0 ? 0.75 : 0.15); return { t: T0 + i * M15 * 4, h, buy: win ? 1.5 : -1, sell: null }; }), l = learnSide(start, m, 'buy', 0);
    expect(l.head.x?.n).toBe(roomFor(4152)); expect(l.quality.verdict).toBe('useful'); expect(sizeOf(l.head)).toBeGreaterThan(sizeOf(start)); expect(chanceOf(l.head, Float32Array.from([0, 1.5, 1.5, 0, 0, 0, 0, 0]))).toBeGreaterThan(chanceOf(l.head, Float32Array.from([0, 1.5, -1.5, 0, 0, 0, 0, 0])) + 0.2);
    expect(learnSide(start, moments(0.3, 6000), 'buy', 0).head.x).toBeUndefined();
  }, 60_000);
  it('never judges itself on candles it was trained on', () => { const m = moments(0.3), l = learnSide(start, m, 'buy', m[3500]!.t); expect(l.moments).toBe(499); expect(l.quality.verdict).toBe('too_few'); expect(l.learned).toBe(false); });
});
describe('the brain on the server', () => {
  it('needs enough history', async () => { const { file } = onDisk(); expect(await new IfaBrain({ file }).look('XAUUSD', walk(900))).toBeNull(); });
  it('thinks, learns, counts its own trades three times, and remembers after a restart', async () => {
    const { file, dir } = onDisk(), c = walk(3600), now = () => c.at(-1)!.time + M15, b = new IfaBrain({ file, dir, now }), v = (await b.look('BTCUSD', c))!; expect(v.outlook.lean).toBe('none'); expect(v.outlook.buy.chance).toBeGreaterThan(0); expect(v.outlook.quality.buy.verdict).toBe('too_few');
    expect(await b.learn('BTCUSD', c)).toBe(true); const n = b.info('BTCUSD').moments; expect(n).toBeGreaterThan(550); expect(await b.learn('BTCUSD', c)).toBe(false); b.took('BTCUSD', 'one'); b.took('BTCUSD', 'two'); b.ended('BTCUSD', 'one', 'long', 1.46); b.ended('BTCUSD', 'one', 'long', 1.46); b.ended('BTCUSD', 'never', 'long', 1); expect(b.info('BTCUSD')).toMatchObject({ moments: n + 1, ownTrades: 1 });
    const again = new IfaBrain({ file, dir, now }); again.ended('BTCUSD', 'two', 'short', NaN); // closed by hand: nothing to learn
    expect(again.info('BTCUSD')).toMatchObject({ moments: n + 1, ownTrades: 1 }); expect((await again.look('BTCUSD', c))!.outlook.buy).toEqual((await new IfaBrain({ file, dir, now }).look('BTCUSD', c))!.outlook.buy);
  });
  it('learns where people trade, from the market and never from what they claim', async () => {
    const { file, dir } = onDisk(), c = walk(3600), now = () => c.at(-1)!.time + M15, b = new IfaBrain({ file, dir, now }), odd = c.findIndex((x, i) => i > 2000 && (x.time / M15) % 4 === 1);
    b.heard('BTCUSD', c[odd + 1]!.time + 60_000); b.heard('BTCUSD', c[odd + 1]!.time + 90_000); b.heard('BTCUSD', c.at(-2)!.time); await b.learn('BTCUSD', c); expect(b.info('BTCUSD').crowd).toBe(1);
    const plain = new IfaBrain({ file, now }); await plain.learn('BTCUSD', c); expect(b.info('BTCUSD').moments).toBe(plain.info('BTCUSD').moments + 1); expect(new IfaBrain({ file, dir, now }).info('BTCUSD').crowd).toBe(1);
  });
  it('proposes a shape only with its points, and a trade only once it broke', async () => {
    const { file } = onDisk(), b = new IfaBrain({ file }), c = walk(9000, 4); let n = 0; for (let i = 2000; i < 9000 && n < 12; i += 29) { const part = c.slice(i - 1400, i), v = (await b.look('XAUUSD', part))!, d = b.idea('XAUUSD'); if (!d) continue; n++; if (d.stage === 'forming') expect(v.drawn.length).toBeGreaterThan(0); else expect(d.side === 'long' ? part.at(-1)!.close > d.level : part.at(-1)!.close < d.level).toBe(true); expect(d.points.length).toBeGreaterThan(2); expect(d.points.every((p) => part.some((x) => x.time === p.t && x.high >= p.price - 1e-9 && x.low <= p.price + 1e-9))).toBe(true); if (d.stage === 'forming') expect(d.plan).toBeNull(); if (d.plan) expect(Math.sign(d.plan.target - d.plan.entry)).toBe(d.side === 'long' ? 1 : -1); expect(d.proven).toBe(false); expect(ifaText('XAUUSD', v, d)).toMatch(/NOT yet proven.*\nShape: /); } expect(n).toBeGreaterThan(2);
  }, 60_000);
  it('the thought kept for learning is the one it has live', async () => { const { file } = onDisk(), c = walk(2200), net = new IfaNet(tiny()), r = readCandles(c), at = 1800; const a = net.think(windowOf(c, r, at)), part = c.slice(at - WARM, at + WINDOW), b = net.think(windowOf(part, readCandles(part), WARM)); for (let i = a.length - 16; i < a.length; i++) expect(b[i]!).toBeCloseTo(a[i]!, 3); expect(new IfaBrain({ file }).about.width).toBe(16); });
});
describe('the bot and the IFA brain', () => {
  const q = (verdict: Quality['verdict']): Quality => ({ verdict, auc: 0.6, testSize: 500, spread: 0.1, brier: 0.2, baseBrier: 0.24, text: '' }), look = (buy: number, sell: number, lean: Outlook['lean'], v: Quality['verdict'] = 'weak'): Outlook => ({ buy: { chance: buy, expectedR: 0.1, base: 0.42 }, sell: { chance: sell, expectedR: 0.1, base: 0.42 }, lean, quality: { buy: q(v), sell: q(v) } });
  const view = (ifa: MarketView['ifa'], more: Partial<MarketView> = {}): MarketView => ({ symbol: 'XAUUSD', price: 2400, atr: 4, open: true, outlook: null, ifa, ...more }), cfg = { ...DEFAULT_BOT, brains: { model: false, engine: false, ifa: true, trend: false } }, run = (v: MarketView, c = cfg, today = 0) => decide(v, c, [], today, () => null)[0]!;
  it('practises with a quarter of the size until it is proven', () => { const d = run(view({ outlook: look(0.5, 0.4, 'none'), sees: ['falling wedge'] })); expect(d).toMatchObject({ brain: 'ifa', direction: 'long', entry: 2400, stop: 2394, target: 2409, mult: PRACTICE.size, maxBars: 48 }); expect('why' in d && d.why).toMatch(/falling wedge.*Practice/); });
  it('takes the full size once it has beaten guessing', () => { expect(run(view({ outlook: look(0.4, 0.5, 'sell', 'useful'), sees: [] }))).toMatchObject({ direction: 'short', stop: 2406, target: 2391, mult: 1 }); });
  it('stays out without an edge, when closed, after the daily loss, and when it is switched off', () => { const o = { outlook: look(0.5, 0.4, 'none'), sees: [] }; expect(run(view({ outlook: look(0.44, 0.42, 'none'), sees: [] }))).toHaveProperty('skip'); expect(run(view(o, { open: false }))).toHaveProperty('skip'); expect(run(view(o), cfg, -3)).toHaveProperty('skip'); expect(decide(view(o), { ...cfg, brains: { ...cfg.brains, ifa: false } }, [], 0, () => null)).toEqual([]); });
  it('says why when it cannot think', () => { expect(run(view('Needs more candle history (900 so far).'))).toEqual({ brain: 'ifa', skip: 'Needs more candle history (900 so far).' }); });
});
