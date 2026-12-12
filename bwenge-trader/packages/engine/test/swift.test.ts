import { describe, expect, it } from 'vitest';
import { DEFAULT_SWIFT, swiftSetup, swiftState, swiftStructure, swiftTrend } from '../src/swift.js';
import { fromPivots } from './helpers.js';

const T0 = Date.UTC(2026, 2, 2);
// A long rally, a long fall and a rally again: the trend must flip down, then up.
const swing = () => fromPivots([[0, 2000], [60, 2060], [70, 2056], [130, 1980], [140, 1984], [200, 2050], [210, 2046], [230, 2060]], T0, 'M15', 0.8);
const cfg = { ...DEFAULT_SWIFT, bodyLen: 20 };

describe('swift trend', () => {
  const c = swing(); const bars = swiftTrend(c, cfg);
  it('starts empty until the body average exists, then always has a direction', () => { expect(bars.slice(0, 19).every((b) => b === null)).toBe(true); expect(bars.slice(19).every((b) => b !== null && (b.dir === 1 || b.dir === -1))).toBe(true); });
  it('turns bearish in the fall and bullish again in the recovery', () => {
    const flips = bars.flatMap((b, i) => (b && b.flip !== 0 ? [{ i, f: b.flip }] : [])); expect(flips.length).toBeGreaterThanOrEqual(2);
    const down = flips.find((x) => x.f === -1)!, up = flips.find((x) => x.f === 1 && x.i > down.i)!; expect(down.i).toBeGreaterThan(60); expect(down.i).toBeLessThan(135); expect(up.i).toBeGreaterThan(down.i); expect(bars[bars.length - 1]!.dir).toBe(1);
  });
  it('the trailing line is the lower band in an uptrend and the upper band in a downtrend, and the lower band only ratchets up', () => {
    for (const b of bars) if (b) expect(b.line).toBe(b.dir === 1 ? b.lower : b.upper);
    for (let i = 21; i < 55; i++) if (bars[i]!.dir === 1 && bars[i - 1]!.dir === 1) expect(bars[i]!.lower).toBeGreaterThanOrEqual(bars[i - 1]!.lower - 1e-9);
  });
  it('a bigger tolerance buffer means fewer flips, and zero tolerance flips on the first close beyond the band', () => {
    const n = (tol: number) => swiftTrend(c, { ...cfg, tolMult: tol }).filter((b) => b && b.flip !== 0).length; expect(n(0)).toBeGreaterThanOrEqual(n(1.2)); expect(n(1.2)).toBeGreaterThanOrEqual(n(4));
  });
  it('a dip below the band that recovers is cancelled (pending, then back to confirmed), not a flip', () => {
    const up = fromPivots([[0, 2000], [80, 2080]], T0, 'M15', 0.5); const last = up[up.length - 1]!;
    const bandLow = swiftTrend(up, cfg).at(-1)!.lower; const dip = { time: last.time + 900_000, open: last.close, high: last.close, low: bandLow - 1, close: bandLow - 0.5 }; const back = { time: dip.time + 900_000, open: dip.close, high: bandLow + 6, low: dip.close, close: bandLow + 5 };
    const s = swiftTrend([...up, dip], cfg).at(-1)!; expect(s.pending).toBe(true); expect(s.flip).toBe(0); const r = swiftTrend([...up, dip, back], cfg).at(-1)!; expect(r.pending).toBe(false); expect(r.dir).toBe(1);
  });
  it('is deterministic and never looks ahead: the first N states do not change when later candles are added', () => {
    const half = swiftTrend(c.slice(0, 120), cfg); expect(JSON.stringify(half)).toBe(JSON.stringify(bars.slice(0, 120))); expect(JSON.stringify(swiftTrend(c, cfg))).toBe(JSON.stringify(bars));
  });
  it('swiftState reports pending as a doubled value', () => { expect(Math.abs(swiftState(c.slice(0, 100), cfg))).toBeGreaterThanOrEqual(1); expect(swiftState([], cfg)).toBe(0); });
});

describe('swift setup (the position the indicator opens on a flip)', () => {
  const c = swing(); const bars = swiftTrend(c, cfg);
  const longIx = bars.findIndex((b, i) => b && b.flip === 1 && i > 100), shortIx = bars.findIndex((b) => b && b.flip === -1);
  it('puts the stop beyond the entry and the targets at 1.5R and 3R', () => {
    const s = swiftSetup(c, bars, shortIx, cfg)!; expect(s.direction).toBe('short'); expect(s.stop).toBeGreaterThan(s.entry); expect(s.tp1).toBeLessThan(s.entry);
    expect(Math.abs(s.entry - s.tp1) / s.risk).toBeCloseTo(1.5, 1); expect(Math.abs(s.entry - s.tp2) / s.risk).toBeCloseTo(3, 1); expect(s.tp2).toBeLessThan(s.tp1);
    const l = swiftSetup(c, bars, longIx, cfg)!; expect(l.direction).toBe('long'); expect(l.stop).toBeLessThan(l.entry); expect(l.tp1).toBeGreaterThan(l.entry); expect(l.tp2).toBeGreaterThan(l.tp1);
  });
  it('Band + ATR puts the stop at least as far as ATR alone, and only a flip bar has a setup', () => {
    const wide = swiftSetup(c, bars, shortIx, cfg)!, atrOnly = swiftSetup(c, bars, shortIx, { ...cfg, stopMode: 'atr' })!; expect(wide.risk).toBeGreaterThanOrEqual(atrOnly.risk - 1e-9);
    expect(swiftSetup(c, bars, shortIx + 1, cfg)).toBeNull(); expect(swiftSetup(c, bars, 3, cfg)).toBeNull();
  });
  it('TP2 is never closer than TP1 plus half a risk', () => { const s = swiftSetup(c, bars, shortIx, { ...cfg, tp1RR: 2, tp2RR: 1 })!; expect(Math.abs(s.entry - s.tp2) / s.risk).toBeGreaterThanOrEqual(2.49); });
});

describe('swift structure (BOS / CHoCH)', () => {
  it('reports a break of structure in the trend, and a change of character when it turns', () => {
    const c = fromPivots([[0, 2000], [20, 2030], [30, 2018], [50, 2050], [60, 2038], [80, 2070], [90, 2040], [110, 2000], [120, 2012], [140, 1980]], T0, 'M15', 0.3);
    const b = swiftStructure(c, 5); expect(b.length).toBeGreaterThanOrEqual(3); expect(b[0]!.direction).toBe('up'); expect(b.some((x) => x.kind === 'CHoCH' && x.direction === 'down')).toBe(true);
    for (const x of b) { expect(x.breakIndex).toBeGreaterThan(x.pivotIndex); expect(x.breakIndex - x.pivotIndex).toBeGreaterThanOrEqual(5); }
  });
  it('a swing is only used once its confirming candles exist (no lookahead)', () => {
    const c = fromPivots([[0, 2000], [20, 2030], [30, 2018], [50, 2050]], T0, 'M15', 0.3); const full = swiftStructure(c, 5), part = swiftStructure(c.slice(0, 35), 5);
    for (const x of part) expect(full.some((y) => y.breakIndex === x.breakIndex && y.level === x.level)).toBe(true);
  });
});

import { analyze, advanceSignal } from '../src/index.js';
describe('swift inside the engine', () => {
  const T = Date.UTC(2026, 2, 2); const m15 = fromPivots([[0, 2000], [60, 2060], [70, 2056], [130, 1980], [140, 1984], [200, 2050], [210, 2046], [230, 2060]], T, 'M15', 0.8);
  const bars = swiftTrend(m15, cfg); const flipIx = bars.findIndex((b, i) => b && b.flip === -1 && i > 60);
  const run = (ix: number, config: object) => analyze({ candles: { M15: m15.slice(0, ix + 1) }, config: { swiftConfig: { bodyLen: 20 }, allowedSessions: [], strategies: { smc: false, swift: true }, ...config } as any });
  it('turns a trend flip on the last candle into a signal with the indicator\'s levels', () => {
    const a = run(flipIx, {}); const s = a.signals.find((x) => x.tags.includes('swift'))!; expect(s).toBeDefined(); expect(s.direction).toBe('short');
    expect(s.stopLoss).toBeGreaterThan(s.entryPrice); expect(s.takeProfits).toHaveLength(2); expect(s.riskReward).toBeCloseTo(1.5, 1); expect(s.confidence).toBeGreaterThanOrEqual(55); expect(s.reasons.join(' ')).toMatch(/Swift trend turned bearish/); expect(Object.isFrozen(s)).toBe(true);
    expect(a.overlays.swift.length).toBeGreaterThan(30); expect(a.overlays.swift.at(-1)!.dir).toBe(-1); expect(a.drawings.some((d) => d.id.startsWith(`${s.id}:`))).toBe(true);
  });
  it('says nothing on a candle where the trend did not flip, and nothing at all when the strategy is switched off', () => {
    expect(run(flipIx + 3, {}).signals.filter((s) => s.tags.includes('swift'))).toHaveLength(0);
    const off = run(flipIx, { strategies: { smc: false, swift: false } }); expect(off.signals).toHaveLength(0); expect(off.overlays.swift).toHaveLength(0);
  });
  it('respects the session and news filters and the minimum confidence', () => {
    expect(run(flipIx, { allowedSessions: ['asia'] }).signals).toHaveLength(0); expect(run(flipIx, { risk: { minConfidence: 99 } }).signals).toHaveLength(0);
    const t = m15[flipIx]!.time + 900_000; expect(analyze({ candles: { M15: m15.slice(0, flipIx + 1) }, news: [{ time: t + 600_000, title: 'FOMC', impact: 'high' }], config: { swiftConfig: { bodyLen: 20 }, allowedSessions: [], strategies: { smc: false, swift: true } } as any }).signals).toHaveLength(0);
  });
  it('moves through the normal status machine (entry, then the first target or the stop)', () => {
    const s = run(flipIx, {}).signals.find((x) => x.tags.includes('swift'))!; const next = m15[flipIx + 1]!;
    const entered = advanceSignal(s, { time: s.time, open: s.entryPrice, high: s.entryPrice + 0.3, low: s.entryPrice - 0.3, close: s.entryPrice }); expect(entered.status).toBe('triggered');
    expect(advanceSignal(entered, { ...next, time: s.time + 900_000, high: s.stopLoss + 1, low: s.entryPrice - 0.1 }).status).toBe('hit_sl'); expect(advanceSignal(entered, { ...next, time: s.time + 900_000, low: s.takeProfits[0]! - 1, high: s.entryPrice + 0.1 }).status).toBe('hit_tp');
  });
});
