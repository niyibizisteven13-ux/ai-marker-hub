import { SYMBOLS, SYMBOL_IDS, type SymbolSpec } from './symbols.js';

/** Words that tie a headline to a currency, a group or one market. Company names are matched with their capital letter: "Apple", not "apple". */
const CURRENCY: Array<[string, RegExp]> = [
  ['USD', /\b(Fed(?:eral Reserve)?|FOMC|US dollar|U\.S\. dollar|greenback|dollar index|DXY|payrolls?|Treasur(?:y|ies)|US (?:CPI|inflation|GDP|jobs|retail sales)|PCE)\b/],
  ['EUR', /\b(euro|eurozone|euro zone|ECB|Lagarde|EUR(?:\/?USD)?)\b/i], ['GBP', /\b(sterling|British pound|pound sterling|Bank of England|BoE|GBP(?:\/?USD)?|cable)\b/],
  ['JPY', /\b(yen|Bank of Japan|BoJ|USD\/?JPY|JPY)\b/i], ['AUD', /\b(Australian dollar|aussie|RBA|AUD(?:\/?USD)?)\b/i], ['CAD', /\b(Canadian dollar|loonie|Bank of Canada|BoC|USD\/?CAD)\b/i],
  ['CHF', /\b(Swiss franc|SNB|USD\/?CHF)\b/i], ['NZD', /\b(New Zealand dollar|kiwi dollar|RBNZ|NZD(?:\/?USD)?)\b/i], ['ZAR', /\b(rand|SARB|South African (?:Reserve Bank|economy)|USD\/?ZAR)\b/],
];
const MARKET: Array<[string, RegExp]> = [
  ['XAUUSD', /\b(gold|bullion|XAU(?:\/?USD)?)\b/i], ['XAGUSD', /\b(silver|XAG(?:\/?USD)?)\b/i], ['BTCUSD', /\b(bitcoin|BTC)\b/i], ['ETHUSD', /\b(ethereum|ether|ETH)\b/i], ['SOLUSD', /\b(Solana|SOL)\b/],
  ['XRPUSD', /\b(XRP|Ripple)\b/], ['ADAUSD', /\b(Cardano|ADA)\b/], ['DOGEUSD', /\b(Dogecoin|DOGE)\b/], ['LINKUSD', /\bChainlink\b/], ['LTCUSD', /\bLitecoin\b/],
  ['AAPL', /\b(Apple|AAPL)\b/], ['NVDA', /\b(Nvidia|NVIDIA|NVDA)\b/], ['MSFT', /\b(Microsoft|MSFT)\b/], ['TSLA', /\b(Tesla|TSLA)\b/], ['AMZN', /\b(Amazon|AMZN)\b/], ['GOOGL', /\b(Alphabet|Google|GOOGL?)\b/], ['META', /\b(Meta(?! ?-?analy)|Facebook|Instagram)\b/], ['AMD', /\bAMD\b/],
  ['US500', /\b(S&P 500|Wall Street|stock futures|US stocks)\b/i], ['US100', /\b(Nasdaq)\b/i], ['crypto', /\b(crypto(?:currency|currencies)?|stablecoins?|altcoins?)\b/i],
];
export function tagNews(title: string): string[] { return [...MARKET, ...CURRENCY].filter(([, re]) => re.test(title)).map(([k]) => k); }
/** Does a tagged headline matter for this market? Dollar news matters for metals, currencies and the index funds; crypto news for every coin. */
export function newsMatters(tags: string[], s: SymbolSpec): boolean {
  if (tags.includes(s.id)) return true;
  if (s.group === 'crypto') return tags.includes('crypto'); if (s.group === 'forex') return s.events.some((e) => tags.includes(e));
  return tags.includes('USD') && (s.group === 'commodities' || s.id === 'US500' || s.id === 'US100');
}
/** The markets named by a headline, as short labels to show beside it (currencies keep their code). */
export const newsLabels = (tags: string[]): Array<{ label: string; id?: string }> => tags.map((t) => (SYMBOL_IDS.includes(t) ? { label: SYMBOLS[t]!.group === 'stocks' ? SYMBOLS[t]!.id : SYMBOLS[t]!.name, id: t } : { label: t === 'crypto' ? 'Crypto' : t }));
