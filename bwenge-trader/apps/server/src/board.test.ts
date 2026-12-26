import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { generateSyntheticGold, resample } from '@bwenge/data';
import { DEFAULT_SETTINGS } from '@bwenge/core';
import { TF_MS, type Candle } from '@bwenge/engine';
import { createBoard, dayChange, isThin } from './board.js';
import { btMarketOf } from './btHistory.js';
import { computeBacktest } from './backtester.js';
import { unverifiedPrices } from './ai.js';
import { createWire } from './wire.js';

const m15 = resample(generateSyntheticGold({ days: 60, seed: 5 }), 'M5', 'M15'), euro = m15.map((c) => ({ ...c, open: c.open / 2200, high: c.high / 2200, low: c.low / 2200, close: c.close / 2200 }));
const until = (c: Candle[], t: number) => c.filter((x) => x.time + TF_MS.M15 <= t);
const make = (clock: { t: number }, over: Partial<Parameters<typeof createBoard>[0]> = {}) => {
  const history = vi.fn(async (_tf: unknown, limit: number, id: string) => until(id === 'EURUSD' ? euro : m15, clock.t).slice(-limit));
  return { history, board: createBoard({ history, settings: DEFAULT_SETTINGS, symbols: ['EURUSD', 'ETHUSD'], now: () => clock.t, ...over }) };
};
describe('the market board', () => {
  it('finds the same signals whether it looks every candle or once in eight', async () => {
    const start = m15[3000]!.time + 20_000, run = async (stepBars: number) => {
      const clock = { t: start }, { board } = make(clock, { settings: { ...DEFAULT_SETTINGS, minConfidence: 0, sessions: { asia: true, london: true, newyork: true } } }); const seen = new Set<string>(); await board.refresh('ETHUSD'); await board.refresh('ETHUSD');
      for (let i = 0; i < 1200; i += stepBars) { clock.t += stepBars * TF_MS.M15; await board.refresh('ETHUSD'); for (const l of board.run('ETHUSD')!.log) if (l.source === 'live') seen.add(l.signal.id); } return [...seen].sort();
    };
    const each = await run(1), every8 = await run(8); expect(each.length).toBeGreaterThan(2); expect(every8).toEqual(each);
  }, 60_000);
  it('gives five-decimal levels for a currency pair and reports the row', async () => {
    const clock = { t: euro[euro.length - 1]!.time + TF_MS.M15 }, { board } = make(clock); await board.tick(); const row = board.rows()[0]!, log = board.run('EURUSD')!.log;
    expect(row.price).toBeCloseTo(euro[euro.length - 1]!.close); expect(row.spark.length).toBeGreaterThan(20); expect(log.length).toBeGreaterThan(0);
    for (const l of log) { expect(l.signal.digits).toBe(5); expect(l.signal.entryPrice).toBe(Number(l.signal.entryPrice.toFixed(5))); expect(Math.abs(l.signal.entryPrice - l.signal.stopLoss)).toBeGreaterThan(0.0001); }
    expect(board.text()).toMatch(/EUR\/USD|none right now/);
  });
  it('asks once per closed candle, a closed market not at all, and calls nothing on a market that hardly moves', async () => {
    const wed = Date.UTC(2026, 11, 16, 12, 1), clock = { t: wed }, c = m15.slice(-2000).map((x, i, a) => ({ ...x, time: Math.floor(wed / TF_MS.M15) * TF_MS.M15 - (a.length - i) * TF_MS.M15 }));
    const { board } = make(clock, { history: async () => c }); await board.refresh('EURUSD'); await board.refresh('EURUSD'); clock.t += 5 * 60_000; expect(board.due('EURUSD')).toBe(false); clock.t += 11 * 60_000; expect(board.due('EURUSD')).toBe(true);
    clock.t = Date.UTC(2026, 11, 19, 12); await board.refresh('EURUSD'); clock.t += 5 * 3_600_000; expect(board.due('EURUSD')).toBe(false);
    expect(isThin(m15)).toBe(false); expect(isThin(m15.map((x, i) => (i % 3 ? { ...x, high: x.close, low: x.close, open: x.close } : x)))).toBe(true);
  });
  it('gives every market a price first, then its history, and starts full after a restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bw-board-')), file = join(dir, 'board.json'), clock = { t: m15[m15.length - 1]!.time + TF_MS.M15 }, a = make(clock, { file }); await a.board.tick();
    expect(a.history.mock.calls.map((c) => [c[2], c[1]])).toEqual([['EURUSD', 100], ['ETHUSD', 100], ['EURUSD', 5000], ['ETHUSD', 5000]].sort((x, y) => Number(x[1]) - Number(y[1]) || a.history.mock.calls.findIndex((c) => c[2] === x[0]) - a.history.mock.calls.findIndex((c) => c[2] === y[0])));
    const b = make(clock, { file }); expect(b.board.rows().every((r) => r.price !== null && r.spark.length > 20)).toBe(true); expect(b.board.candles('ETHUSD').length).toBe(a.board.candles('ETHUSD').length); await b.board.tick(); expect(b.history).not.toHaveBeenCalled();
  });
  it('backs off after a failure and keeps the last row', async () => { const clock = { t: m15[3000]!.time }, { board, history } = make(clock); await board.refresh('ETHUSD'); history.mockRejectedValueOnce(new Error('down')); clock.t += TF_MS.H1; await board.refresh('ETHUSD'); expect(board.due('ETHUSD')).toBe(false); expect(board.rows()[1]!.price).not.toBeNull(); });
  it('measures change from the last trading day', () => { const d = 86_400_000, c = (time: number, close: number) => ({ time, open: close, high: close, low: close, close }); expect(dayChange([c(d - 1, 100), c(3 * d, 105), c(3 * d + 1, 110)], 110, false)).toBeCloseTo(10); expect(dayChange([], 1, true)).toBeNull(); });
  it('backtests a currency pair in its own prices', () => { const r = computeBacktest(euro, { days: 365, strategies: 'both', exit: 'managed' }, Date.now, btMarketOf('EURUSD', 1.1)); expect(r.metrics.trades).toBeGreaterThan(10); expect(Math.abs(r.metrics.avgR)).toBeLessThan(3); for (const t of r.trades) expect(Math.abs(t.r)).toBeLessThan(10); });
});
describe('made-up prices', () => {
  it('are caught on every kind of market', () => {
    expect(unverifiedPrices('Buy at 1.08421, stop 1.0790. That is 2.5R, or 1.25%.', new Set(['1.08421']))).toEqual(['1.0790']);
    expect(unverifiedPrices('Sell 341.20 with a stop at 350.55 in 2026', new Set(['341.20']))).toEqual(['350.55']);
    expect(unverifiedPrices('Buy 88,000.00 not 87,500.00', new Set(['88000.00']))).toEqual(['87,500.00']);
  });
});
describe('the news wire', () => {
  const rss = (t: string, link = 'https://x.test/a') => `<rss><item><title>${t}</title><link>${link}</link><pubDate>${new Date(1e12 - 60_000).toUTCString()}</pubDate></item></rss>`;
  it('merges feeds, drops repeats, tags markets and survives a dead feed', async () => {
    const fetcher = vi.fn(async (u: any) => (String(u).includes('dead') ? new Response('', { status: 500 }) : new Response(rss('Breaking: Bank of Japan surprises markets'), { status: 200 }))) as unknown as typeof fetch;
    const w = createWire({ fetcher, now: () => 1e12, feeds: [{ name: 'A', url: 'https://a.test/' }, { name: 'B', url: 'https://b.test/' }, { name: 'D', url: 'https://dead.test/' }] }); await w.refresh();
    expect(w.list()).toHaveLength(1); expect(w.list()[0]).toMatchObject({ source: 'A', tags: ['JPY'], level: 3, url: 'https://x.test/a' }); expect(w.status().feeds).toBe(2); await w.refresh(); expect(fetcher).toHaveBeenCalledTimes(5);
  });
  it('never passes on an unsafe link', async () => { const w = createWire({ now: () => 1e12, feeds: [{ name: 'A', url: 'https://a.test/' }], fetcher: (async () => new Response(rss('Gold price rises again today', 'javascript:alert(1)'))) as unknown as typeof fetch }); await w.refresh(); expect(w.list()[0]!.url).toBeNull(); });
});
