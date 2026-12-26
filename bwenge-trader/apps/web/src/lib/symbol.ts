import { isSymbolId, type SymbolId } from '@bwenge/data';

const KEY = 'bwenge.symbol.v1';
/** The market to open: the one in the link (an alert opens its market), else the last one used, else gold. */
export const loadSymbol = (): SymbolId => {
  try { const u = new URL(location.href), q = u.searchParams.get('symbol'); if (isSymbolId(q)) { localStorage.setItem(KEY, q); u.searchParams.delete('symbol'); history.replaceState(null, '', u); return q; } const v = localStorage.getItem(KEY); return isSymbolId(v) ? v : 'XAUUSD'; } catch { return 'XAUUSD'; }
};
export const saveSymbol = (s: SymbolId) => { try { localStorage.setItem(KEY, s); } catch { /* ignore */ } };
