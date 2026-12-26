import { describe, expect, it } from 'vitest';
import type { Candle } from '@bwenge/engine';
import { LiveFeed } from './feed.js';
import { isSaved, recall, recallNow, remember } from './device.js';

const bars = (n: number, from: number, step: number, p = 100): Candle[] => Array.from({ length: n }, (_, i) => ({ time: from + i * step, open: p, high: p + 1, low: p - 1, close: p }));
const T = Date.UTC(2026, 2, 11, 10, 0), M5 = 300_000, H1 = 3_600_000, wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('what the device keeps', () => {
  it('gives back the last 500 candles of a market, marked as saved, and drops what is a month old', async () => {
    const c = bars(700, T, M5); remember('BTCUSD', 'M5', c, T); const got = recallNow('BTCUSD', T + 1000).M5!; expect(got).toHaveLength(500); expect(got.at(-1)).toEqual(c.at(-1)); expect(isSaved(got)).toBe(true); expect(isSaved(c)).toBe(false);
    expect((await recall('BTCUSD', T + 1000)).M5).toHaveLength(500); expect(recallNow('BTCUSD', T + 31 * 86_400_000)).toEqual({}); expect(recallNow('XAUUSD', T)).toEqual({});
  });
});
describe('a live feed that starts from saved candles', () => {
  it('shows them at once, keeps them out of the signals, puts no live tick on them and replaces each when its answer comes', async () => {
    const ok: Record<string, (c: Candle[]) => void> = {}; let push: (c: Candle) => void = () => {}; const raw: Candle[] = [];
    const f = new LiveFeed((tf) => new Promise((r) => { ok[tf] = r; }), ['M5', 'H1'], 500, () => T, 'XAUUSD', undefined, 5000, (on) => { push = on; return () => {}; }); f.onTick((c) => raw.push(c));
    const old5 = bars(10, T - 90 * M5, M5, 90), old1 = bars(10, T - 40 * H1, H1, 90); f.seed({ M5: old5, H1: old1 }); expect(f.snapshot().sets).toEqual({ M5: old5, H1: old1 }); expect(f.snapshot().fresh).toEqual({});
    f.start(); push({ time: T, open: 100, high: 105, low: 100, close: 104 }); expect(f.snapshot().sets.M5).toEqual(old5); expect(raw).toHaveLength(0);
    ok.M5!(bars(10, T - 9 * M5, M5)); await wait(5); const s = f.snapshot(); expect(s.fresh!.M5!.at(-1)!.close).toBe(104); expect(s.sets.M5).toBe(s.fresh!.M5); expect(s.sets.H1).toEqual(old1); expect(s.fresh!.H1).toBeUndefined();
    f.seed({ M5: old5 }); expect(f.snapshot().sets.M5!.at(-1)!.close).toBe(104); // saved candles never replace real ones
    ok.H1!(bars(5, T - 4 * H1, H1)); await wait(5); expect(f.snapshot().sets).toBe(f.snapshot().fresh); f.stop();
  });
  it('keeps them when there is no connection, and asks again when it is back', async () => {
    let down = true; const f = new LiveFeed(async () => { if (down) throw new Error('No connection.'); return bars(5, T, M5); }, ['M5'], 500, () => T, 'XAUUSD'); f.seed({ M5: bars(3, T - 9 * M5, M5, 90), M1: bars(9, T, 60_000) }); f.want('M3'); f.start(); await wait(5);
    expect(f.snapshot().error).toBe('No connection.'); expect(f.snapshot().sets.M5).toHaveLength(3); expect(f.snapshot().sets.M3).toHaveLength(3); expect(f.snapshot().fresh!.M3).toBeUndefined();
    down = false; f.wake(); await wait(5); expect(f.snapshot().fresh!.M5).toHaveLength(5); expect(f.snapshot().error).toBeNull(); f.stop();
  });
});
