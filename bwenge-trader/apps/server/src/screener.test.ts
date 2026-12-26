import { describe, expect, it } from 'vitest';
import type { Candle } from '@bwenge/engine';
import { screen } from './screener.js';

const H = 3_600_000, D = 86_400_000, NOW = 1_800_000_000_000 - (1_800_000_000_000 % D);
const run = (n: number, ms: number, f: (i: number) => number): Candle[] => Array.from({ length: n }, (_, i) => { const p = f(i); return { time: NOW - (n - i) * ms, open: p, high: p + 1, low: p - 1, close: p, volume: 10 }; });
const row = (id: string, price: number) => ({ id, price, change: 1, open: true }) as never;
describe('screener', () => {
  it('rates a rising market up and a falling one down, and measures week, month and year from daily candles', () => {
    const wave = (i: number) => Math.sin(i / 4) * 0.4, held = (id: string, tf: string) => (id === 'EURUSD' ? null : run(tf === 'D1' ? 400 : 300, tf === 'D1' ? D : H, (i) => (id === 'BTCUSD' ? 100 + i * 0.5 + wave(i) : 400 - i * 0.5 + wave(i))));
    const r = screen('H1', [row('BTCUSD', 300), row('XAUUSD', 200), row('EURUSD', 1)], held as never, NOW).rows;
    expect(r[0]!.tech!.all).toBeGreaterThan(0.1); expect(r[1]!.tech!.all).toBeLessThan(-0.1); expect(r[2]).toMatchObject({ tech: null, week: null, yearPos: null });
    expect(r[0]!.yearPos).toBeGreaterThan(95); expect(r[1]!.yearPos).toBeLessThan(5); expect(r[0]!.week).toBeGreaterThan(0); expect(r[0]!.month!).toBeGreaterThan(r[0]!.week!);
  });
});
