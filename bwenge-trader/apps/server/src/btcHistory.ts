import { existsSync, readFileSync } from 'node:fs';
import { parseCsv, type MarketDataProvider } from '@bwenge/data';
import { downloadHistory } from '@bwenge/backtest/src/history.js';
import type { Candle } from '@bwenge/engine';

/**
 * A year of Bitcoin M15 candles kept in a file on the server (from Coinbase's public data, about a hundred quick requests the first time, then a small top-up),
 * for the move book that the agent and the Outlook learn from. Loaded once, topped up at most once a day, never blocks the live chart.
 */
export function createBtcHistory(o: { provider: MarketDataProvider; file: string; days?: number; log?: (m: string) => void; now?: () => number; pauseMs?: number }) {
  const now = o.now ?? Date.now, log = o.log ?? (() => {}); let candles: Candle[] = [], loading: Promise<Candle[]> | null = null, last = 0;
  const load = () => { try { candles = existsSync(o.file) ? parseCsv(readFileSync(o.file, 'utf8')).candles : []; } catch { candles = []; } return candles; };
  load();
  return {
    /** The candles on disk right now (maybe none yet). */ candles: () => candles,
    /** Downloads what is missing (once a day at most) and returns all candles. Safe to call often. */
    ensure(): Promise<Candle[]> {
      if (loading) return loading; if (candles.length > 3000 && now() - last < 20 * 3_600_000) return Promise.resolve(candles);
      loading = downloadHistory({ provider: o.provider, symbol: 'BTCUSD', days: o.days ?? 365, out: o.file, timeframe: 'M15', chunk: 2500, pauseMs: o.pauseMs ?? 400, now, log })
        .then(() => { last = now(); return load(); }).catch((e) => { log(`bitcoin history failed: ${(e as Error).message}`); return candles; }).finally(() => { loading = null; });
      return loading;
    },
  };
}
