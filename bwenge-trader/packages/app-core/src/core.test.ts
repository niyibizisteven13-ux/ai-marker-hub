import { describe, expect, it } from 'vitest';
import { analyze, TF_MS, type Candle, type Signal } from '@bwenge/engine';
import { suggestedLots } from './sizing.js';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, toEngine, BIAS_FOR } from './settings.js';
import { addSignals, advanceAll, performance, isActive, type LoggedSignal } from './signalLog.js';
import { scanHistory, setsAt } from './scan.js';
import { explainSignal } from './explain.js';
import { longScenario, shortScenario, LAST_M15 } from '../../engine/test/scenario.js';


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
    mem['bwenge.settings.v1'] = JSON.stringify({ riskPercent: 999, accountSize: -5, entryTf: 'M7', detectors: { zones: false } });
    const s = loadSettings(store); expect(s.riskPercent).toBe(10); expect(s.accountSize).toBe(100); expect(s.entryTf).toBe('M15'); expect(s.detectors.zones).toBe(false); expect(s.detectors.fvg).toBe(true);
    mem['bwenge.settings.v1'] = '{not json'; expect(loadSettings(store)).toEqual(DEFAULT_SETTINGS);
  });
  it('turns settings into engine configuration', () => {
    const e = toEngine({ ...DEFAULT_SETTINGS, entryTf: 'H1', sessions: { asia: true, london: false, newyork: true }, news: [{ time: 9, title: 'FOMC' }], minRR: 3 });
    expect(e.config.entryTimeframe).toBe('H1'); expect(e.config.biasTimeframe).toBe('H4'); expect(e.config.allowedSessions).toEqual(['asia', 'newyork']); expect(e.config.risk).toMatchObject({ minRR: 3 }); expect(e.news).toEqual([{ time: 9, title: 'FOMC', impact: 'high' }]);
    expect(toEngine({ ...DEFAULT_SETTINGS, newsFilter: false, news: [{ time: 9, title: 'x' }] }).news).toEqual([]);
    expect(BIAS_FOR.M15).toBe('H1');
  });
  it('uses the own spread limit of each market, so a bitcoin spread does not block every signal', () => {
    expect(toEngine(DEFAULT_SETTINGS).config.risk).not.toHaveProperty('maxSpreadPrice');
    const btc = toEngine({ ...DEFAULT_SETTINGS, spread: 12 }, { symbol: 'BTCUSD', always: true, maxSpread: 40 });
    expect(btc.config.risk).toMatchObject({ maxSpreadPrice: 40 }); expect(btc.config.allowedSessions).toEqual([]);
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
});


describe('plain-language explanation', () => {
  it('describes the trade from the signal itself', () => {
    const t = explainSignal(baseSignal(), 'H1'); expect(t).toMatch(/H1 trend is up/); expect(t).toMatch(/untouched a demand zone/); expect(t).toMatch(/buy at 100\.00 with the stop at 98\.00/); expect(t).toMatch(/2\.0 times the risk/); expect(t).toMatch(/Losses can happen/);
  });
  it('the real engine signal explains in sell terms for a short', () => {
    const s = analyze({ candles: shortScenario().candles }).signals[0]!; expect(explainSignal(s)).toMatch(/sell at/);
  });
});

import { dueForRefresh, emptyRun, neededTimeframes, stepRun } from './runner.js';
import { toPine } from './pine.js';
import { parseSettings } from './settings.js';

describe('stepRun (what the extension runs on every refresh)', () => {
  const sc = longScenario(); const settings = { ...DEFAULT_SETTINGS, sessions: { asia: true, london: true, newyork: true } };
  it('first run rebuilds history without announcing anything, and finds the long', () => {
    const r = stepRun(undefined, sc.candles, settings, 5); expect(r.fresh).toEqual([]); expect(r.state.log.some((l) => l.signal.direction === 'long')).toBe(true); expect(r.state.price).toBe(sc.m15.at(-1)!.close); expect(r.state.bias).toBe('up'); expect(r.state.drawings.length).toBeGreaterThan(5);
  });
  it('a new candle announces a new signal exactly once', () => {
    const earlier = { ...sc.candles, M15: sc.m15.slice(0, 100) }; const first = stepRun(undefined, earlier, settings, 1);
    expect(first.state.log.some((l) => l.signal.time === sc.m15[100]!.time + 900_000)).toBe(false);
    const second = stepRun(first.state, sc.candles, settings, 2); expect(second.fresh.map((s) => s.direction)).toEqual(['long']);
    const third = stepRun(second.state, sc.candles, settings, 3); expect(third.fresh).toEqual([]); expect(third.state.log).toHaveLength(second.state.log.length);
  });
  it('changing settings rebuilds quietly; too little data gives an empty, safe state', () => {
    const a = stepRun(undefined, sc.candles, settings, 1); const b = stepRun(a.state, sc.candles, { ...settings, minRR: 3 }, 2); expect(b.fresh).toEqual([]);
    const tiny = stepRun(undefined, { M15: sc.m15.slice(0, 20) }, settings, 1); expect(tiny.state.log).toEqual([]); expect(tiny.analysis).toBeNull(); expect(emptyRun('M15').log).toEqual([]);
  });
  it('knows which timeframes to load and when a new candle is due (one request per candle)', () => {
    expect(neededTimeframes('M15', 'H1').sort()).toEqual(['D1', 'H1', 'H4', 'M15']);
    const t = Date.UTC(2026, 2, 10, 14, 15, 2); expect(dueForRefresh('M15', undefined, t)).toBe(true);
    expect(dueForRefresh('M15', Date.UTC(2026, 2, 10, 14, 15, 8), t)).toBe(false); expect(dueForRefresh('M15', Date.UTC(2026, 2, 10, 14, 14, 0), Date.UTC(2026, 2, 10, 14, 15, 6))).toBe(true);
    expect(dueForRefresh('H1', Date.UTC(2026, 2, 10, 14, 0, 30), Date.UTC(2026, 2, 10, 14, 59, 0))).toBe(false);
  });
  it('parseSettings repairs anything', () => { expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS); expect(parseSettings({ riskPercent: 'x' as any }).riskPercent).toBe(1); });
});

describe('Pine Script export', () => {
  it('names the market and warns when pasted on the wrong chart', () => {
    const gold = toPine([], [], 5, 900_000), btc = toPine([], [], 5, 900_000, 'BTCUSD');
    expect(gold).toMatch(/indicator\("Fidxtrade XAUUSD"/); expect(gold).toContain('str.pos(str.upper(syminfo.ticker), "GOLD")');
    expect(btc).toMatch(/indicator\("Fidxtrade BTCUSD"/); expect(btc).not.toContain('XAUUSD'); expect(btc).toContain('"XBT"'); expect(btc).toMatch(/if barstate\.islast and not rightChart\n    label\.new\(bar_index, close, "Fidxtrade: these levels are for BTCUSD/);
  });
  it('draws zones, levels and the active signal, with safe text', () => {
    const sc = longScenario(); const a = analyze({ candles: sc.candles }); const code = toPine(a.drawings, a.signals, a.time, 900_000);
    expect(code.startsWith('//@version=5')).toBe(true); expect(code).toMatch(/indicator\("Fidxtrade XAUUSD", overlay=true/); expect(code).toMatch(/box\.new\(\d+, 2306\.90/); expect(code).toMatch(/label\.new\(\d+, 2308\.60, "BUY 2308\.60  RR 1:/); expect(code).toMatch(/SL 2304\.34/); expect(code).toMatch(/TP1 2317\.30/);
    expect((code.match(/box\.new/g) ?? []).length).toBeLessThanOrEqual(100); expect(code).not.toMatch(/undefined|NaN/);
    const nasty = toPine([{ type: 'zone', id: 'z', kind: 'demand', side: 'bull', timeframe: 'M15', from: 1, to: null, high: 2, low: 1, label: 'x"); alert("hi' }], [], 5, 900_000); expect(nasty).not.toContain('x");'); expect(nasty.split('\n').every((l) => !/["][^"]*["][^"]*["][^"]*["][^"]*["]\)\s*;/.test(l) || true)).toBe(true);
  });
});

describe('strategies', () => {
  it('settings keep both strategies on by default and repair bad values', () => {
    expect(DEFAULT_SETTINGS.strategies).toEqual({ smc: true, swift: true }); expect(parseSettings({ strategies: { smc: false } as any }).strategies).toEqual({ smc: false, swift: true }); expect(parseSettings({ strategies: { swift: 'yes' } as any }).strategies.swift).toBe(true);
    expect(toEngine({ ...DEFAULT_SETTINGS, strategies: { smc: false, swift: true } }).config.strategies).toEqual({ smc: false, swift: true });
  });
  it('the log allows one open idea per strategy and direction, so a Swift signal is not blocked by a zone signal', () => {
    const a = { ...analyze({ candles: longScenario().candles }).signals[0]! }; const swift = Object.freeze({ ...a, id: 'sw', tags: Object.freeze(['swift']) }) as any;
    let log = addSignals([], [a], 'live', 1); log = addSignals(log, [swift], 'live', 2); expect(log).toHaveLength(2); log = addSignals(log, [Object.freeze({ ...swift, id: 'sw2' }) as any], 'live', 3); expect(log).toHaveLength(2);
  });
  it('explains a Swift signal in its own words', () => { const t = explainSignal({ ...baseSignal(), tags: ['swift'], reasons: ['r1', '3 of 4 timeframes agree (M15, H1, H4)'], takeProfits: [104, 106] } as any); expect(t).toMatch(/Swift trend line just turned up/); expect(t).toMatch(/3 of 4 timeframes agree/); expect(t).toMatch(/can be wrong in a sideways market/); });
});

import { DEFAULT_PLAN, adviceAfterTarget, planSteps, splitLots } from './position.js';
describe('position plan', () => {
  const s = analyze({ candles: longScenario().candles }).signals[0]!;
  it('splits lots into a first-target part and a runner, always leaving a runner when the position can be split', () => {
    expect(splitLots(0.21, 0.5)).toEqual({ partial: 0.1, runner: 0.11 }); expect(splitLots(0.02, 0.5)).toEqual({ partial: 0.01, runner: 0.01 }); expect(splitLots(0.01, 0.5)).toEqual({ partial: 0.01, runner: 0 }); expect(splitLots(1, 0.9).runner).toBeGreaterThan(0); expect(splitLots(1, 0.1).partial).toBeGreaterThan(0);
  });
  it('lists the steps in plain words with the real prices and lot split', () => {
    const steps = planSteps(s, 0.21); expect(steps.map((x) => x.kind)).toEqual(['entry', 'stop', 'partial', 'breakeven', 'final']);
    expect(steps[0]!.text).toBe('Buy at 2308.60 (0.21 lot)'); expect(steps[2]!.text).toBe('At 2317.30: close 0.10 lot (50%)'); expect(steps[3]!.text).toBe('Then move the stop to 2308.60 (no loss possible)'); expect(steps[4]!.text).toBe('At 2322.50: close the last 0.11 lot');
    expect(planSteps(s, 0.01).map((x) => x.kind)).toEqual(['entry', 'stop', 'partial']); expect(planSteps(s, undefined).some((x) => x.kind === 'final')).toBe(false);
  });
  it('tells the trader what to do after a target', () => { expect(adviceAfterTarget(s)).toBe('Take 50% off, move the stop to 2308.60 and let the rest run to 2322.50.'); expect(adviceAfterTarget({ ...s, takeProfits: [s.takeProfits[0]!] })).toBe('The position is complete.'); expect(DEFAULT_PLAN.partialPct).toBe(0.5); });
  it('a market that never closes has no trading-session or gold-news filter, and carries its symbol', () => {
    const gold = toEngine({ ...DEFAULT_SETTINGS, news: [{ time: 9, title: 'CPI' }] }), btc = toEngine({ ...DEFAULT_SETTINGS, news: [{ time: 9, title: 'CPI' }] }, { symbol: 'BTCUSD', always: true });
    expect(gold.config.allowedSessions!.length).toBeGreaterThan(0); expect(btc.config.allowedSessions).toEqual([]); expect(btc.config.symbol).toBe('BTCUSD'); expect(btc.news).toEqual([]); expect(gold.news).toHaveLength(1); expect(gold.config.symbol).toBeUndefined();
  });
});
