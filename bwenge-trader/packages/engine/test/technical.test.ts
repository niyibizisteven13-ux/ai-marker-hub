import { describe, expect, it } from 'vitest';
import { adx, macd, technicalRead, type Candle, type CandleSet, type Timeframe } from '../src/index.js';

const STEP_H: Record<string, number> = { M15: 0.25, H1: 1, H4: 4, D1: 24 };
const NOW = Date.UTC(2026, 11, 9, 10);
/**
 * A made-up market that is the SAME price path on every timeframe (all end at 2400 now): a drift per hour plus a wave of about ten candles per swing.
 * `choppy` replaces the wave with fast noise that has no real swings, like a market going nowhere.
 */
function candles(tf: string, n: number, driftPerHour: number, wave: number, choppy = false): Candle[] {
  const h = STEP_H[tf]!, out: Candle[] = []; let prev = 0, seed = 12345; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 * 2 - 1; };
  for (let i = 0; i < n; i++) {
    const back = n - 1 - i, close = 2400 - driftPerHour * h * back + (choppy ? wave * Math.sqrt(h) * rnd() : wave * Math.sqrt(h) * Math.sin((2 * Math.PI * i) / 10));
    const open = i === 0 ? close : prev; out.push({ time: NOW - back * h * 3_600_000, open, high: Math.max(open, close) + 0.5 * Math.sqrt(h), low: Math.min(open, close) - 0.5 * Math.sqrt(h), close }); prev = close;
  } return out;
}
const sets = (drift: number, wave: number, choppy = false): CandleSet => Object.fromEntries((['M15', 'H1', 'H4', 'D1'] as Timeframe[]).map((tf) => [tf, candles(tf, 320, drift, wave, choppy)])) as CandleSet;

describe('indicators added for the technical read', () => {
  it('MACD is positive in an uptrend and negative in a downtrend; ADX is high in a trend and low in a range', () => {
    const up = candles('H1', 300, 0.6, 2), down = candles('H1', 300, -0.6, 2), flat = candles('H1', 300, 0, 4, true);
    expect(macd(up.map((c) => c.close)).hist.filter((v) => !Number.isNaN(v)).at(-1)).toBeGreaterThan(-5); expect(macd(up.map((c) => c.close)).macd.at(-1)!).toBeGreaterThan(0); expect(macd(down.map((c) => c.close)).macd.at(-1)!).toBeLessThan(0);
    expect(adx(up).at(-1)!).toBeGreaterThan(25); expect(adx(flat).at(-1)!).toBeLessThan(22); expect(adx(up.slice(0, 10)).every(Number.isNaN)).toBe(true);
  });
});
describe('technical read', () => {
  it('reads an uptrend as bullish, with the reasons and the price that would prove it wrong below the market', () => {
    const r = technicalRead(sets(0.1, 3), NOW)!; expect(r.bias.label).toBe('bullish'); expect(r.bias.score).toBeGreaterThan(25); expect(r.tfs.find((t) => t.tf === 'H1')!.trend).toBe('up'); expect(r.tfs.find((t) => t.tf === 'H1')!.structure).toBe('HH-HL');
    expect(r.invalidation!).toBeLessThan(r.price); expect(r.bias.reasons.join(' ')).toMatch(/trend up/); expect(r.summary.at(-1)).toMatch(/Plan: bias is bullish/); expect(r.summary.at(-1)).toMatch(/fails below/); expect(r.text).toMatch(/^TECHNICAL READ/);
  });
  it('reads a downtrend as bearish, mirrored', () => {
    const r = technicalRead(sets(-0.1, 3), NOW)!; expect(r.bias.label).toBe('bearish'); expect(r.bias.score).toBeLessThan(-25); expect(r.invalidation!).toBeGreaterThan(r.price); expect(r.summary.at(-1)).toMatch(/fails above/); expect(r.tfs.find((t) => t.tf === 'H4')!.emaStack).toBe('bear');
  });
  it('never says an idea fails on the wrong side of the place it waits at', () => {
    let seen = 0; for (const drift of [0.1, 0.05, -0.05, -0.1]) for (const wave of [2, 3, 5, 8]) for (const cut of [0, 5, 9, 14, 20, 27]) { const s = sets(drift, wave), h1 = s.H1!.slice(0, s.H1!.length - cut), r = technicalRead({ ...s, H1: h1, M15: undefined }, NOW)!, m = /(?:zone \(([\d.]+)–([\d.]+)\)|toward ([\d.]+)); the idea fails (below|above) ([\d.]+)\./.exec(r.summary.at(-1)!); if (!m) continue; seen++; const at = [m[1], m[2], m[3]].filter(Boolean).map(Number), dead = Number(m[5]); if (m[4] === 'below') expect(dead).toBeLessThan(Math.min(...at)); else expect(dead).toBeGreaterThan(Math.max(...at)); }
    expect(seen).toBeGreaterThan(20);
  });
  it('calls a market whose timeframes disagree neutral and says to wait for a break', () => {
    const r = technicalRead({ D1: candles('D1', 320, 0.1, 3), H4: candles('H4', 320, -0.1, 3), H1: candles('H1', 320, 0.1, 3), M15: candles('M15', 320, -0.1, 3) }, NOW)!;
    expect(r.bias.label).toBe('neutral'); expect(Math.abs(r.bias.score)).toBeLessThan(25); expect(r.invalidation).toBeNull(); expect(r.summary.at(-1)).toMatch(/wait for a break/); expect(r.bias.confidence).toBeLessThan(70);
  });
  it('recognises a choppy market with no direction as ranging', () => { const r = technicalRead(sets(0, 5, true), NOW)!; expect(r.regime).not.toBe('trending'); expect(r.tfs.find((t) => t.tf === 'H1')!.adxState).not.toBe('trending'); });
  it('maps support and resistance around the price, the Fibonacci levels of the latest swing, and draws them with ta- ids', () => {
    const r = technicalRead(sets(0.05, 6), NOW)!; for (const l of r.levels) expect(l.kind === 'support' ? l.price < r.price : l.price > r.price).toBe(true); expect(r.levels.length).toBeLessThanOrEqual(6);
    expect(r.fib).not.toBeNull(); expect(r.fib!.levels.map((l) => l.ratio)).toEqual([0.382, 0.5, 0.618, 0.786]); const lo = Math.min(r.fib!.from, r.fib!.to), hi = Math.max(r.fib!.from, r.fib!.to); for (const l of r.fib!.levels) { expect(l.price).toBeGreaterThan(lo); expect(l.price).toBeLessThan(hi); }
    expect(r.drawings.length).toBeGreaterThan(4); expect(r.drawings.every((d) => d.id.startsWith('ta-'))).toBe(true);
  });
  it('is deterministic, and returns nothing when there is too little data', () => {
    const s = sets(0.1, 3); expect(technicalRead(s, NOW)).toEqual(technicalRead(s, NOW)); expect(technicalRead({ H1: candles('H1', 30, 0.5, 2) }, NOW)).toBeNull(); expect(technicalRead({}, NOW)).toBeNull();
  });
  it('confidence is higher when the timeframes agree than when they do not', () => {
    const agree = technicalRead(sets(0.1, 3), NOW)!; const mixed = technicalRead({ ...sets(0.1, 3), D1: candles('D1', 320, -0.1, 3), H4: candles('H4', 320, -0.1, 3) }, NOW)!;
    expect(agree.bias.confidence).toBeGreaterThan(mixed.bias.confidence);
  });
});
