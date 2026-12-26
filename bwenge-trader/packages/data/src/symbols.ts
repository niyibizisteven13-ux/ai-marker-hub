import { isGoldOpen, marketStatus, type MarketStatus } from './market.js';
import { isStockOpen, stockStatus } from './stockHours.js';

export type MarketGroup = 'metals' | 'forex' | 'crypto' | 'stocks';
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
  /** The market's name at each data vendor. */ vendor: { twelvedata: string; coinbase?: string; finnhub?: string };
  /** Currencies whose economic events move it. */ events: string[];
}

const GOLD_PRICE = 2400; // the synthetic series is a gold chart around this price
const metal = (id: string, name: string, decimals: number, contract: number, spread: number, price: number): SymbolSpec => ({ id, short: id.slice(0, 3), name, label: `${name.toLowerCase()} (${id})`, tv: `OANDA:${id}`, group: 'metals', decimals, contract, unit: 'lot', lotStep: 0.01, spread, slippage: spread / 3, maxSpread: spread * 2, hours: 'weekdays', full: false, demoScale: price / GOLD_PRICE, vendor: { twelvedata: `${id.slice(0, 3)}/USD`, finnhub: `OANDA:${id.slice(0, 3)}_USD` }, events: ['USD'] });
const fx = (a: string, b: string, spreadPips: number, price: number): SymbolSpec => {
  const id = a + b, jpy = b === 'JPY', pip = jpy ? 0.01 : 0.0001, spread = +(spreadPips * pip).toFixed(6);
  return { id, short: `${a}/${b}`, name: `${a}/${b}`, label: `${a}/${b} (${id})`, tv: `OANDA:${id}`, group: 'forex', decimals: jpy ? 3 : 5, contract: 100_000, unit: 'lot', lotStep: 0.01, ...(a === 'USD' ? { usdBase: true } : {}), spread, slippage: +(0.3 * pip).toFixed(6), maxSpread: +(spread * 2.5).toFixed(6), hours: 'weekdays', full: false, demoScale: price / GOLD_PRICE, vendor: { twelvedata: `${a}/${b}`, finnhub: `OANDA:${a}_${b}` }, events: [a, b] };
};
const coin = (short: string, name: string, decimals: number, price: number, spreadPct = 0.02): SymbolSpec => {
  const spread = +(price * spreadPct / 100).toFixed(decimals + 1);
  return { id: `${short}USD`, short, name, label: `${name.toLowerCase()} (${short}USD)`, tv: `COINBASE:${short}USD`, group: 'crypto', decimals, contract: 1, unit: short, lotStep: price > 1000 ? 0.001 : price > 10 ? 0.01 : 1, spread, slippage: spread / 2, maxSpread: spread * 5, hours: 'always', full: false, demoScale: price / GOLD_PRICE, vendor: { twelvedata: `${short}/USD`, coinbase: `${short}-USD` }, events: ['USD'] };
};
const stock = (id: string, name: string, price: number, exchange = 'NASDAQ'): SymbolSpec => ({ id, short: id, name, label: `${name} (${id})`, tv: `${exchange}:${id}`, group: 'stocks', decimals: 2, contract: 1, unit: 'shares', lotStep: 1, spread: 0.03, slippage: 0.02, maxSpread: 0.15, hours: 'us', full: false, demoScale: price / GOLD_PRICE, vendor: { twelvedata: id, finnhub: id }, events: ['USD'] });

const ALL: SymbolSpec[] = [
  { id: 'XAUUSD', short: 'XAU', name: 'Gold', label: 'gold (XAUUSD)', tv: 'OANDA:XAUUSD', group: 'metals', decimals: 2, contract: 100, unit: 'lot', lotStep: 0.01, spread: 0.3, slippage: 0.1, maxSpread: 0.6, hours: 'weekdays', full: true, demoScale: 1, vendor: { twelvedata: 'XAU/USD', finnhub: 'OANDA:XAU_USD' }, events: ['USD'] },
  metal('XAGUSD', 'Silver', 3, 5000, 0.03, 30),
  fx('EUR', 'USD', 0.9, 1.08), fx('GBP', 'USD', 1.2, 1.27), fx('USD', 'JPY', 1.1, 150), fx('AUD', 'USD', 1.1, 0.66), fx('USD', 'CAD', 1.5, 1.36), fx('USD', 'CHF', 1.4, 0.89), fx('NZD', 'USD', 1.5, 0.61), fx('USD', 'ZAR', 90, 18.3),
  { id: 'BTCUSD', short: 'BTC', name: 'Bitcoin', label: 'bitcoin (BTCUSD)', tv: 'COINBASE:BTCUSD', group: 'crypto', decimals: 2, contract: 1, unit: 'BTC', lotStep: 0.01, spread: 12, slippage: 6, maxSpread: 40, hours: 'always', full: true, demoScale: 45, vendor: { twelvedata: 'BTC/USD', coinbase: 'BTC-USD' }, events: ['USD'] },
  coin('ETH', 'Ethereum', 2, 3400), coin('SOL', 'Solana', 2, 180, 0.03), coin('XRP', 'XRP', 4, 2.2, 0.03), coin('ADA', 'Cardano', 4, 0.8, 0.04), coin('DOGE', 'Dogecoin', 5, 0.3, 0.05), coin('LINK', 'Chainlink', 3, 20, 0.05), coin('LTC', 'Litecoin', 2, 100, 0.05),
  stock('AAPL', 'Apple', 230), stock('NVDA', 'NVIDIA', 140), stock('MSFT', 'Microsoft', 430), stock('TSLA', 'Tesla', 340), stock('AMZN', 'Amazon', 210), stock('GOOGL', 'Alphabet', 180), stock('META', 'Meta', 580), stock('AMD', 'AMD', 140), stock('SPY', 'S&P 500 ETF', 590, 'AMEX'), stock('QQQ', 'Nasdaq 100 ETF', 510),
];
/** Any market in SYMBOLS. Checked at the edges with isSymbolId. */
export type SymbolId = string;
export const SYMBOLS: Record<string, SymbolSpec> = Object.fromEntries(ALL.map((s) => [s.id, s]));
export const SYMBOL_IDS: SymbolId[] = ALL.map((s) => s.id);
export const GROUPS: Array<[MarketGroup, string]> = [['metals', 'Metals'], ['forex', 'Forex'], ['crypto', 'Crypto'], ['stocks', 'Stocks']];
export const isSymbolId = (s: unknown): s is SymbolId => typeof s === 'string' && Object.hasOwn(SYMBOLS, s);
export const specOf = (s: unknown): SymbolSpec => (isSymbolId(s) ? SYMBOLS[s]! : SYMBOLS.XAUUSD!);

/** Dollars gained by one lot when the price moves by 1. For USD/JPY that depends on the price itself. */
export const lotValue = (symbol: unknown, price: number): number => { const s = specOf(symbol); return s.usdBase && price > 0 ? s.contract / price : s.contract; };
/** A price with the market's own decimals. */
export const priceText = (symbol: unknown, n: number, grouped = false): string => { const d = specOf(symbol).decimals; return grouped ? n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : n.toFixed(d); };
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
