import { isGoldOpen, marketStatus, type MarketStatus } from './market.js';

export type SymbolId = 'XAUUSD' | 'BTCUSD';
/** Everything that differs between the markets Bwenge shows. */
export interface SymbolSpec {
  id: SymbolId; /** Short name for buttons. */ short: string; /** Plain name. */ name: string; /** Name in the AI's and the screen's text. */ label: string; tv: string;
  decimals: number; /** Units of the asset in one lot (ounces of gold, coins of bitcoin). */ contract: number; /** Typical spread and slippage, in dollars, for costs and paper trading. */ spread: number; slippage: number; /** The widest spread, in dollars, at which the engine still takes a signal (gold's 0.6 would block every bitcoin signal). */ maxSpread: number;
  /** 'weekdays': closed from Friday 22:00 to Sunday 23:00 UTC. 'always': trades all day, every day. */ hours: 'weekdays' | 'always'; /** Every feature (weekly brief, news, edge table, memory, backtests, paper trading, alerts, the agent's full toolset). Both markets have it now. */ full: boolean;
  /** Price of the synthetic demo series, so the demo looks like this market. */ demoScale: number;
}
export const SYMBOLS: Record<SymbolId, SymbolSpec> = {
  XAUUSD: { id: 'XAUUSD', short: 'XAU', name: 'Gold', label: 'gold (XAUUSD)', tv: 'OANDA:XAUUSD', decimals: 2, contract: 100, spread: 0.3, slippage: 0.1, maxSpread: 0.6, hours: 'weekdays', full: true, demoScale: 1 },
  BTCUSD: { id: 'BTCUSD', short: 'BTC', name: 'Bitcoin', label: 'bitcoin (BTCUSD)', tv: 'COINBASE:BTCUSD', decimals: 2, contract: 1, spread: 12, slippage: 6, maxSpread: 40, hours: 'always', full: true, demoScale: 45 },
};
export const SYMBOL_IDS = Object.keys(SYMBOLS) as SymbolId[];
export const isSymbolId = (s: unknown): s is SymbolId => typeof s === 'string' && s in SYMBOLS;
export const specOf = (s: unknown): SymbolSpec => (isSymbolId(s) ? SYMBOLS[s] : SYMBOLS.XAUUSD);
/** Is this market trading at that moment? Gold closes at the weekend; bitcoin never does. */
export const isOpenFor = (symbol: unknown, t: number): boolean => (specOf(symbol).hours === 'always' ? true : isGoldOpen(t));
export function statusFor(symbol: unknown, t: number): MarketStatus { return specOf(symbol).hours === 'always' ? { open: true, changesAt: t + 365 * 86_400_000 } : marketStatus(t); }
