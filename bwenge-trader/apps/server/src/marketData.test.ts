import { describe, expect, it } from 'vitest';
import { TF_MS, type Candle } from '@bwenge/engine';
import type { SymbolId } from '@bwenge/data';
import { createMarketData } from './marketData.js';

const NOW = Date.UTC(2026, 11, 26), H1 = TF_MS.H1, one = (time: number): Candle[] => [{ time, open: 1, high: 1, low: 1, close: 1 }];
function setup(o: { down?: boolean } = {}) {
  const asked: string[] = [];
  const hl = { history: async (q: { symbol: string }) => { asked.push(`live ${q.symbol}`); return one(1); }, budget: { waiting: () => 0 } } as never;
  const archive = { has: (s: string) => s === 'BTCUSD', history: async (q: { symbol: string; limit: number }) => { asked.push(`archive ${q.symbol} ${q.limit}`); if (o.down) throw new Error('down'); return [...one(1), ...one(2)]; } } as never;
  return { asked, m: createMarketData({ hyperliquid: hl, archive, clock: () => NOW }) };
}
describe('how far back candles go', () => {
  it('uses the live feed for the recent past and the archive for older crypto', async () => {
    const { asked, m } = setup(); await m.past('BTCUSD', 'H1', NOW - 10 * H1); await m.past('BTCUSD', 'H1', NOW - 9000 * H1); await m.past('XAUUSD' as SymbolId, 'H1', NOW - 10 * H1); expect(asked).toEqual(['live BTCUSD', 'archive BTCUSD 1000', 'live XAUUSD']);
  });
  it('does not ask the live feed for what it never keeps, and falls back to it when the archive is down', async () => {
    const { asked, m } = setup({ down: true }); expect(await m.past('XAUUSD', 'H1', NOW - 5000 * H1)).toEqual([]); expect(asked).toEqual([]); await m.past('BTCUSD', 'H1', NOW - 4500 * H1); expect(asked).toEqual(['archive BTCUSD 1000', 'live BTCUSD']);
  });
  it('gives a test years of crypto and whatever the feed has for the rest', async () => {
    const { asked, m } = setup(); expect(await m.deep('BTCUSD', 'H1')).toHaveLength(2); expect(asked).toContain(`archive BTCUSD ${1825 * 24}`); expect(await m.deep('XAUUSD', 'H4')).toHaveLength(1); expect(m.deepDays('BTCUSD', 'M15')).toBe(365); expect(m.deepDays('XAUUSD', 'M15')).toBe(0);
  });
});
