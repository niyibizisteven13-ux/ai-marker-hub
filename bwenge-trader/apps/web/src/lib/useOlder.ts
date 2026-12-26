import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { bucketOf, TF_MS, type Candle, type Timeframe } from '@bwenge/engine';
import type { SymbolId } from '@bwenge/data';

/** Real candles from before `before`, oldest first, each time once: the chart refuses anything else. */
export const tidy = (raw: Candle[] | undefined, before: number): Candle[] => [...new Map((Array.isArray(raw) ? raw : []).filter((x) => x && x.time > 0 && x.time < before && [x.open, x.high, x.low, x.close].every((v) => Number.isFinite(v) && v > 0)).map((x) => [x.time, x])).values()].sort((a, b) => a.time - b.time);

/** Older candles, fetched when the person scrolls to the left edge. They are only shown: signals keep using the feed's own window. */
export function useOlder(symbol: SymbolId, tf: Timeframe, candles: Candle[], on: boolean) {
  const key = `${symbol}|${tf}`, [older, setOlder] = useState<{ key: string; c: Candle[] }>({ key, c: [] }), state = useRef({ key, busy: false, end: false, retryAt: 0 }), [ended, setEnded] = useState('');
  useEffect(() => { state.current = { key, busy: false, end: false, retryAt: 0 }; setOlder({ key, c: [] }); }, [key, on]);
  const mine = older.key === key ? older.c : [], first = mine[0]?.time ?? candles[0]?.time;
  const more = useCallback(() => {
    const s = state.current; if (!on || !first || s.key !== key || s.busy || s.end || Date.now() < s.retryAt) return; s.busy = true;
    void fetch(`/api/history?tf=${tf}&symbol=${symbol}&before=${bucketOf(first, TF_MS[tf])}`).then(async (r) => { if (!r.ok) throw new Error(); const c = tidy(((await r.json()) as { candles?: Candle[] }).candles, first); if (state.current !== s) return; if (c.length) setOlder((o) => ({ key, c: [...c, ...(o.key === key ? o.c : [])] })); else { s.end = true; setEnded(key); } }).catch(() => { s.retryAt = Date.now() + 15_000; }).finally(() => { s.busy = false; });
  }, [on, first, key, symbol, tf]);
  const all = useMemo(() => { const f = candles[0]?.time; return !on || !mine.length || f === undefined ? candles : [...mine.filter((c) => c.time < f), ...candles]; }, [on, mine, candles]);
  return { all, more, /** There is nothing older. */ end: ended === key };
}
