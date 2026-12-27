import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TF_MS, type Candle, type Timeframe } from '@bwenge/engine';
import { openCandles } from '@bwenge/data';
import { createCandleStore } from './candleStore.js';

const START = Date.UTC(2026, 11, 23, 12, 0); // a Wednesday
const price = (t: number) => 100 + Math.sin(t / 3_600_000) * 5;
const make = (tf: Timeframe, limit: number, now: number): Candle[] => { const ms = TF_MS[tf], end = Math.floor(now / ms) * ms; return Array.from({ length: limit }, (_, i) => { const time = end - (limit - i) * ms, open = price(time), close = price(time + ms); return { time, open, high: Math.max(open, close), low: Math.min(open, close), close, volume: 1 }; }); };
const setup = () => { let t = START; const asked: string[] = []; const store = createCandleStore({ ids: ['BTCUSD'], now: () => t, history: async (tf, limit) => { asked.push(tf); return make(tf, limit, t); }, deep15: () => make('M15', 2000, t) }); return { store, asked, at: (x: number) => { t = x; } }; };

describe('candle store', () => {
  it('answers every timeframe from memory once loaded, and nothing before', async () => {
    const { store, asked } = setup(); expect(store.get('BTCUSD', 'H1', 100)).toBeNull(); store.onLine(true); await store.tick(); const n = asked.length;
    for (const tf of Object.keys(TF_MS) as Timeframe[]) { const c = store.get('BTCUSD', tf, 500); expect(c?.length, tf).toBeGreaterThan(10); expect(c!.every((x, i) => i === 0 || x.time > c![i - 1]!.time), tf).toBe(true); expect(c!.at(-1)!.time + TF_MS[tf], tf).toBeLessThanOrEqual(START); }
    expect(asked.length).toBe(n);
  });
  it('grows from the minute stream without asking the feed again, and fills quiet minutes flat', async () => {
    const { store, asked, at } = setup(); store.onLine(true); await store.tick(); const n = asked.length;
    store.onMinute('BTCUSD', { time: START, open: 100, high: 110, low: 99, close: 105, volume: 3 }); store.onMinute('BTCUSD', { time: START + 2 * TF_MS.M1, open: 105, high: 106, low: 90, close: 95, volume: 2 }); at(START + TF_MS.M5);
    expect(store.get('BTCUSD', 'M1', 5)!.map((c) => c.close)).toEqual([105, 105, 95, 95, 95]);
    expect(store.get('BTCUSD', 'M5', 1)![0]).toMatchObject({ time: START, high: 110, low: 90, close: 95 }); expect(asked.length).toBe(n);
  });
  it('does not serve candles with a hole after the line dropped, then asks only for what is missing', async () => {
    const { store, at } = setup(); store.onLine(true); await store.tick(); store.onLine(false); expect(store.get('BTCUSD', 'M5', 10)).toBeNull();
    at(START + 30 * TF_MS.M1); store.onLine(true); expect(store.get('BTCUSD', 'M5', 10)).toBeNull(); await store.tick();
    const c = store.get('BTCUSD', 'M1', 200)!; expect(c.at(-1)!.time).toBe(START + 29 * TF_MS.M1); expect(c.every((x, i) => i === 0 || x.time - c[i - 1]!.time === TF_MS.M1)).toBe(true);
  });
  it('never invents candles for the time it was off, even when live minutes arrive before the missing ones', async () => {
    const { store, at } = setup(); store.onLine(true); await store.tick(); store.onLine(false); const back = START + 6 * TF_MS.H1; at(back); store.onLine(true);
    for (let i = 0; i < 3; i++) { at(back + i * TF_MS.M1); store.onMinute('BTCUSD', make('M1', 1, back + (i + 1) * TF_MS.M1)[0]!); } await store.tick();
    for (const tf of ['M1', 'M5', 'M15', 'H1'] as const) { const c = store.get('BTCUSD', tf, 300)!; expect(c.filter((x) => x.high === x.low), tf).toEqual([]); expect(c.every((x, i) => i === 0 || x.time - c[i - 1]!.time === TF_MS[tf]), tf).toBe(true); expect(c.at(-1)!.time + 2 * TF_MS[tf], tf).toBeGreaterThan(back); }
  });
  it('loads again what an older file may have invented, and trusts its own', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'cs-')), 'c.json'), rows = (tf: Timeframe) => make(tf, 400, START).map((c) => [c.time, c.open, c.open, c.open, c.open, 0]);
    const open = async (v?: number) => { writeFileSync(file, JSON.stringify({ ...(v ? { v } : {}), BTCUSD: { M1: rows('M1'), M5: rows('M5'), M15: rows('M15'), H4: rows('H4'), D1: rows('D1') } })); const asked: string[] = [], s = createCandleStore({ ids: ['BTCUSD'], file, now: () => START, history: async (tf, limit) => { asked.push(tf); return make(tf, limit, START); } }); s.onLine(true); await s.tick(); return asked; };
    expect(await open()).toEqual(['M1', 'M5', 'M15', 'H4']); expect(await open(2)).toEqual([]);
  });
  it('ends gold on the same price on every timeframe when its market is shut, though the exchange trades on', async () => {
    const SAT = Date.parse('2026-12-12T12:00:00Z'), shut = Date.parse('2026-12-11T22:00:00Z'); const raw = (tf: Timeframe, limit: number): Candle[] => { const ms = TF_MS[tf], end = Math.floor(SAT / ms) * ms; return Array.from({ length: limit }, (_, i) => { const t = end - (limit - i) * ms, p = 4000 + (t + ms - shut) / TF_MS.H1; return { time: t, open: p, high: p + 1, low: p - 1, close: p, volume: 1 }; }); };
    const store = createCandleStore({ ids: ['XAUUSD'], now: () => SAT, history: async (tf, limit) => openCandles('XAUUSD', tf, raw(tf, limit + 1500)).slice(-limit) }); store.onLine(true); await store.tick();
    const last = (tf: Timeframe) => store.get('XAUUSD', tf, 5)!.at(-1)!.close; expect(last('M15')).toBe(4000); for (const tf of ['H1', 'H4', 'H12', 'D1'] as const) expect(last(tf), tf).toBe(4000);
  });
});
