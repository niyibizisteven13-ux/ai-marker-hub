import { describe, expect, it } from 'vitest';
import type { Candle } from '@bwenge/engine';
import { DEFAULT_BREAKOUT as D, FAST, paced, applyVerdict, cleanBreakout, cleanVerdict, judge, plansFor, rangesOf, sessionKey, stale, type BreakView, type BreakoutPlan } from './breakout.js';

const M = 900_000, T0 = Date.UTC(2026, 11, 9, 0, 0);
/** 60 candles that move about 4 a bar, then `quiet` ones that stay inside 2400 to 2403. */
export const market = (quiet = 8, n = 60): Candle[] => Array.from({ length: n }, (_, i) => { const q = i >= n - quiet, up = i % 2 === 0; return q ? { time: T0 + i * M, open: up ? 2401 : 2402, high: 2403, low: 2400, close: up ? 2402 : 2401 } : { time: T0 + i * M, open: up ? 2398 : 2404, high: 2406, low: 2396, close: up ? 2404 : 2398 }; });
const view = (o: Partial<BreakView> = {}): BreakView => { const candles = o.candles ?? market(); return { symbol: 'XAUUSD', price: 2401.5, spread: 0.3, candles, now: candles.at(-1)!.time + M + 5_000, ...o }; };
const first = (v: BreakView, c = D): BreakoutPlan => { const p = plansFor(v, c); if ('skip' in p) throw new Error(p.skip); return p[0]!; }, skip = (v: BreakView, c = D) => { const p = plansFor(v, c); return 'skip' in p ? p.skip : 'placed'; };

describe('buy stop and sell stop', () => {
  it('waits above and below the quiet range, with the spread on the ask side, a stop on the other side and 2R to the target', () => {
    const p = first(view()), [b, s] = p.legs; expect(p.legs.map((l) => l.side)).toEqual(['buy', 'sell']); expect(p.ref).toMatchObject({ high: 2403, low: 2400 }); expect(p.oco).toBe(true);
    expect(b!.entry).toBeCloseTo(2403 + p.buffer + 0.3, 1); expect(s!.entry).toBeCloseTo(2400 - p.buffer, 1); expect(b!.stop).toBe(s!.entry); expect(s!.stop).toBe(b!.entry);
    expect(b!.target - b!.entry).toBeCloseTo((b!.entry - b!.stop) * 2, 1); expect(s!.entry - s!.target).toBeCloseTo((s!.stop - s!.entry) * 2, 1); expect(p.expires).toBe(view().now + 120 * 60_000);
  });
  it('does the side, the candle and the distances that were chosen', () => {
    expect(first(view(), { ...D, sides: 'buy' })).toMatchObject({ oco: false, legs: [{ side: 'buy' }] }); expect(first(view(), { ...D, sides: 'sell' }).legs).toHaveLength(1); expect(first(view(), { ...D, oco: false }).oco).toBe(false);
    expect(first(view(), { ...D, candle: 'last' }).ref).toMatchObject({ kind: 'last', bars: 1 }); expect(first(view(), { ...D, candle: 'range', bars: 5 }).ref.bars).toBe(5);
    const f = first(view(), { ...D, buffer: 'fixed', stop: 'fixed', target: 'fixed', fixed: { ...D.fixed, XAUUSD: { buffer: 2, stop: 5, target: 9 } } }).legs[0]!; expect(f).toEqual({ side: 'buy', entry: 2405.3, stop: 2400.3, target: 2414.3 });
    const a = first(view(), { ...D, stop: 'atr', stopAtr: 1, target: 'atr', targetAtr: 2 }); expect(a.legs[0]!.entry - a.legs[0]!.stop).toBeCloseTo(a.atr, 1);
  });
  it('says why it stays out: spread, session, wildness, a price that already left, and no quiet range', () => {
    expect(skip(view({ spread: 9 }))).toMatch(/The spread is/); const ses = sessionKey(view().now); expect(skip(view(), { ...D, sessions: { ...D.sessions, [ses]: false } })).toMatch(/session is off/);
    expect(skip(view({ price: 2410 }))).toMatch(/already left/); const trend = Array.from({ length: 60 }, (_, i) => ({ time: T0 + i * M, open: 2000 + i * 8, high: 2010 + i * 8, low: 1999 + i * 8, close: 2008 + i * 8 })); expect(skip(view({ candles: trend, price: 2478 }))).toMatch(/No quiet range/); expect(skip(view({ candles: market().slice(-20) }))).toMatch(/Not enough/); expect(skip(view({ now: view().now + 5 * M }))).toMatch(/is old/);
    const wild = market().map((c, i) => (i >= 50 && i < 59 ? { ...c, high: c.high + 40, low: c.low - 40 } : c)); expect(skip(view({ candles: wild }), { ...D, candle: 'last' })).toMatch(/Too volatile/);
    expect(skip(view({ caution: { level: 'severe', reasons: ['big news'], lean: null, sizeMult: 0 } as never }))).toMatch(/big news/);
  });
  it('fast: the smallest range that is still worth its cost, at a quarter of the risk, never one that is too small', () => {
    const f = paced({ ...D, pace: 'fast', sides: 'both' }); expect(f).toMatchObject({ tf: 'M1', targetR: 3, minutes: 10, size: 'risk' }); expect(paced(D)).toBe(D);
    const mins = (step: number) => market(12).map((c, i) => { const k = (n: number) => 2400 + (n - 2400) * step; return { time: T0 + i * 60_000, open: k(c.open), high: k(c.high), low: k(c.low), close: k(c.close) }; }), look = (candles: Candle[], spread = 0.3) => plansFor({ symbol: 'XAUUSD', price: 2400 + (candles.at(-1)!.high - 2400) / 2, spread, candles, now: candles.at(-1)!.time + 65_000 }, f);
    const big = look(mins(1)); if ('skip' in big) throw new Error(big.skip); expect(big[0]).toMatchObject({ part: FAST.part, mult: FAST.part, oco: true }); for (const l of big[0]!.legs) expect(Math.abs(l.entry - l.stop)).toBeGreaterThanOrEqual(FAST.cost * 0.5); expect(big[0]!.expires - big[0]!.legs.length * 0).toBeGreaterThan(0);
    const tiny = look(mins(0.1)); expect('skip' in tiny && tiny.skip).toMatch(/too close for the cost/);
  });
  it('listens to the model, the news and the trade memory for each side', () => {
    expect(first(view({ blocked: (x) => (x === 'buy' ? 'buys mostly lost here' : null) }))).toMatchObject({ oco: false, legs: [{ side: 'sell' }] }); expect(skip(view({ blocked: () => 'mostly lost' }))).toMatch(/mostly lost/);
  });
  it('ranges come only from closed candles, the quietest first', () => { const r = rangesOf(market(), 6, D); expect(r.length).toBeGreaterThan(1); expect([...r].sort((a, b) => a.quiet - b.quiet)).toEqual(r); });
  it('waiting orders are taken off before news and outside the chosen sessions', () => { const v = view(); expect(stale(v, D, null)).toBeNull(); expect(stale(v, D, 'US jobs report soon.')).toBe('US jobs report soon.'); expect(stale(v, { ...D, news: false }, 'x')).toBeNull(); expect(stale(v, { ...D, sessions: { asia: false, london: false, newyork: false } }, null)).toMatch(/off/); });
  it('settings that make no sense keep the old value or the nearest one allowed', () => {
    expect(cleanBreakout({ tf: 'M1', sides: 'up', bars: 999, minutes: -5, maxPending: '3', oco: 'no', bufferAtr: NaN, lots: { XAUUSD: 'x', BTCUSD: 0.2 } })).toMatchObject({ tf: 'M1', sides: 'both', bars: 50, minutes: 5, maxPending: 3, oco: true, bufferAtr: 0.15, lots: { XAUUSD: 0.01, BTCUSD: 0.2 } }); expect(cleanBreakout(null)).toEqual(D);
  });
  it('the AI can only narrow a plan: refuse it, drop a side, wait less, never change a price', async () => {
    const plans = plansFor(view(), D) as BreakoutPlan[], now = view().now, ask = (text: string) => judge({ ask: async () => ({ text }) } as never, plans, ['Session: London.'], 120);
    expect(applyVerdict(plans, await ask('{"go":false,"pick":1,"sides":"both","minutes":60,"why":"No trend."}'), now)).toEqual({ skip: 'The AI said no. No trend.' });
    const p = applyVerdict(plans, await ask('Here: {"go":true,"pick":1,"sides":"buy","minutes":30,"why":"Trend is up.","entry":1}'), now) as BreakoutPlan; expect(p.legs).toEqual([plans[0]!.legs[0]]); expect(p.expires).toBe(now + 30 * 60_000); expect(p.oco).toBe(false);
    expect((applyVerdict(plans, await ask('{"go":true,"pick":99,"sides":"both","minutes":9999,"why":""}'), now) as BreakoutPlan).expires).toBe(plans[0]!.expires); expect(applyVerdict(plans, await ask('hello'), now)).toBe(plans[0]); expect(cleanVerdict('{"go":true,"why":"see https://x.co"}', plans, 120)).toBeNull();
  });
});
