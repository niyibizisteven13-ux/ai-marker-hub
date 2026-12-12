import { describe, expect, it } from 'vitest';
import { analyze, TF_MS, type Candle, type Signal } from '@bwenge/engine';
import { suggestedLots } from './sizing.js';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, toEngine, BIAS_FOR } from './settings.js';
import { addSignals, advanceAll, performance, isActive, type LoggedSignal } from './signalLog.js';
import { scanHistory, setsAt } from './scan.js';
import { layoutDrawings, layoutSignal, type Conv } from './drawings.js';
import { explainSignal } from './explain.js';
import { ReplayFeed } from './feed.js';
import { longScenario, shortScenario, LAST_M15 } from '../../../../packages/engine/test/scenario.js';

describe('suggestedLots', () => {
  it('risks the chosen percent: $10,000 at 1% with a $4.76 stop is 0.21 lots (rounded down)', () => {
    const l = suggestedLots(10_000, 1, 2309.1, 2304.34); expect(l.lots).toBe(0.21); expect(l.riskAmount).toBe(100); expect(l.riskPerLot).toBeCloseTo(476, 5); expect(l.tooBig).toBe(false);
  });
  it('works for shorts and never rounds up', () => { expect(suggestedLots(10_000, 1, 2291.4, 2295.66).lots).toBe(0.23); });
  it('flags a stop so wide that even the smallest lot is too much', () => { const l = suggestedLots(500, 1, 2300, 2200); expect(l.lots).toBe(0.01); expect(l.tooBig).toBe(true); });
  it('zero distance or zero risk gives 0 lots, not a crash', () => { expect(suggestedLots(10_000, 1, 2300, 2300).lots).toBe(0); expect(suggestedLots(10_000, 0, 2300, 2290).lots).toBe(0); });
});

describe('settings', () => {
  it('round-trips through storage and clamps nonsense', () => {
    const mem: Record<string, string> = {}; const store = { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => { mem[k] = v; } };
    saveSettings({ ...DEFAULT_SETTINGS, riskPercent: 2, news: [{ time: 5, title: 'NFP' }] }, store); expect(loadSettings(store).riskPercent).toBe(2); expect(loadSettings(store).news).toEqual([{ time: 5, title: 'NFP' }]);
    mem['bwenge.settings.v1'] = JSON.stringify({ riskPercent: 999, accountSize: -5, entryTf: 'W1', detectors: { zones: false } });
    const s = loadSettings(store); expect(s.riskPercent).toBe(10); expect(s.accountSize).toBe(100); expect(s.entryTf).toBe('M15'); expect(s.detectors.zones).toBe(false); expect(s.detectors.fvg).toBe(true);
    mem['bwenge.settings.v1'] = '{not json'; expect(loadSettings(store)).toEqual(DEFAULT_SETTINGS);
  });
  it('turns settings into engine configuration', () => {
    const e = toEngine({ ...DEFAULT_SETTINGS, entryTf: 'H1', sessions: { asia: true, london: false, newyork: true }, news: [{ time: 9, title: 'FOMC' }], minRR: 3 });
    expect(e.config.entryTimeframe).toBe('H1'); expect(e.config.biasTimeframe).toBe('H4'); expect(e.config.allowedSessions).toEqual(['asia', 'newyork']); expect(e.config.risk).toMatchObject({ minRR: 3 }); expect(e.news).toEqual([{ time: 9, title: 'FOMC', impact: 'high' }]);
    expect(toEngine({ ...DEFAULT_SETTINGS, newsFilter: false, news: [{ time: 9, title: 'x' }] }).news).toEqual([]);
    expect(BIAS_FOR.M15).toBe('H1');
  });
});

const baseSignal = (over: Partial<Signal> = {}): Signal => Object.freeze({ id: 'a', symbol: 'XAUUSD', timeframe: 'M15', time: 1000, direction: 'long', entryPrice: 100, stopLoss: 98, takeProfits: Object.freeze([104]), riskReward: 2, confidence: 70, reasons: Object.freeze(['r']), tags: Object.freeze(['demand', 'fresh', 'pin_bar']), invalidationLevel: 99, expiresAt: 1000 + 8 * 900_000, status: 'pending', ...over });
const candle = (n: number, o: number, h: number, l: number, c: number): Candle => ({ time: 1000 + n * 900_000, open: o, high: h, low: l, close: c });

describe('signal log', () => {
  it('adds a signal once and ignores a second idea in the same direction while one is open', () => {
    let log = addSignals([], [baseSignal()], 'live', 1); log = addSignals(log, [baseSignal()], 'live', 2); expect(log).toHaveLength(1);
    log = addSignals(log, [baseSignal({ id: 'b' })], 'live', 3); expect(log).toHaveLength(1);
    log = addSignals(log, [baseSignal({ id: 'c', direction: 'short', stopLoss: 102, takeProfits: [96], invalidationLevel: 101 })], 'live', 4); expect(log).toHaveLength(2);
  });
  it('advances open signals and stamps when they closed', () => {
    let log = addSignals([], [baseSignal()], 'live', 1); log = advanceAll(log, candle(0, 100, 101, 99.5, 100.5)); expect(log[0]!.signal.status).toBe('triggered');
    log = advanceAll(log, candle(1, 100.5, 105, 100, 104)); expect(log[0]!.signal.status).toBe('hit_tp'); expect(log[0]!.closedAt).toBeGreaterThan(0);
    expect(advanceAll(log, candle(2, 1, 2, 0, 1))).toBe(log); // finished signals are left alone (same object)
  });
  it('performance counts wins, losses and flags a small sample', () => {
    const mk = (id: string, status: Signal['status'], at: number): LoggedSignal => ({ signal: baseSignal({ id, status }), seenAt: 0, source: 'live', closedAt: at });
    const p = performance([mk('1', 'hit_tp', 1), mk('2', 'hit_sl', 2), mk('3', 'hit_sl', 3), mk('4', 'hit_tp', 4), mk('5', 'expired', 5), mk('6', 'pending', 6)]);
    expect(p).toMatchObject({ closed: 4, wins: 2, losses: 2, expired: 1, open: 1, winRate: 0.5, totalR: 2, longestLosingStreak: 2, reliable: false });
    expect(p.maxDrawdownR).toBe(2); expect(p.avgR).toBeCloseTo(0.5); expect(p.profitFactor).toBeCloseTo(2); expect(p.warning).toMatch(/unreliable/); expect(performance([]).warning).toMatch(/No finished/);
    expect(isActive(baseSignal())).toBe(true);
  });
});

describe('history scan and analysis on the engine scenario', () => {
  const sc = longScenario();
  it('finds the long setup in history, with no lookahead (setsAt cuts to what had closed)', () => {
    const cut = setsAt(sc.candles, LAST_M15 + TF_MS.M15 - TF_MS.M15); expect(cut.M15!.at(-1)!.time).toBe(LAST_M15 - TF_MS.M15);
    const log = scanHistory(sc.candles, { allowedSessions: [] } as any, 'M15', [], 0.3, 60, 0);
    expect(log.map((l) => l.signal.direction)).toContain('long');
  });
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
  it('draws a signal as a green reward box and a red risk box with the RR label', () => {
    const s = baseSignal({ time: 50 * 900_000, entryPrice: 2308, stopLoss: 2304, takeProfits: [2316, 2320], expiresAt: 58 * 900_000 });
    const items = layoutSignal(s, conv, 60 * 900_000); const rects = items.filter((i) => i.kind === 'rect') as Array<{ y1: number; y2: number; fill: string }>;
    expect(rects).toHaveLength(2); expect(rects[0]!.fill).toContain('34,197,154'); expect(rects[1]!.fill).toContain('240,82,82');
    expect(items.some((i) => i.kind === 'text' && /BUY 2308\.00 · RR 2\.0/.test(i.text))).toBe(true);
    expect(layoutSignal({ ...s, status: 'hit_tp' }, conv, 60 * 900_000).filter((i) => i.kind === 'rect')[0]).toMatchObject({ fill: expect.stringContaining('0.064') });
  });
});

describe('plain-language explanation', () => {
  it('describes the trade from the signal itself', () => {
    const t = explainSignal(baseSignal(), 'H1'); expect(t).toMatch(/H1 trend is up/); expect(t).toMatch(/untouched a demand zone/); expect(t).toMatch(/buy at 100\.00 with the stop at 98\.00/); expect(t).toMatch(/2\.0 times the risk/); expect(t).toMatch(/Losses can happen/);
  });
  it('the real engine signal explains in sell terms for a short', () => {
    const s = analyze({ candles: shortScenario().candles }).signals[0]!; expect(explainSignal(s)).toMatch(/sell at/);
  });
});
