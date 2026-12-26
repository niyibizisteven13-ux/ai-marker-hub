import { DataProviderError, HyperliquidProvider, KrakenProvider, sourceOf, SYMBOL_IDS, type HistoryRequest, type MarketDataProvider, type SymbolId } from '@bwenge/data';
import type { Candle } from '@bwenge/engine';

/** Every market's candles, from public feeds that need no account and no key. `now` is for a person waiting, `later` for background work. */
export function createMarketData(o: { kraken?: boolean; hyperliquid?: HyperliquidProvider; krakenProvider?: KrakenProvider } = {}) {
  const hl = o.hyperliquid ?? new HyperliquidProvider(), kr = o.kraken ? o.krakenProvider ?? new KrakenProvider() : undefined, from = (id: SymbolId) => sourceOf(id, !!kr);
  const get = (q: HistoryRequest, p: 'now' | 'later'): Promise<Candle[]> => { const s = from(q.symbol); return s === 'kraken' ? kr!.history(q, p) : s === 'hyperliquid' ? hl.history(q, p) : Promise.reject(new DataProviderError('BAD_RESPONSE', `${q.symbol} has no public feed on this server.`)); };
  const lane = (p: 'now' | 'later'): MarketDataProvider => ({ name: 'public feeds', history: (q) => get(q, p) });
  return { now: lane('now'), later: lane('later'), sourceOf: from, ids: SYMBOL_IDS.filter((id) => from(id)), waiting: () => hl.budget.waiting() + (kr?.budget.waiting() ?? 0) };
}
