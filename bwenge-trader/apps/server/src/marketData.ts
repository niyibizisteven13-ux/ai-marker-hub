import { BinanceArchive, DataProviderError, HyperliquidProvider, KrakenProvider, sourceOf, SYMBOL_IDS, type HistoryRequest, type MarketDataProvider, type SymbolId } from '@bwenge/data';
import { TF_MS, type Candle, type Timeframe } from '@bwenge/engine';

const OWN: Timeframe[] = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1'];
/** Every market's candles, from public feeds that need no account and no key. `now` is for a person waiting, `later` for background work. */
export function createMarketData(o: { kraken?: boolean; hyperliquid?: HyperliquidProvider; krakenProvider?: KrakenProvider; archive?: BinanceArchive; clock?: () => number } = {}) {
  const hl = o.hyperliquid ?? new HyperliquidProvider(), kr = o.kraken ? o.krakenProvider ?? new KrakenProvider() : undefined, from = (id: SymbolId) => sourceOf(id, !!kr);
  const get = (q: HistoryRequest, p: 'now' | 'later'): Promise<Candle[]> => { const s = from(q.symbol); return s === 'kraken' ? kr!.history(q, p) : s === 'hyperliquid' ? hl.history(q, p) : Promise.reject(new DataProviderError('BAD_RESPONSE', `${q.symbol} has no public feed on this server.`)); };
  const lane = (p: 'now' | 'later'): MarketDataProvider => ({ name: 'public feeds', history: (q) => get(q, p) });
  const archive = o.archive ?? new BinanceArchive(), clock = o.clock ?? Date.now;
  /** Candles before a moment, for scrolling back and for replay. Crypto older than the live feed's own 5,000 candles comes from the archive. */
  const past = async (symbol: SymbolId, tf: Timeframe, before: number, limit = 1000): Promise<Candle[]> => {
    if (archive.has(symbol) && before - limit * TF_MS[tf] < clock() - 4900 * TF_MS[tf]) { const c = await archive.history({ symbol, timeframe: tf, to: before, limit }).catch(() => []); if (c.length) return c; }
    if (from(symbol) === 'hyperliquid' && OWN.includes(tf) && before <= clock() - 5000 * TF_MS[tf]) return []; // it only ever gives its newest 5,000: no need to ask
    return get({ symbol, timeframe: tf, limit, to: before }, 'now');
  };
  /** The longest history a test can use: years of crypto, or everything the live feed still gives. */
  const DEEP: Partial<Record<Timeframe, number>> = { M5: 90, M15: 365, H1: 1825, H4: 1825 }, deepDays = (symbol: SymbolId, tf: Timeframe) => (archive.has(symbol) ? DEEP[tf] ?? 0 : 0);
  const deep = async (symbol: SymbolId, tf: Timeframe): Promise<Candle[]> => {
    const own = get({ symbol, timeframe: tf, limit: 5000 }, 'now'), d = deepDays(symbol, tf); if (!d) return own;
    const old = await archive.history({ symbol, timeframe: tf, to: clock(), limit: Math.ceil((d * 86_400_000) / TF_MS[tf]) }).catch(() => []), mine = await own.catch(() => []); if (!old.length && !mine.length) throw new DataProviderError('NETWORK', 'No history right now.'); return old.length > mine.length ? old : mine;
  };
  return { archive, past, deep, deepDays, now: lane('now'), later: lane('later'), sourceOf: from, ids: SYMBOL_IDS.filter((id) => from(id)), waiting: () => hl.budget.waiting() + (kr?.budget.waiting() ?? 0) };
}
