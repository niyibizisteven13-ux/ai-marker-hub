import { SYMBOLS, SYMBOL_IDS, type SymbolId } from './symbols.js';

/** What people call the markets, beside their names and tickers. */
const ALIAS: Record<string, SymbolId> = { gold: 'XAUUSD', xau: 'XAUUSD', silver: 'XAGUSD', oil: 'USOIL', crude: 'USOIL', wti: 'USOIL', brent: 'UKOIL', gas: 'NATGAS', nasdaq: 'US100', nas100: 'US100', ustec: 'US100', 's&p': 'US500', sp500: 'US500', spx: 'US500', euro: 'EURUSD', eurodollar: 'EURUSD', pound: 'GBPUSD', cable: 'GBPUSD', yen: 'USDJPY', aussie: 'AUDUSD', loonie: 'USDCAD', ether: 'ETHUSD', google: 'GOOGL', microstrategy: 'MSTR', dhahabu: 'XAUUSD', zahabu: 'XAUUSD', or: 'XAUUSD', oro: 'XAUUSD' };
/** Words of other languages that are also English words: they count only where nothing else is left of the sentence. */
const LOOSE = new Set(['or']);
/** Tickers that are also plain words count only in capitals. */
const WORDY = new Set(['near', 'link', 'coin', 'mu', 'hood', 'strategy', 'sui', 'hype', 'meta', 'intel', 'oracle', 'apple']);
const bare = (s: string) => s.toLowerCase().replace(/[^a-z0-9&]/g, '');
/** The first market a sentence names, and the sentence without it. */
export function takeMarket(text: string): { id: SymbolId; rest: string } | null {
  const words = text.replace(/[?!,;:]|\.(?=\s|$)/g, ' ').split(/\s+/).filter(Boolean);
  for (let n = 2; n >= 1; n--) for (let i = 0; i + n <= words.length; i++) {
    const raw = words.slice(i, i + n).join(' '), k = bare(raw); if (!k) continue; const rest = [...words.slice(0, i), ...words.slice(i + n)].join(' ');
    if (ALIAS[k] && (!LOOSE.has(k) || words.length === n)) return { id: ALIAS[k]!, rest };
    const hit = SYMBOL_IDS.find((id) => { const s = SYMBOLS[id]!; return [s.id, s.short, s.name].some((x) => bare(x) === k); }); if (hit && (!WORDY.has(k) || words.length === n || raw === raw.toUpperCase() || (k.length > 3 && /^[A-Z]/.test(raw) && i > 0))) return { id: hit, rest };
  }
  return null;
}
/** The market a sentence names, or null. */
export const marketIn = (text: string): SymbolId | null => takeMarket(text)?.id ?? null;
