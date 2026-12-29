import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Candle, Entry } from '@bwenge/engine';
import { candlesOf, getHistory, play, readRows, sum } from './entryLab.js';

const Q = 900_000, bar = (k: number, open: number, high: number, low: number, close: number): Candle => ({ time: k * Q, open, high, low, close });
const long: Entry = { i: 0, time: 0, kind: 'pullback', side: 'long', how: 'now', price: 100, stop: 99, target: 102, atr: 1 }, wait: Entry = { ...long, how: 'stop', price: 101, stop: 100, target: 103, wait: 2, cancel: 98 };
describe('playing an entry', () => {
  it('starts on the next candle and takes the costs off', () => { const p = play([bar(0, 100, 105, 90, 100), bar(1, 100, 101, 99.5, 101), bar(2, 101, 102.5, 100.5, 102)], long, Q, 0.05)!; expect(p.end).toBe('target'); expect(p.raw).toBeCloseTo(2); expect(p.r).toBeCloseTo(1.9); });
  it('counts the stop when one candle holds both', () => { expect(play([bar(1, 100, 103, 98, 101)], long, Q, 0)).toMatchObject({ end: 'stop', r: -1 }); });
  it('loses more than planned when the price jumps over the stop', () => { expect(play([bar(1, 100, 100.5, 99.5, 100), bar(2, 97, 97, 96, 96)], long, Q, 0)!.r).toBeCloseTo(-3); });
  it('plays a sell the same way', () => { const short: Entry = { ...long, side: 'short', stop: 101, target: 98 }; expect(play([bar(1, 100, 100.5, 97.5, 98)], short, Q, 0)).toMatchObject({ end: 'target', r: 2 }); });
  it('fills a waiting order only when the price gets there in time', () => {
    expect(play([bar(1, 100, 100.5, 99.5, 100), bar(2, 100, 100.6, 99.5, 100), bar(3, 100, 104, 100, 104)], wait, Q, 0)).toBeNull();
    expect(play([bar(1, 100, 101.5, 100.2, 101.2), bar(2, 101, 103.2, 101, 103)], wait, Q, 0)).toMatchObject({ end: 'target', r: 2 });
    expect(play([bar(1, 100, 100.5, 97.9, 98), bar(2, 98, 104, 98, 104)], wait, Q, 0)).toBeNull();
  });
  it('closes at the market when the time is up, and says nothing when the prices end first', () => { const flat = Array.from({ length: 60 }, (_, k) => bar(k + 1, 100, 100.4, 99.6, 100.2)); expect(play(flat, long, Q, 0)).toMatchObject({ end: 'time' }); expect(play(flat.slice(0, 20), long, Q, 0)).toBeNull(); });
});
it('is less sure when all trades fall in one week', () => { const W = 7 * 86_400_000, x = [1, -1, 2, -1, 0.5, -1]; expect(sum(x.map((r) => ({ t: 0, r }))).error).toBe(Infinity); const s = sum(x.map((r, k) => ({ t: k * W, r }))); expect(s.mean).toBeCloseTo(0.0833, 3); expect(s.error).toBeLessThan(1); });

describe('the price history', () => {
  const FIRST = Date.UTC(2024, 0, 1), HOLE = [2300, 2400] as const, now = FIRST + 9000 * Q + 5; let asked = 0, busy = 1;
  const fetcher = (async (u: string) => { asked++; if (busy-- > 0) return { ok: false, status: 429 }; const q = new URL(u).searchParams, start = Math.max(FIRST, +q.get('startTime')!), rows: unknown[] = []; for (let k = Math.ceil((start - FIRST) / Q); k <= 9000 && rows.length < 1000; k++) if (k < HOLE[0] || k >= HOLE[1]) rows.push([FIRST + k * Q, '1', '2', '0.5', '1.5', '10', 0]); return { ok: true, json: async () => rows }; }) as unknown as typeof fetch;
  it('downloads everything once, in order, past a hole, without the candle still open, and later only what is new', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'h-')), 'x.json.gz'), waits: number[] = [], o = { fetcher, sleep: async (ms: number) => { waits.push(ms); } };
    expect(await getHistory('BTCUSD', file, { ...o, now: now - 3000 * Q })).toEqual({ rows: 5900, added: 5900 }); expect(waits).toEqual([65_000]); expect(await getHistory('BTCUSD', file, { ...o, now })).toEqual({ rows: 8900, added: 3000 });
    const t = readRows(file).map((x) => x[0]); expect(new Set(t).size).toBe(8900); expect(t.every((x, k) => !k || x > t[k - 1]!)).toBe(true); expect(t.at(-1)).toBe(FIRST + 8999 * Q); const was = asked; expect((await getHistory('BTCUSD', file, { ...o, now })).added).toBe(0); expect(asked).toBe(was);
  });
  it('leaves the weekend out of gold and keeps it in bitcoin', () => { const rows = Array.from({ length: 7 }, (_, k) => [FIRST + k * 86_400_000, 1, 2, 0.5, 1.5, 0] as [number, number, number, number, number, number]); expect(candlesOf('XAUUSD', rows)).toHaveLength(5); expect(candlesOf('BTCUSD', rows)).toHaveLength(7); });
});
