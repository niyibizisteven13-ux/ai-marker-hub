import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MarketDataProvider } from '@bwenge/data';
import { createBtcHistory } from './btcHistory.js';

const M15 = 900_000, NOW = Date.UTC(2026, 11, 13, 10, 7);
/** A fake exchange: every M15 candle ever, served newest-first-limited like the real providers (the newest `limit` up to `to`). */
function fake() { const calls: Array<{ symbol: string; limit?: number; from?: number; to?: number }> = []; const p: MarketDataProvider = { name: 'fake', async history(r) { calls.push({ symbol: r.symbol, limit: r.limit, from: r.from, to: r.to }); const end = Math.min(r.to ?? NOW, NOW - M15), out = []; for (let t = Math.floor(end / M15) * M15; out.length < (r.limit ?? 500) && (r.from === undefined || t >= r.from); t -= M15) out.push({ time: t, open: 48000, high: 48100, low: 47900, close: 48050 }); return out.reverse(); } }; return { p, calls }; }
describe('bitcoin history file', () => {
  it('downloads a year of M15 for BTCUSD into the file, then serves it from memory (and tops up at most daily)', async () => {
    const d = mkdtempSync(join(tmpdir(), 'btc-')), file = join(d, 'btc.csv'), { p, calls } = fake(); let t = NOW; const h = createBtcHistory({ provider: p, file, days: 40, now: () => t, pauseMs: 0 });
    expect(h.candles()).toEqual([]); const c = await h.ensure(); expect(existsSync(file)).toBe(true); expect(c.length).toBeGreaterThan(3500); expect(calls.every((x) => x.symbol === 'BTCUSD')).toBe(true); expect(c[0]!.time).toBeLessThanOrEqual(NOW - 40 * 86_400_000 + M15);
    const n = calls.length; await h.ensure(); expect(calls.length).toBe(n); t += 21 * 3_600_000; await h.ensure(); expect(calls.length).toBeGreaterThan(n);
    const again = createBtcHistory({ provider: p, file, now: () => t, pauseMs: 0 }); expect(again.candles().length).toBeGreaterThan(3500); rmSync(d, { recursive: true, force: true });
  });
  it('shares one download between callers, and returns what it has if the exchange fails', async () => {
    const d = mkdtempSync(join(tmpdir(), 'btc-')); let n = 0; const p: MarketDataProvider = { name: 'x', async history() { n++; await new Promise((r) => setTimeout(r, 20)); throw new Error('offline'); } }; const logs: string[] = []; const h = createBtcHistory({ provider: p, file: join(d, 'b.csv'), now: () => NOW, pauseMs: 0, log: (m) => logs.push(m) });
    const [a, b] = await Promise.all([h.ensure(), h.ensure()]); expect(a).toEqual([]); expect(b).toBe(a); expect(n).toBe(1); expect(logs.join()).toContain('bitcoin history failed'); rmSync(d, { recursive: true, force: true });
  });
});
