import { isGoldOpen, marketStatus, type MarketStatus } from './market.js';
import { isStockOpen, stockStatus } from './stockHours.js';

export type MarketGroup = 'commodities' | 'indices' | 'forex' | 'crypto' | 'stocks';
/** Everything that differs between the markets the app shows. */
export interface SymbolSpec {
  id: string; /** Short name for buttons. */ short: string; /** Plain name. */ name: string; /** Name in the AI's and the screen's text. */ label: string; tv: string; group: MarketGroup;
  /** Decimals in a price. */ decimals: number;
  /** Units of the asset in one lot (ounces of gold, coins of bitcoin, 100,000 of the first currency, one share). */ contract: number;
  /** What one lot is called next to a size. */ unit: string; /** The smallest step of a size. */ lotStep: number;
  /** The dollar is the first currency (USD/JPY): profit comes in the other one and is turned into dollars at the price. */ usdBase?: boolean;
  /** Typical spread and slippage, in price units, for costs and paper trading. */ spread: number; slippage: number;
  /** The widest spread, in price units, at which the engine still takes a signal. */ maxSpread: number;
  /** 'weekdays': closed from Friday 22:00 to Sunday 23:00 UTC. 'always': every day. 'us': the New York stock session. */ hours: 'weekdays' | 'always' | 'us';
  /** Has the long history, signal memory and trained model. */ full: boolean;
  /** Price of the synthetic demo series, so the demo looks like this market. */ demoScale: number;
  /** The market's name at each data vendor. */ vendor: { hyperliquid?: string; /** Used only when the owner turned Kraken on (see kraken.ts). */ kraken?: string };
  /** Currencies whose economic events move it. */ events: string[];
}

const GOLD_PRICE = 2400; // the synthetic series is a gold chart around this price
const step = (d: number) => 10 ** -d;
/** Gold-like markets: metals, energy and indices trade from Sunday night to Friday night. */
const cfd = (group: 'commodities' | 'indices', id: string, name: string, hl: string, tv: string, decimals: number, contract: number, unit: string, spread: number, price: number): SymbolSpec => ({ id, short: id, name, label: `${name} (${id})`, tv, group, decimals, contract, unit, lotStep: group === 'indices' ? 0.1 : 0.01, spread, slippage: Math.max(step(decimals), spread / 3), maxSpread: spread * 4, hours: 'weekdays', full: false, demoScale: price / GOLD_PRICE, vendor: { hyperliquid: `xyz:${hl}` }, events: ['USD'] });
const fx = (a: string, b: string, spreadPips: number, price: number, hl?: string): SymbolSpec => {
  const id = a + b, jpy = b === 'JPY', pip = jpy ? 0.01 : 0.0001, spread = +(spreadPips * pip).toFixed(6);
  return { id, short: `${a}/${b}`, name: `${a}/${b}`, label: `${a}/${b} (${id})`, tv: `OANDA:${id}`, group: 'forex', decimals: jpy ? 3 : 5, contract: 100_000, unit: 'lot', lotStep: 0.01, ...(a === 'USD' ? { usdBase: true } : {}), spread, slippage: +(0.3 * pip).toFixed(6), maxSpread: +(spread * 2.5).toFixed(6), hours: 'weekdays', full: false, demoScale: price / GOLD_PRICE, vendor: { ...(hl ? { hyperliquid: `xyz:${hl}` } : {}), ...(jpy ? {} : { kraken: `${a}/${b}` }) }, events: [...new Set([a, b])] };
};
const coin = (short: string, name: string, decimals: number, price: number, spreadPct = 0.02, tv = `COINBASE:${short}USD`): SymbolSpec => {
  const spread = +Math.max(step(decimals), price * spreadPct / 100).toFixed(decimals + 1);
  return { id: `${short}USD`, short, name, label: `${name} (${short}USD)`, tv, group: 'crypto', decimals, contract: 1, unit: short, lotStep: price > 1000 ? 0.001 : price > 10 ? 0.01 : 1, spread, slippage: spread / 2, maxSpread: spread * 5, hours: 'always', full: false, demoScale: price / GOLD_PRICE, vendor: { hyperliquid: short }, events: ['USD'] };
};
const stock = (id: string, name: string, price: number, exchange = 'NASDAQ'): SymbolSpec => ({ id, short: id, name, label: `${name} (${id})`, tv: `${exchange}:${id}`, group: 'stocks', decimals: 2, contract: 1, unit: 'shares', lotStep: 1, spread: 0.03, slippage: 0.02, maxSpread: 0.15, hours: 'us', full: false, demoScale: price / GOLD_PRICE, vendor: { hyperliquid: `xyz:${id}` }, events: ['USD'] });

const ALL: SymbolSpec[] = [
  { id: 'XAUUSD', short: 'XAU', name: 'Gold', label: 'gold (XAUUSD)', tv: 'OANDA:XAUUSD', group: 'commodities', decimals: 2, contract: 100, unit: 'lot', lotStep: 0.01, spread: 0.3, slippage: 0.1, maxSpread: 0.6, hours: 'weekdays', full: true, demoScale: 1, vendor: { hyperliquid: 'xyz:GOLD' }, events: ['USD'] },
  cfd('commodities', 'XAGUSD', 'Silver', 'SILVER', 'OANDA:XAGUSD', 3, 5000, 'lot', 0.02, 42), cfd('commodities', 'XPTUSD', 'Platinum', 'PLATINUM', 'OANDA:XPTUSD', 2, 100, 'lot', 1, 1390),
  cfd('commodities', 'USOIL', 'US Oil', 'CL', 'TVC:USOIL', 3, 1000, 'lot', 0.02, 81), cfd('commodities', 'UKOIL', 'Brent Oil', 'BRENTOIL', 'TVC:UKOIL', 3, 1000, 'lot', 0.02, 88),
  cfd('commodities', 'NATGAS', 'Natural Gas', 'NATGAS', 'OANDA:NATGASUSD', 4, 10_000, 'lot', 0.003, 3.1), cfd('commodities', 'COPPER', 'Copper', 'COPPER', 'OANDA:XCUUSD', 4, 25_000, 'lot', 0.003, 5.5),
  cfd('indices', 'US500', 'S&P 500', 'SP500', 'OANDA:SPX500USD', 1, 1, 'units', 0.5, 7400), cfd('indices', 'US100', 'Nasdaq 100', 'XYZ100', 'OANDA:NAS100USD', 1, 1, 'units', 2, 27_870),
  fx('EUR', 'USD', 1, 1.07, 'EUR'), fx('GBP', 'USD', 1.2, 1.28, 'GBP'), fx('USD', 'JPY', 1.2, 161.8, 'JPY'), fx('AUD', 'USD', 1.1, 0.65), fx('USD', 'CAD', 1.5, 1.44), fx('USD', 'CHF', 1.4, 0.86),
  { id: 'BTCUSD', short: 'BTC', name: 'Bitcoin', label: 'bitcoin (BTCUSD)', tv: 'COINBASE:BTCUSD', group: 'crypto', decimals: 2, contract: 1, unit: 'BTC', lotStep: 0.01, spread: 12, slippage: 6, maxSpread: 40, hours: 'always', full: true, demoScale: 45, vendor: { hyperliquid: 'BTC' }, events: ['USD'] },
  coin('ETH', 'Ethereum', 2, 1580), coin('SOL', 'Solana', 3, 60, 0.03), coin('XRP', 'XRP', 4, 0.81, 0.03), coin('BNB', 'BNB', 2, 467, 0.03, 'BINANCE:BNBUSDT'), coin('HYPE', 'Hyperliquid', 3, 70, 0.03, 'KUCOIN:HYPEUSDT'), coin('ZEC', 'Zcash', 2, 808, 0.03), coin('DOGE', 'Dogecoin', 5, 0.049, 0.04), coin('ADA', 'Cardano', 5, 0.128, 0.04),
  coin('LINK', 'Chainlink', 4, 7.8, 0.05), coin('LTC', 'Litecoin', 3, 42, 0.05), coin('AVAX', 'Avalanche', 4, 5.7, 0.05), coin('SUI', 'Sui', 5, 0.57, 0.05), coin('NEAR', 'NEAR', 4, 2.2, 0.05), coin('AAVE', 'Aave', 3, 94, 0.05),
  stock('AAPL', 'Apple', 344), stock('NVDA', 'NVIDIA', 141), stock('MSFT', 'Microsoft', 430), stock('TSLA', 'Tesla', 340), stock('AMZN', 'Amazon', 273), stock('GOOGL', 'Alphabet', 180), stock('META', 'Meta', 580), stock('AMD', 'AMD', 477), stock('AVGO', 'Broadcom', 350), stock('TSM', 'TSMC', 300, 'NYSE'),
  stock('NFLX', 'Netflix', 100), stock('ORCL', 'Oracle', 200, 'NYSE'), stock('INTC', 'Intel', 40), stock('MU', 'Micron', 250), stock('COIN', 'Coinbase', 250), stock('PLTR', 'Palantir', 170), stock('MSTR', 'Strategy', 170), stock('HOOD', 'Robinhood', 120),
];
/** Any market in SYMBOLS. Checked at the edges with isSymbolId. */
export type SymbolId = string;
export const SYMBOLS: Record<string, SymbolSpec> = Object.fromEntries(ALL.map((s) => [s.id, s]));
export const SYMBOL_IDS: SymbolId[] = ALL.map((s) => s.id);
export const GROUPS: Array<[MarketGroup, string]> = [['commodities', 'Commodities'], ['forex', 'Forex'], ['indices', 'Indices'], ['crypto', 'Crypto'], ['stocks', 'Stocks']];
export const isSymbolId = (s: unknown): s is SymbolId => typeof s === 'string' && Object.hasOwn(SYMBOLS, s);
export const specOf = (s: unknown): SymbolSpec => (isSymbolId(s) ? SYMBOLS[s]! : SYMBOLS.XAUUSD!);

/** Dollars gained by one lot when the price moves by 1. For USD/JPY that depends on the price itself. */
export const lotValue = (symbol: unknown, price: number): number => { const s = specOf(symbol); return s.usdBase && price > 0 ? s.contract / price : s.contract; };
/** A price with the market's own decimals. */
export const priceText = (symbol: unknown, n: number, grouped = false): string => { const d = specOf(symbol).decimals; return grouped ? n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : n.toFixed(d); };
/** Which public feed carries a market here: Kraken's currency pairs when the owner turned it on, Hyperliquid otherwise, null when neither does. */
export const sourceOf = (symbol: unknown, kraken = false): 'hyperliquid' | 'kraken' | null => { const v = specOf(symbol).vendor; return kraken && v.kraken ? 'kraken' : v.hyperliquid ? 'hyperliquid' : null; };
/** What the engine needs to know about a market (nothing extra for the two-decimal ones, so their stored signals stay valid). */
export const marketOf = (symbol: unknown) => { const s = specOf(symbol); return { symbol: s.id, always: s.hours === 'always', maxSpread: s.maxSpread, ...(s.decimals !== 2 ? { digits: s.decimals } : {}) }; };
/** Markets whose name, ticker or group matches every word typed; best matches first. */
export function searchMarkets(q: string, ids: SymbolId[] = SYMBOL_IDS): SymbolId[] {
  const words = q.toLowerCase().replace(/[/\-]/g, '').split(/\s+/).filter(Boolean); if (!words.length) return ids;
  const rank = (id: string) => { const s = SYMBOLS[id]!, a = id.toLowerCase(), n = s.name.toLowerCase().replace('/', ''), all = `${a} ${n} ${s.group}`; if (!words.every((w) => all.includes(w))) return 9; const w = words[0]!; return a.startsWith(w) || n.startsWith(w) ? 0 : a.includes(w) || n.includes(w) ? 1 : 2; };
  return ids.map((id, i) => ({ id, i, r: rank(id) })).filter((x) => x.r < 9).sort((x, y) => x.r - y.r || x.i - y.i).map((x) => x.id);
}

/** Is this market trading at that moment? */
export const isOpenFor = (symbol: unknown, t: number): boolean => { const h = specOf(symbol).hours; return h === 'always' ? true : h === 'us' ? isStockOpen(t) : isGoldOpen(t); };
export function statusFor(symbol: unknown, t: number): MarketStatus { const h = specOf(symbol).hours; return h === 'always' ? { open: true, changesAt: t + 365 * 86_400_000 } : h === 'us' ? stockStatus(t) : marketStatus(t); }
