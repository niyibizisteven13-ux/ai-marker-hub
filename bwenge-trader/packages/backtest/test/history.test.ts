import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseCsv, type MarketDataProvider } from '@bwenge/data';
import type { Candle } from '@bwenge/engine';
import { downloadHistory, readDotEnv } from '../src/history.js';

const M5 = 300_000, T0 = Date.UTC(2024, 0, 1);
const candle = (t: number): Candle => ({ time: t, open: 100, high: 101, low: 99, close: 100.5 });
/** A fake vendor holding `n` candles from T0; answers like the real one: ascending from `from`, at most `limit`. */
const vendor = (n: number, fail: Array<'RATE_LIMIT' | 'AUTH'> = []) => { const calls: number[] = []; const p: MarketDataProvider = { name: 'fake', async history(r) { calls.push(r.from!); const f = fail.shift(); if (f) throw Object.assign(new Error(f), { code: f }); return Array.from({ length: n }, (_, i) => candle(T0 + i * M5)).filter((c) => c.time >= (r.from ?? 0)).slice(0, r.limit); } }; return { p, calls }; };
const run = (o: Partial<Parameters<typeof downloadHistory>[0]> & { provider: MarketDataProvider; out: string }) => downloadHistory({ days: 60, sleep: async () => {}, pauseMs: 0, now: () => T0 + 12_000 * M5, ...o });

describe('history download', () => {
  it('fetches in chunks until it reaches the present, and writes a CSV the backtester can read', async () => {
    const out = join(mkdtempSync(join(tmpdir(), 'bw-h-')), 'x.csv'); const { p, calls } = vendor(12_000);
    const r = await run({ provider: p, out, chunk: 5000 }); expect(r.requests).toBeGreaterThanOrEqual(3); expect(r.candles).toBeGreaterThan(11_000); expect(calls[1]).toBe(T0 + 5000 * M5);
    const back = parseCsv(readFileSync(out, 'utf8')); expect(back.candles).toHaveLength(r.candles); expect(back.report.timeframe).toBe('M5'); expect(back.candles.every((c, i, a) => !i || c.time > a[i - 1]!.time)).toBe(true);
  });
  it('continues after the last candle already in the file instead of starting again', async () => {
    const out = join(mkdtempSync(join(tmpdir(), 'bw-h-')), 'x.csv'); const first = vendor(4000); await run({ provider: first.p, out, chunk: 5000, now: () => T0 + 4000 * M5 + 10 * M5 });
    const second = vendor(8000); const r = await run({ provider: second.p, out, chunk: 5000, now: () => T0 + 8000 * M5 + 10 * M5 }); expect(second.calls[0]).toBe(T0 + 4000 * M5); expect(r.added).toBeGreaterThan(3500); expect(parseCsv(readFileSync(out, 'utf8')).candles).toHaveLength(r.candles);
  });
  it('waits a minute and retries when the vendor rate-limits, and stops with a clear message if it keeps refusing', async () => {
    const out = join(mkdtempSync(join(tmpdir(), 'bw-h-')), 'x.csv'); const waits: number[] = []; const v = vendor(3000, ['RATE_LIMIT', 'RATE_LIMIT']);
    const r = await run({ provider: v.p, out, sleep: async (ms) => { waits.push(ms); } }); expect(waits.filter((w) => w === 65_000)).toHaveLength(2); expect(r.candles).toBeGreaterThan(2000);
    const stuck = vendor(3000, ['RATE_LIMIT', 'RATE_LIMIT', 'RATE_LIMIT', 'RATE_LIMIT', 'RATE_LIMIT']); await expect(run({ provider: stuck.p, out: join(mkdtempSync(join(tmpdir(), 'bw-h-')), 'y.csv') })).rejects.toThrow(/Run the command again/);
  });
  it('other errors (like a bad key) are not hidden', async () => { await expect(run({ provider: vendor(10, ['AUTH']).p, out: join(mkdtempSync(join(tmpdir(), 'bw-h-')), 'z.csv') })).rejects.toThrow('AUTH'); });
});
describe('readDotEnv', () => {
  it('reads keys, ignores comments and strips quotes', () => { const f = join(mkdtempSync(join(tmpdir(), 'bw-e-')), '.env'); writeFileSync(f, '# note\nTWELVEDATA_API_KEY="abc123"\nPORT=5180\n  BAD LINE\n'); expect(readDotEnv(f)).toEqual({ TWELVEDATA_API_KEY: 'abc123', PORT: '5180' }); expect(readDotEnv('/nonexistent/.env')).toEqual({}); });
});
