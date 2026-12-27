import { typedTf } from './keys.js';
import { describe, expect, it } from 'vitest';
import type { Candle, Signal } from '@bwenge/engine';
import { layoutDrawings, layoutSignal, type Conv } from './drawings.js';
import { ReplayFeed } from './feed.js';

const baseSignal = (over: Partial<Signal> = {}): Signal => Object.freeze({ id: 'a', symbol: 'XAUUSD', timeframe: 'M15', time: 1000, direction: 'long', entryPrice: 100, stopLoss: 98, takeProfits: Object.freeze([104]), riskReward: 2, confidence: 70, reasons: Object.freeze(['r']), tags: Object.freeze(['demand', 'fresh', 'pin_bar']), invalidationLevel: 99, expiresAt: 1000 + 8 * 900_000, status: 'pending', ...over });
const candle = (n: number, o: number, h: number, l: number, c: number): Candle => ({ time: 1000 + n * 900_000, open: o, high: h, low: l, close: c });

describe('replay feed', () => {
  it('replay feed steps forward and rebuilds higher timeframes from M5', () => {
    const base: Candle[] = Array.from({ length: 4000 }, (_, i) => ({ time: i * 300_000, open: 100, high: 101, low: 99, close: 100 }));
    const f = new ReplayFeed('file', 'x', base, 'M5', 0.5); const a = f.snapshot(); f.step(12); const b = f.snapshot();
    expect(b.replay!.index).toBe(a.replay!.index + 12); expect(b.version).toBeGreaterThan(a.version); expect(b.sets.H1!.length).toBeGreaterThan(0); expect(b.sets.M15!.at(-1)!.time).toBeGreaterThan(a.sets.M15!.at(-1)!.time);
    f.seek(1); expect(f.snapshot().replay!.index).toBe(4000);
  });
});

describe('drawing layout', () => {
  const conv: Conv = { lastPrice: 2308, width: 800, height: 400, firstTime: 0, lastTime: 99 * 900_000, barMs: 900_000, timeToX: (ms) => (ms / 900_000) * 8, priceToY: (p) => (2320 - p) * 10 };
  it('paints a zone as a box from its start to the right edge and skips what is off screen', () => {
    const items = layoutDrawings([{ type: 'zone', id: 'z', kind: 'demand', side: 'bull', timeframe: 'M15', from: 10 * 900_000, to: null, high: 2307, low: 2305, label: 'Demand fresh · 80' }, { type: 'zone', id: 'z2', kind: 'demand', side: 'bull', timeframe: 'M15', from: 0, to: null, high: 9999, low: 9998, label: 'x' }], { ...conv, priceToY: (p) => (p > 3000 ? null : (2320 - p) * 10) }, new Set());
    const r = items.find((i) => i.kind === 'rect')!; expect(r).toMatchObject({ x1: 80, x2: 800, y1: 130, y2: 150 }); expect(items.filter((i) => i.kind === 'rect')).toHaveLength(1);
  });
  it('keeps only the nearest few levels of a noisy kind and does not stack labels', () => {
    const lines = Array.from({ length: 8 }, (_, i) => ({ type: 'line' as const, id: `l${i}`, kind: 'support' as const, timeframe: 'M15' as const, price: 2300 - i * 0.5, from: 0, to: null, label: 'S' }));
    expect(layoutDrawings(lines, conv, new Set()).filter((i) => i.kind === 'line')).toHaveLength(3);
  });
  it('does not repeat the engine’s own signal lines (the position box replaces them)', () => {
    const items = layoutDrawings([{ type: 'line', id: 'SIG:entry', kind: 'entry', timeframe: 'M15', price: 2300, from: 0, to: null, label: 'e' }], conv, new Set(['SIG'])); expect(items).toHaveLength(0);
  });
  it('the clean view keeps only the few zones and levels nearest to price and drops the rest, the full view keeps them', () => {
    const z = (id: string, kind: 'demand' | 'supply' | 'fvg' | 'orderBlock', mid: number) => ({ type: 'zone' as const, id, kind, side: kind === 'supply' ? 'bear' as const : 'bull' as const, timeframe: 'M15' as const, from: 0, to: null, high: mid + 1, low: mid - 1, label: id });
    const l = (id: string, kind: 'support' | 'resistance' | 'session' | 'prevDay' | 'liquidity', price: number) => ({ type: 'line' as const, id, kind, timeframe: 'M15' as const, price, from: 0, to: null, label: id });
    const d = [z('d1', 'demand', 2306), z('d2', 'demand', 2300), z('d3', 'demand', 2290), z('s1', 'supply', 2312), z('f1', 'fvg', 2304), z('o1', 'orderBlock', 2305), z('o2', 'orderBlock', 2303), l('sr1', 'support', 2301), l('se1', 'session', 2310), l('p1', 'prevDay', 2314), l('p2', 'prevDay', 2295), l('p3', 'prevDay', 2280), l('q1', 'liquidity', 2309), l('q2', 'liquidity', 2302), { type: 'label' as const, id: 'h', kind: 'structure' as const, timeframe: 'M15' as const, time: 5 * 900_000, price: 2305, text: 'HH' }];
    const ids = (mode: 'clean' | 'full') => layoutDrawings(d, { ...conv, mode }, new Set()).filter((i) => i.kind === 'rect' || i.kind === 'line').length;
    const clean = layoutDrawings(d, { ...conv, mode: 'clean' }, new Set()), full = layoutDrawings(d, { ...conv, mode: 'full' }, new Set());
    expect(clean.filter((i) => i.kind === 'rect')).toHaveLength(4); // 2 demand + 1 supply + 1 order block, no FVG
    expect(clean.filter((i) => i.kind === 'line')).toHaveLength(3); // 2 previous-day levels + 1 liquidity, no session or support
    expect(clean.some((i) => i.kind === 'text' && i.text === 'HH')).toBe(false); expect(full.some((i) => i.kind === 'text' && i.text === 'HH')).toBe(true);
    expect(ids('clean')).toBeLessThan(ids('full'));
  });
  it('draws a signal as a green reward box and a red risk box with the RR label', () => {
    const s = baseSignal({ time: 50 * 900_000, entryPrice: 2308, stopLoss: 2304, takeProfits: [2316, 2320], expiresAt: 58 * 900_000 });
    const items = layoutSignal(s, conv, 60 * 900_000); const rects = items.filter((i) => i.kind === 'rect') as Array<{ y1: number; y2: number; fill: string }>;
    expect(rects).toHaveLength(2); expect(rects[0]!.fill).toContain('62,207,142'); expect(rects[1]!.fill).toContain('255,107,107');
    expect(items.some((i) => i.kind === 'text' && /BUY 2308\.00 · RR 2\.0/.test(i.text))).toBe(true);
    expect(layoutSignal({ ...s, status: 'hit_tp' }, conv, 60 * 900_000).filter((i) => i.kind === 'rect')[0]).toMatchObject({ fill: expect.stringContaining('0.064') });
  });
});


import { applyTick, begun, LiveFeed } from './feed.js';
describe('a candle that is still open starts where it really started', () => {
  const T = Date.UTC(2026, 2, 11), F = 300_000, k = (time: number, open: number, high: number, low: number, close: number): Candle => ({ time, open, high, low, close });
  const m5 = [k(T - F, 1, 99, 0.1, 5), k(T, 5, 8, 4, 6), k(T + F, 6, 9, 5, 7), k(T + 2 * F, 7, 7.5, 3, 7.2)], tick = k(T + 3 * F, 7.2, 7.4, 7.1, 7.3);
  it('takes the open, high and low from the candles inside it, on every timeframe', () => {
    const old = [k(T - 86_400_000, 1, 2, 1, 2)], out = applyTick({ M5: m5, H1: old, H4: old, D1: old }, tick); for (const tf of ['H1', 'H4', 'D1'] as const) expect(out[tf]!.at(-1)).toEqual(k(T, 5, 9, 3, 7.3)); expect(out.M5!.at(-1)).toEqual(tick);
  });
  it('without smaller candles it is the tick itself', () => { expect(begun(undefined, T, 3_600_000, tick)).toEqual({ ...tick, time: T }); });
});
describe('live tick', () => {
  const c = (time: number, o: number, h: number, l: number, cl: number) => ({ time, open: o, high: h, low: l, close: cl });
  const M5 = 300_000, H = 3_600_000, T0 = Date.UTC(2026, 11, 9, 10, 0);
  const sets = () => ({ M5: [c(T0 - M5, 1, 2, 0.5, 1.5), c(T0, 1.5, 2, 1, 1.8)], M15: [c(T0, 1.4, 2, 1, 1.8)], H1: [c(T0, 1.4, 2.5, 0.8, 1.8)] });
  it('moves the last candle of every timeframe: new high, low and close, same open', () => {
    const out = applyTick(sets(), c(T0, 1.5, 2.4, 0.9, 2.2)); expect(out.M5!.at(-1)).toEqual(c(T0, 1.5, 2.4, 0.9, 2.2)); expect(out.M15!.at(-1)).toEqual(c(T0, 1.4, 2.4, 0.9, 2.2)); expect(out.H1!.at(-1)).toEqual(c(T0, 1.4, 2.5, 0.8, 2.2));
  });
  it('starts a new candle where the clock moves into a new bucket, and leaves the others alone', () => {
    const out = applyTick(sets(), c(T0 + M5, 2.2, 2.3, 2.1, 2.25)); expect(out.M5!).toHaveLength(3); expect(out.M15!.at(-1)).toMatchObject({ time: T0, high: 2.3, close: 2.25 }); expect(out.M15!).toHaveLength(1); expect(out.H1!).toHaveLength(1);
    const next = applyTick(sets(), c(T0 + H, 3, 3.1, 2.9, 3)); expect(next.H1!.at(-1)).toEqual(c(T0 + H, 3, 3.1, 2.9, 3));
  });
  it('returns the same object when nothing changed, and ignores an old candle', () => {
    const s = sets(); expect(applyTick(s, c(T0, 1.5, 2, 1, 1.8))).toBe(s); expect(applyTick(s, c(T0 - 10 * M5, 9, 9, 9, 9))).toBe(s);
  });
  it('a live feed asks for the tick, shows the moving candle to subscribers, and stops with the feed', async () => {
    let calls = 0; const f = new LiveFeed(async (tf) => (tf === 'M5' ? [c(T0, 1, 2, 1, 1.5)] : [c(T0, 1, 2, 1, 1.5)]), ['M5', 'M15'], 500, () => T0, 'XAUUSD', async () => { calls++; return { candle: c(T0, 1, 2.6, 1, 2.4), fast: true }; }, 10);
    let seen = 0; f.subscribe(() => seen++); f.start(); await new Promise((r) => setTimeout(r, 60)); expect(f.snapshot().sets.M5!.at(-1)!.close).toBe(2.4); expect(f.snapshot().sets.M15!.at(-1)!.high).toBe(2.6); const n = calls; f.stop(); await new Promise((r) => setTimeout(r, 40)); expect(calls).toBe(n);
  });
});

describe('live feed speed', () => {
  it('polls every second while the server has real-time ticks, and slowly otherwise', async () => {
    const stamps: number[] = []; const mk = (fast: boolean) => async () => { stamps.push(Date.now()); return { candle: { time: 0, open: 1, high: 1, low: 1, close: 1 }, fast }; };
    const run = async (fast: boolean) => { stamps.length = 0; const f = new LiveFeed(async () => [{ time: 0, open: 1, high: 1, low: 1, close: 1 }], ['M5'], 500, Date.now, 'XAUUSD', mk(fast), 1500); f.start(); await new Promise((r) => setTimeout(r, 4300)); f.stop(); return stamps.length; };
    const slow = await run(false), quick = await run(true); expect(quick).toBeGreaterThan(slow); expect(quick).toBeGreaterThanOrEqual(3);
  }, 20_000);
});

describe('live stream', () => {
  const c = (time: number, close: number) => ({ time, open: 1, high: Math.max(1, close), low: Math.min(1, close), close });
  const T0 = Date.UTC(2026, 2, 11, 10, 0);
  it('moves the candle on every pushed tick, tells the page at most four times a second, skips polling while pushes arrive, and closes with the feed', async () => {
    let push: (x: ReturnType<typeof c>) => void = () => {}, closed = false, polls = 0;
    const f = new LiveFeed(async () => [c(T0, 1.5)], ['M5'], 500, Date.now, 'XAUUSD', async () => { polls++; return { candle: c(T0, 9), fast: false }; }, 20, (on) => { push = on; return () => { closed = true; }; });
    let told = 0; f.subscribe(() => told++); f.start(); await new Promise((r) => setTimeout(r, 40)); const base = told;
    for (let i = 0; i < 30; i++) { push(c(T0, 2 + i / 100)); } expect(f.snapshot().sets.M5!.at(-1)!.close).toBeCloseTo(2.29, 5); await new Promise((r) => setTimeout(r, 400));
    expect(told - base).toBeLessThanOrEqual(3); expect(told - base).toBeGreaterThanOrEqual(1); const p = polls; await new Promise((r) => setTimeout(r, 100)); expect(polls).toBe(p); f.stop(); expect(closed).toBe(true);
  });
});

describe('live stream before the history has loaded', () => {
  it('keeps the newest pushed candle and applies it once the history arrives', async () => {
    const T = Date.UTC(2026, 2, 11, 10, 0); let push: (x: any) => void = () => {}; let release: () => void = () => {};
    const f = new LiveFeed(() => new Promise((ok) => { release = () => ok([{ time: T, open: 1, high: 2, low: 1, close: 1.5 }]); }), ['M5'], 500, Date.now, 'XAUUSD', undefined, 5000, (on) => { push = on; return () => {}; });
    f.start(); push({ time: T, open: 1, high: 3, low: 1, close: 2.8 }); release(); await new Promise((r) => setTimeout(r, 30)); expect(f.snapshot().sets.M5!.at(-1)).toMatchObject({ high: 3, close: 2.8 }); f.stop();
  });
});

import { readReply } from './useAi.js';
describe('reading a streamed answer', () => {
  const stream = (chunks: string[], type = 'application/x-ndjson') => new Response(new ReadableStream({ start(c) { const enc = new TextEncoder(); chunks.forEach((x) => c.enqueue(enc.encode(x))); c.close(); } }), { headers: { 'content-type': type } });
  it('reports each step as it arrives (even split across chunks) and returns the final answer', async () => {
    const steps: string[] = []; const out = await readReply(stream(['{"step":"Read the ma', 'rket"}\n{"step":"Read the technicals"}\n{"final":{"answer":"ok"},', '"status":200}\n']), (s) => steps.push(s)); expect(steps).toEqual(['Read the market', 'Read the technicals']); expect(out).toMatchObject({ answer: 'ok', __ok: true, __status: 200 });
  });
  it('carries an error status from the last line, and treats a cut-off stream as a failure', async () => {
    expect(await readReply(stream(['{"step":"x"}\n{"final":{"error":"busy"},"status":503}\n']), () => {})).toMatchObject({ error: 'busy', __ok: false, __status: 503 }); expect(await readReply(stream(['{"step":"x"}\n']), () => {})).toMatchObject({ __ok: false });
  });
  it('reads a plain JSON answer as before', async () => { expect(await readReply(stream(['{"answer":"hi"}'], 'application/json'), () => {})).toMatchObject({ answer: 'hi', __ok: true }); });
});

import { loadLayer, saveLayer, EMPTY_LAYER } from './useAi.js';
describe('what the AI drew is remembered', () => {
  const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); }, m }; };
  const layer = { drawings: [{ type: 'zone', id: 'z', kind: 'demand', side: 'bull', timeframe: 'M15', from: 1, to: null, high: 2, low: 1, label: 'Wait for entry' }] as never, plan: null };
  it('keeps the drawings for a market, loads them back, and keeps each market apart', async () => {
    const s = store(); (globalThis as any).localStorage = s; saveLayer('BTCUSD', layer, 1000); expect(loadLayer('BTCUSD', 2000).drawings).toHaveLength(1); expect(loadLayer('XAUUSD', 2000)).toBe(EMPTY_LAYER); expect(s.m.has('bwenge.ailayer.v1.BTCUSD')).toBe(true);
  });
  it('forgets them after a week, after they are cleared, and when the saved data is broken', async () => {
    const s = store(); (globalThis as any).localStorage = s; saveLayer('BTCUSD', layer, 1000); expect(loadLayer('BTCUSD', 1000 + 8 * 86_400_000)).toBe(EMPTY_LAYER); saveLayer('BTCUSD', EMPTY_LAYER); expect(s.m.has('bwenge.ailayer.v1.BTCUSD')).toBe(false); s.setItem('bwenge.ailayer.v1.BTCUSD', '{oops'); expect(loadLayer('BTCUSD')).toBe(EMPTY_LAYER);
  });
});

describe('raw live ticks for the chart', () => {
  it('hands every tick to chart listeners at once (not throttled), until they unsubscribe', async () => {
    const T = Date.UTC(2026, 2, 11, 10, 0); let push: (x: any) => void = () => {}; const f = new LiveFeed(async () => [{ time: T, open: 1, high: 2, low: 1, close: 1.5 }], ['M5'], 500, Date.now, 'XAUUSD', undefined, 5000, (on) => { push = on; return () => {}; });
    const seen: number[] = []; const off = f.onTick((c) => seen.push(c.close)); f.start(); await new Promise((r) => setTimeout(r, 30)); for (let i = 0; i < 20; i++) push({ time: T, open: 1, high: 3, low: 1, close: 2 + i / 100 }); expect(seen).toHaveLength(20); expect(seen.at(-1)).toBeCloseTo(2.19, 5);
    off(); push({ time: T, open: 1, high: 3, low: 1, close: 9 }); expect(seen).toHaveLength(20); f.stop();
  });
});

describe('trend lines, Fibonacci, markers and notes on the chart', () => {
  const B = 900_000; const conv: Conv = { lastPrice: 2308, width: 800, height: 400, firstTime: 0, lastTime: 99 * B, barMs: B, timeToX: (ms) => (ms >= 0 && ms <= 99 * B ? (ms / B) * 8 : null), priceToY: (p) => (2320 - p) * 10 };
  const base = { timeframe: 'M15' as const };
  it('draws a sloped line between its two points and runs it on to the right edge when asked', () => {
    const d = layoutDrawings([{ type: 'trend', id: 'ai-t0', ...base, t1: 20 * B, p1: 2300, t2: 60 * B, p2: 2310, extend: true, label: 'Floor' }], conv, new Set());
    const s = d.find((i) => i.kind === 'seg') as any; expect(s).toMatchObject({ x1: 160, y1: 200, x2: 800 }); expect(s.y2).toBeCloseTo(0, 5); expect(d.some((i) => i.kind === 'text' && i.text === 'Floor')).toBe(true);
    const flat = layoutDrawings([{ type: 'trend', id: 'ai-t1', ...base, t1: 20 * B, p1: 2300, t2: 60 * B, p2: 2310, extend: false, label: '' }], conv, new Set()).find((i) => i.kind === 'seg') as any; expect(flat).toMatchObject({ x2: 480, y2: 100 });
  });
  it('places a point that is older than the loaded candles by the chart\'s own candle spacing', () => {
    const s = layoutDrawings([{ type: 'trend', id: 'ai-t2', ...base, t1: -10 * B, p1: 2300, t2: 40 * B, p2: 2305, extend: false, label: '' }], conv, new Set()).find((i) => i.kind === 'seg') as any; expect(s.x1).toBeCloseTo(-80, 5);
  });
  it('draws the Fibonacci levels between the two prices, with the 50% and 61.8% lines stronger', () => {
    const d = layoutDrawings([{ type: 'fib', id: 'ai-f0', ...base, t1: 10 * B, p1: 2300, t2: 50 * B, p2: 2312, label: '' }], conv, new Set()); const lines = d.filter((i) => i.kind === 'line') as any[]; expect(lines).toHaveLength(7); expect(lines.map((l) => l.y)).toContain((2320 - (2312 + (2300 - 2312) * 0.618)) * 10);
    expect(d.filter((i) => i.kind === 'text').map((i: any) => i.text)).toContain('61.8%  2304.58'); expect((lines.find((l) => l.width === 1.5) as any)).toBeTruthy();
  });
  it('draws a vertical marker (only when on screen) and a note with a background', () => {
    const v = layoutDrawings([{ type: 'vline', id: 'ai-v0', ...base, time: 30 * B, label: 'Open' }, { type: 'vline', id: 'ai-v1', ...base, time: 500 * B, label: 'Far' }], conv, new Set()); expect(v.filter((i) => i.kind === 'vline')).toHaveLength(1);
    const n = layoutDrawings([{ type: 'note', id: 'ai-n0', ...base, time: 90 * B, price: 2310, text: 'Wait for a close above' }], conv, new Set()).find((i) => i.kind === 'text') as any; expect(n).toMatchObject({ text: 'Wait for a close above', x: 720, y: 100 }); expect(n.bg).toBeUndefined();
  });
});

import { newlyFired } from './useFired.js';
describe('alerts that fired', () => {
  const row = (id: string, status: string, firedAt?: number) => ({ id, symbol: 'BTCUSD', text: `t${id}`, status, firedAt, firedPrice: 1 });
  it('picks only fired alerts newer than the last one seen, newest first', () => {
    expect(newlyFired([row('a', 'fired', 100), row('b', 'fired', 300), row('c', 'expired', 400), row('d', 'cancelled'), row('e', 'fired', 200), row('f', 'fired', 50)], 99).map((x) => x.id)).toEqual(['b', 'e', 'a']); expect(newlyFired([row('a', 'fired', 100)], 100)).toEqual([]); expect(newlyFired([], 0)).toEqual([]);
  });
});

describe('the 1-minute chart', () => {
  const c = (time: number, o: number, h: number, l: number, cl: number) => ({ time, open: o, high: h, low: l, close: cl });
  const T0 = Date.UTC(2026, 11, 14, 10, 0), M1 = 60_000, M5 = 300_000;
  it('folds the 1-minute candle into the M1 list (not the 5-minute range), and starts a new minute at the bucket change', () => {
    const sets = { M1: [c(T0 + 2 * M1, 5, 6, 4, 5.5)], M5: [c(T0, 1, 9, 0.5, 5.5)] };
    const out = applyTick(sets, c(T0, 5.5, 9.5, 0.5, 7), c(T0 + 2 * M1, 5.5, 6.5, 4, 6.5)); expect(out.M1!.at(-1)).toEqual(c(T0 + 2 * M1, 5, 6.5, 4, 6.5)); expect(out.M5!.at(-1)).toMatchObject({ high: 9.5, close: 7 });
    const next = applyTick(sets, c(T0, 5.5, 9, 0.5, 6), c(T0 + 3 * M1, 6, 6.2, 5.9, 6.1)); expect(next.M1!).toHaveLength(2); expect(next.M1!.at(-1)).toEqual(c(T0 + 3 * M1, 6, 6.2, 5.9, 6.1));
    expect(applyTick(sets, c(T0, 5.5, 9, 0.5, 6)).M1).toBe(sets.M1); expect(applyTick({ M5: sets.M5 }, c(T0, 5.5, 9, 0.5, 6), c(T0, 1, 1, 1, 1)).M1).toBeUndefined();
  });
  it('loads M1 only when asked for, once, keeps it in the schedule, and moves it from pushed 1-minute candles', async () => {
    let push: (a: any, b?: any) => void = () => {}; const asked: string[] = []; const hist = async (tf: string) => { asked.push(tf); return [c(T0, 1, 2, 1, 1.5)]; };
    const f = new LiveFeed(hist as never, ['M5'], 500, Date.now, 'XAUUSD', undefined, 5000, (on) => { push = on; return () => {}; }); f.start(); await new Promise((r) => setTimeout(r, 30)); expect(asked).toEqual(['M5']);
    f.want('M1'); f.want('M1'); await new Promise((r) => setTimeout(r, 30)); expect(asked).toEqual(['M5', 'M1']); expect(f.snapshot().sets.M1).toHaveLength(1);
    const seen: any[] = []; f.onTick((a, b) => seen.push([a.close, b?.close])); push(c(T0, 1, 3, 1, 2.5), c(T0, 1.5, 2.2, 1.4, 2.1)); expect(seen).toEqual([[2.5, 2.1]]); expect(f.snapshot().sets.M1!.at(-1)).toMatchObject({ high: 2.2, close: 2.1 }); expect(f.snapshot().sets.M5!.at(-1)).toMatchObject({ high: 3, close: 2.5 }); f.stop();
  });
});

describe('3, 10 and 30 minute charts', () => {
  const T0 = Date.UTC(2026, 11, 14, 10, 0);
  const cd = (t: number, o: number, h: number, l: number, cl: number) => ({ time: t, open: o, high: h, low: l, close: cl });
  it('builds M3 from the 1-minute candles (including the forming one) and moves it with each tick, without any request for an M3 series', async () => {
    const asked: string[] = []; let push: (a: any, b?: any) => void = () => {}; const hist = async (tf: string) => { asked.push(tf); return tf === 'M1' ? [0, 1, 2, 3, 4].map((i) => cd(T0 + i * 60_000, 10 + i, 11 + i, 9 + i, 10.5 + i)) : [cd(T0, 10, 15, 9, 14)]; };
    const f = new LiveFeed(hist as never, ['M5'], 500, Date.now, 'XAUUSD', undefined, 5000, (on) => { push = on; return () => {}; }); f.start(); await new Promise((r) => setTimeout(r, 30));
    f.want('M3'); await new Promise((r) => setTimeout(r, 30)); expect(asked).toEqual(['M5', 'M1']); const m3 = f.snapshot().sets.M3!; expect(m3.map((x) => x.time)).toEqual([T0, T0 + 180_000]); expect(m3[0]).toMatchObject({ open: 10, high: 13, low: 9, close: 12.5 }); expect(m3[1]).toMatchObject({ open: 13, high: 15, low: 12, close: 14.5 });
    push(cd(T0, 10, 16, 9, 15), cd(T0 + 240_000, 14, 17, 13, 16.5)); expect(f.snapshot().sets.M3!.at(-1)).toMatchObject({ high: 17, close: 16.5 }); expect(f.snapshot().sets.M1!.at(-1)).toMatchObject({ close: 16.5 }); f.stop();
  });
  it('M10 and M30 come from the 5- and 15-minute candles the feed already has', async () => {
    const hist = async (tf: string) => (tf === 'M5' ? [0, 1, 2, 3].map((i) => cd(T0 + i * 300_000, 1 + i, 2 + i, i, 1.5 + i)) : [0, 1, 2].map((i) => cd(T0 + i * 900_000, 1 + i, 2 + i, i, 1.5 + i)));
    const f = new LiveFeed(hist as never, ['M5', 'M15'], 500, Date.now, 'XAUUSD'); f.start(); await new Promise((r) => setTimeout(r, 30)); f.want('M10'); f.want('M30'); const s = f.snapshot().sets; expect(s.M10).toHaveLength(2); expect(s.M10![1]).toMatchObject({ open: 3, close: 4.5 }); expect(s.M30).toHaveLength(2); expect(s.M30![1]).toMatchObject({ time: T0 + 1_800_000, open: 3 }); f.stop();
  });
});

describe('signal labels on the chart', () => {
  const B = 900_000, mk = (status: 'pending' | 'hit_tp', tps: number[]) => ({ id: 's1', symbol: 'XAUUSD', timeframe: 'M15', time: 50 * B, direction: 'long', entryPrice: 2400, stopLoss: 2394, takeProfits: tps, riskPercent: 1, riskReward: 1.5, confidence: 70, reasons: [], tags: [], invalidationLevel: 2392, expiresAt: 80 * B, status } as never);
  const conv = (width: number): Conv => ({ lastPrice: 2400, width, height: 400, firstTime: 0, lastTime: 99 * B, barMs: B, timeToX: (ms) => (ms / B) * (width / 100), priceToY: (p) => (2420 - p) * 10 });
  it('puts the labels at the right end of the box as pills, so they never print over the candles', () => {
    const t = layoutSignal(mk('pending', [2409, 2415]), conv(800), 60 * B).filter((i) => i.kind === 'text') as any[]; expect(t.length).toBe(4); for (const x of t) { expect(x.align).toBe('right'); expect(x.bg).toBeUndefined(); expect(x.x).toBeGreaterThan(400); }
  });
  it('shows no text on a finished signal, and only the entry, stop and first target on a narrow screen', () => {
    expect(layoutSignal(mk('hit_tp', [2409]), conv(800), 60 * B).filter((i) => i.kind === 'text')).toHaveLength(0); expect(layoutSignal(mk('hit_tp', [2409, 2415]), conv(800), 60 * B).filter((i) => i.kind === 'line' && i.dashed)).toHaveLength(1);
    expect(layoutSignal(mk('pending', [2409, 2415]), conv(400), 60 * B).filter((i) => i.kind === 'text')).toHaveLength(3);
  });
});

describe('the live chart appears with the first answer', () => {
  const cd = (t: number) => ({ time: t, open: 1, high: 2, low: 0.5, close: 1.5 });
  it('loads every timeframe at once and shows each one the moment it arrives (not after the slowest)', async () => {
    const T = Date.UTC(2026, 11, 14, 10, 0); const delay: Record<string, number> = { M1: 110, M5: 120, M15: 10, H1: 60, H4: 90, D1: 30 }; const started: string[] = [];
    const f = new LiveFeed((async (tf: string) => { started.push(tf); await new Promise((r) => setTimeout(r, delay[tf])); return [cd(T)]; }) as never); const versions: string[][] = []; f.subscribe(() => versions.push(Object.keys(f.snapshot().sets).sort())); f.start();
    await new Promise((r) => setTimeout(r, 25)); expect(started.sort()).toEqual(['D1', 'H1', 'H4', 'M1', 'M15', 'M5']); expect(Object.keys(f.snapshot().sets)).toEqual(['M15']); await new Promise((r) => setTimeout(r, 15)); expect(Object.keys(f.snapshot().sets).sort()).toEqual(['D1', 'M15']);
    await new Promise((r) => setTimeout(r, 160)); expect(Object.keys(f.snapshot().sets).sort()).toEqual(['D1', 'H1', 'H4', 'M1', 'M15', 'M5']); expect(versions[0]).toEqual(['M15']); f.stop();
  });
  it('keeps what did arrive when one timeframe fails, and says what went wrong', async () => {
    const f = new LiveFeed((async (tf: string) => { if (tf === 'H4') throw new Error('The data provider is rate limiting. Try again in a minute.'); return [cd(1)]; }) as never); f.start(); await new Promise((r) => setTimeout(r, 40));
    const s = f.snapshot(); expect(Object.keys(s.sets).sort()).toEqual(['D1', 'H1', 'M1', 'M15', 'M5']); expect(s.error).toContain('rate limiting'); expect(s.status).toBe('Live feed problem'); f.stop();
  });
  it('looks once more a few seconds later, to pick up what the server was still fetching, and not again', async () => {
    const calls: string[] = []; const f = new LiveFeed((async (tf: string) => { calls.push(tf); return [cd(1)]; }) as never, ['M15']); f.start(); await new Promise((r) => setTimeout(r, 20)); expect(calls).toEqual(['M15']);
    await new Promise((r) => setTimeout(r, 4100)); expect(calls).toEqual(['M15', 'M15']); f.stop(); const n = calls.length; await new Promise((r) => setTimeout(r, 200)); expect(calls.length).toBe(n);
  }, 15_000);
});

describe('typing a timeframe', () => {
  it('reads what traders type, and refuses charts that do not exist', () => { expect(['15', '4h', '1d', '1W', '240', '60m'].map(typedTf)).toEqual(['M15', 'H4', 'D1', 'W1', 'H4', 'H1']); expect(['7', '0', '9h', 'h', ''].map(typedTf)).toEqual([null, null, null, null, null]); });
});
