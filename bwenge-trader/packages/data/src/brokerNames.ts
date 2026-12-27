import { SYMBOLS, type SymbolId } from './symbols.js';

/** What brokers call the markets we know. Everything else must match by its own name. */
const ALIAS: Record<string, SymbolId> = {
  GOLD: 'XAUUSD', SILVER: 'XAGUSD', PLATINUM: 'XPTUSD', XTIUSD: 'USOIL', WTI: 'USOIL', USOUSD: 'USOIL', USCRUDE: 'USOIL', CRUDEOIL: 'USOIL', XBRUSD: 'UKOIL', BRENT: 'UKOIL', UKOUSD: 'UKOIL', UKBRENT: 'UKOIL',
  XNGUSD: 'NATGAS', NGAS: 'NATGAS', NATURALGAS: 'NATGAS', XCUUSD: 'COPPER', SPX500: 'US500', SP500: 'US500', SPX: 'US500', USA500: 'US500', NAS100: 'US100', USTEC: 'US100', USTECH: 'US100', USTECH100: 'US100', NDX100: 'US100', NASDAQ100: 'US100', NASDAQ: 'US100', USA100: 'US100',
};
const known = (s: string): SymbolId | null => (Object.hasOwn(SYMBOLS, s) ? s : Object.hasOwn(ALIAS, s) ? ALIAS[s]! : /^[A-Z]+USDT$/.test(s) && SYMBOLS[s.slice(0, -1)]?.group === 'crypto' ? s.slice(0, -1) : null);

/**
 * The market behind a broker's name: "XAUUSDm", "GOLD.r", "#AAPL", "EUR/USD" and "BTCUSD_i" are ours with a tail. Null when it is not surely one of ours:
 * "XAUEUR" is not gold in dollars, and a wrong match would put wrong prices next to real money.
 */
export function fromBroker(name: string): SymbolId | null {
  const base = name.trim().replace('/', '').replace(/^[#.]+/, '').split(/[.#_\-! ]/)[0] ?? '', up = base.toUpperCase();
  const direct = known(up); if (direct) return direct;
  const tail = /^([^a-z]{3,})[a-z]{1,5}$/.exec(base); if (tail) { const s = known(tail[1]!.toUpperCase()); if (s) return s; }
  // One capital letter for the account kind, only after a pair or an index, never after a share ("METAX" could be another company).
  if (up.length === 7 && /[MCRZXI]$/.test(up)) { const s = known(up.slice(0, 6)); if (s && SYMBOLS[s]!.group !== 'stocks') return s; }
  return null;
}
