import { useEffect, useMemo, useState } from 'react';
import { bucketOf, TF_MS, type Candle, type Timeframe } from '@bwenge/engine';
import { specOf, type SymbolId } from '@bwenge/data';
import { useLivePrice } from './markets.js';
import { tidy } from './useOlder.js';

/** Candles of other markets, by market. Asked again every 20 seconds while the tab is visible. */
export function useHistories(ids: SymbolId[], tf: Timeframe, on = true): Map<SymbolId, Candle[]> {
  const key = `${tf}|${on ? ids.join() : ''}`, [got, setGot] = useState<{ key: string; m: Map<SymbolId, Candle[]> }>({ key: '', m: new Map() });
  useEffect(() => {
    if (!on || !ids.length) return; let live = true;
    const load = () => { if (document.hidden) return; void Promise.all(ids.map(async (id) => { try { const r = await fetch(`/api/history?tf=${tf}&symbol=${id}`); if (!r.ok) return null; return [id, tidy(((await r.json()) as { candles?: Candle[] }).candles, Infinity)] as const; } catch { return null; } })).then((rs) => { if (!live) return; setGot((g) => { const m = new Map(g.key === key ? g.m : []); for (const x of rs) if (x && x[1].length) m.set(x[0], x[1]); return { key, m }; }); }); };
    load(); const t = setInterval(load, 20_000); return () => { live = false; clearInterval(t); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return got.key === key ? got.m : EMPTY;
}
const EMPTY = new Map<SymbolId, Candle[]>();

/** One market's candles with the newest one moving at the live price. */
export function useMiniFeed(id: SymbolId, tf: Timeframe): Candle[] {
  const ids = useMemo(() => [id], [id]), c = useHistories(ids, tf).get(id), p = useLivePrice(id, true);
  return useMemo(() => { if (!c?.length) return NONE; if (p === null) return c; const last = c[c.length - 1]!, t = bucketOf(Date.now(), TF_MS[tf]); if (specOf(id).hours !== 'always' && Date.now() - last.time > 3 * TF_MS[tf] + 3_600_000) return c; return t > last.time ? [...c, { time: t, open: last.close, high: Math.max(last.close, p), low: Math.min(last.close, p), close: p }] : [...c.slice(0, -1), { ...last, high: Math.max(last.high, p), low: Math.min(last.low, p), close: p }]; }, [c, p, tf, id]);
}
const NONE: Candle[] = [];
