import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Signal } from '@bwenge/engine';
import { PaperBook } from './paper.js';

const M = 900_000, T0 = Date.UTC(2026, 11, 9, 10, 0);
const sig = (o: Partial<Signal> = {}): Signal => ({ id: 's1', symbol: 'XAUUSD', timeframe: 'M15', time: T0, direction: 'long', entryPrice: 2400, stopLoss: 2395, takeProfits: [2410], riskReward: 2, confidence: 70, reasons: [], tags: [], invalidationLevel: 2394, expiresAt: T0 + 24 * M, status: 'pending', ...o });
const boot = () => { const c = { t: T0 + 5000 }, closed: string[] = [], b = new PaperBook(join(mkdtempSync(join(tmpdir(), 'touch-')), 'p.json'), { now: () => c.t, onClose: (_u, o) => { closed.push(o.outcome!); } }), go = (...p: number[]) => { for (const x of p) { c.t += 1000; b.live('XAUUSD', x, M); } }; return { b, c, go, closed, first: () => b.account('u').orders[0]! }; };

describe('orders that follow the live price', () => {
  it('a waiting order opens the moment the price reaches it, also when the price jumps over it', () => { const { b, go, first } = boot(); b.follow('u', 'engine', sig(), T0); go(2404, 2401); expect(first().status).toBe('pending'); go(2399.2); expect(first()).toMatchObject({ status: 'open', signal: { entryPrice: 2400, status: 'triggered' } }); });
  it('ends at once at the target or the stop, with the same money as the candles give', () => {
    for (const [end, outcome, pnl] of [[2410.4, 'tp', 192], [2394.8, 'sl', -108]] as const) {
      const { b, go, first, closed } = boot(); b.follow('u', 'engine', sig(), T0); go(2403, 2399.5, 2402, end); expect(first()).toMatchObject({ status: 'closed', outcome }); expect(first().pnl).toBeCloseTo(pnl, 0); expect(closed).toEqual([outcome]);
      const money = b.snapshot('u', end).balance; b.advance([{ time: T0 + M, open: 2400, high: 2420, low: 2380, close: 2400 }]); go(2380, 2420); expect(b.snapshot('u', end).balance).toBe(money); expect(closed).toHaveLength(1);
    }
  });
  it('candles from before it opened never end it', () => { const { b, c, go, first } = boot(); b.follow('u', 'engine', sig({ time: T0 - 4 * M }), T0 - 4 * M); go(2403, 2399.9); b.advance([-3, -2, -1].map((i) => ({ time: T0 + i * M, open: 2400, high: 2411, low: 2390, close: 2400 }))); expect(first().status).toBe('open'); c.t = T0 + M; b.advance([{ time: T0, open: 2405, high: 2412, low: 2390, close: 2401 }]); expect(first().status).toBe('open'); });
  it('after a hole in the prices the candles decide first', () => { const { b, c, go, first } = boot(); b.follow('u', 'engine', sig(), T0); go(2403, 2399.9, 2402); c.t += 10 * 60_000; go(2411); expect(first().status).toBe('open'); b.advance([{ time: T0, open: 2403, high: 2411, low: 2394, close: 2411 }, { time: T0 + M, open: 2411, high: 2412, low: 2394, close: 2411 }]); expect(first().outcome).toBe('sl'); });
  it('leaves the bot and other markets alone', () => { const { b, go, first } = boot(); b.openMarket('u', { source: 'bot', direction: 'long', entry: 2400, stop: 2395, target: 2410, rr: 2 }, T0); go(2401, 2411); expect(first().status).toBe('open'); expect(b.live('BTCUSD', 2411)).toEqual([]); });
});
describe('every trade counts', () => {
  const ord = { source: 'manual' as const, direction: 'long' as const, entry: 2400, stop: 2395, target: 2410, rr: 2 };
  it('an open trade without a price stays open; it is never booked as zero', () => { const { b, first } = boot(); const o = b.openMarket('u', ord, T0); if (typeof o === 'string') throw new Error(o); for (const p of [undefined, null, () => null]) expect(b.cancel('u', o.id, p as never)).toBe(false); expect(first().status).toBe('open'); expect(b.cancel('u', o.id, 2404)).toBe(true); expect(first()).toMatchObject({ outcome: 'manual', exit: 2404 }); expect(first().pnl).toBeCloseTo(72, 0); });
  it('old trades leave the list and their money stays', () => {
    const { b, c } = boot(); let sum = 10_000; for (let i = 0; i < 2100; i++) { c.t += 1000; const o = b.openMarket('u', { ...ord, lots: 0.01 }, T0); if (typeof o === 'string') throw new Error(o); b.cancel('u', o.id, 2402); sum += o.pnl!; }
    c.t += 3 * 86_400_000; b.follow('u', 'engine', sig(), T0); const s = b.snapshot('u', 2400); expect(b.account('u').orders.length).toBeLessThanOrEqual(2001); expect(s.balance).toBeCloseTo(sum, 2); expect(s.closed).toHaveLength(100);
  }, 30_000);
  it('people have no limit of six; the bot keeps its own', () => { const { b } = boot(); for (let i = 0; i < 30; i++) expect(typeof b.openMarket('u', { ...ord, entry: 2400 + i * 0.01 }, T0)).toBe('object'); for (let i = 0; i < 6; i++) b.openMarket('bot', { ...ord, source: 'bot', entry: 2400 + i * 0.01 }, T0); expect(b.openMarket('bot', { ...ord, source: 'bot' }, T0)).toBe('full'); expect(b.standing('u').full).toBe(false); });
  it('the latest ending comes first', () => { const { b, c } = boot(); const a = b.openMarket('u', ord, T0), d = b.openMarket('u', { ...ord, entry: 2401 }, T0); if (typeof a === 'string' || typeof d === 'string') throw new Error('x'); c.t += 1000; b.cancel('u', d.id, 2402); c.t += 1000; b.cancel('u', a.id, 2402); expect(b.snapshot('u', 2402).closed.map((o) => o.id)).toEqual([a.id, d.id]); });
  it('another AI idea on the same market is welcome, the very same one is not', () => { const { b } = boot(); b.openMarket('u', { ...ord, source: 'ai' }, T0); expect(b.twice('u', 'XAUUSD', { direction: 'long', entry: 2401, stop: 2395 })).toMatch(/same stop/); expect(b.twice('u', 'XAUUSD', { direction: 'long', entry: 2398, stop: 2390 })).toBeNull(); });
});
