import { isSymbolId, SYMBOL_IDS, specOf, type SymbolId } from '@bwenge/data';
import { useEffect, useState } from 'react';

const KEY = 'bwenge.symbol.v1';
export const loadSymbol = (): SymbolId => { try { const v = localStorage.getItem(KEY); return isSymbolId(v) ? v : 'XAUUSD'; } catch { return 'XAUUSD'; } };
export const saveSymbol = (s: SymbolId) => { try { localStorage.setItem(KEY, s); } catch { /* ignore */ } };
export { SYMBOL_IDS, specOf };
/** The last price and day change of another market, for the Quotes list. Loaded through the same cached history route, at most once a minute. */
export function useQuote(symbol: SymbolId, enabled: boolean) {
  const [q, setQ] = useState<{ price: number; pct: number } | null>(null);
  useEffect(() => {
    if (!enabled) { setQ(null); return; } let alive = true;
    const load = () => fetch(`/api/history?tf=H1&limit=30${symbol === 'XAUUSD' ? '' : `&symbol=${symbol}`}`).then((r) => (r.ok ? r.json() : null)).then((j: { candles?: Array<{ close: number }> } | null) => { const c = j?.candles; if (alive && c && c.length > 24) { const last = c[c.length - 1]!.close, ago = c[c.length - 25]!.close; setQ({ price: last, pct: ((last - ago) / ago) * 100 }); } }).catch(() => {});
    load(); const t = setInterval(load, 60_000); return () => { alive = false; clearInterval(t); };
  }, [symbol, enabled]);
  return q;
}
