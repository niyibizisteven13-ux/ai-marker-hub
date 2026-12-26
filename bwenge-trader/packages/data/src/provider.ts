import type { Candle, Timeframe } from '@bwenge/engine';
import { isSymbolId, specOf } from './symbols.js';

export interface HistoryRequest { symbol: string; timeframe: Timeframe; /** Inclusive start, ms UTC. */ from?: number; /** Exclusive end, ms UTC. */ to?: number; limit?: number }
export type Unsubscribe = () => void;

/**
 * Where candles come from. Everything that needs prices talks to this interface, so a provider can be swapped without touching the
 * engine, backtester or apps. `history` returns CLOSED candles, oldest first. `stream` calls back once per candle close.
 */
export interface MarketDataProvider {
  readonly name: string;
  history(req: HistoryRequest): Promise<Candle[]>;
  stream?(symbol: string, timeframe: Timeframe, onCandle: (c: Candle) => void, onError?: (e: Error) => void): Unsubscribe;
}

/** Vendors the market list does not name. The app says "XAUUSD" everywhere and converts at the edge. */
export const SYMBOL_NAMES: Record<string, Record<string, string>> = {
  oanda: { XAUUSD: 'XAU_USD' }, yahoo: { XAUUSD: 'GC=F' }, mt5: { XAUUSD: 'XAUUSD' }, dukascopy: { XAUUSD: 'XAUUSD' }, polygon: { XAUUSD: 'C:XAUUSD' },
};
const ALIASES = new Set(['XAUUSD', 'XAU/USD', 'XAU_USD', 'XAU-USD', 'GOLD', 'GOLDUSD', 'XAUUSD.', 'XAUUSDM', 'XAUUSD.M', 'GOLD.', 'C:XAUUSD']);
/** True when a vendor symbol is spot gold in dollars (handles broker suffixes like XAUUSDm or XAUUSD.pro). */
export const isGoldSymbol = (s: string) => { const u = s.trim().toUpperCase().replace(/[.#_\-/]?(M|PRO|MICRO|ECN|RAW|I)$/, ''); return ALIASES.has(s.trim().toUpperCase()) || ALIASES.has(u) || /^XAU[/_-]?USD/.test(s.trim().toUpperCase()); };
export function vendorSymbol(vendor: string, symbol = 'XAUUSD'): string {
  const id = symbol.toUpperCase(), spec = isSymbolId(id) ? (specOf(id).vendor as Record<string, string | undefined>)[vendor.toLowerCase()] : undefined; const v = spec ?? SYMBOL_NAMES[vendor.toLowerCase()]?.[id]; if (!v) throw new Error(`No symbol mapping for ${symbol} at ${vendor}`); return v;
}
