import { useEffect, useMemo, useState } from 'react';
import { bucketOf, TF_MS, type Candle, type Timeframe } from '@bwenge/engine';
import { specOf, type SymbolId } from '@bwenge/data';
import { useLivePrice } from './markets.js';
import { begun } from './feed.js';
import { isSaved, recall, recallNow, remember } from './device.js';
import { tidy } from './useOlder.js';
import { bigger, closedBy, useTape } from './tape.js';

/** Candles of other markets, by market. Asked again every 20 seconds while the tab is visible. */
export function useHistories(ids: SymbolId[], tf: Timeframe, on = true): Map<SymbolId, Candle[]> {
  const key = `${tf}|${on ? ids.join() : ''}`, [got, setGot] = useState<{ key: string; m: Map<SymbolId, Candle[]> }>({ key: '', m: new Map() });
  useEffect(() => {
    if (!on || !ids.length) return; let live = true;
    // What this device has saved, until the real answer arrives.
    const seed = (l: Array<readonly [SymbolId, Candle[] | undefined]>) => { if (live) setGot((g) => { const m = new Map(g.key === key ? g.m : []); let n = 0; for (const [id, c] of l) if (c?.length && !m.has(id)) { m.set(id, c); n++; } return n || g.key !== key ? { key, m } : g; }); };
    seed(ids.map((id) => [id, recallNow(id)[tf]] as const)); void Promise.all(ids.map(async (id) => [id, (await recall(id))[tf]] as const)).then(seed);
    const load = () => { if (document.hidden) return; void Promise.all(ids.map(async (id) => { try { const r = await fetch(`/api/history?tf=${tf}&symbol=${id}`); if (!r.ok) return null; const c = tidy(((await r.json()) as { candles?: Candle[] }).candles, Infinity); remember(id, tf, c); return [id, c] as const; } catch { return null; } })).then((rs) => { if (!live) return; setGot((g) => { const m = new Map(g.key === key ? g.m : []); for (const x of rs) if (x && x[1].length) m.set(x[0], x[1]); return { key, m }; }); }); };
    load(); const t = setInterval(load, 20_000); return () => { live = false; clearInterval(t); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return got.key === key ? got.m : EMPTY;
}
const EMPTY = new Map<SymbolId, Candle[]>();

/** One market's candles with the newest one moving at the live price. */
export function useMiniFeed(id: SymbolId, tf: Timeframe): Candle[] {
  const ids = useMemo(() => [id], [id]), c = useHistories(ids, tf).get(id), m5 = useHistories(ids, 'M5', TF_MS[tf] > TF_MS.M5).get(id), m1 = useHistories(ids, 'M1', tf !== 'M1').get(id), p = useLivePrice(id, true);
  return useMemo(() => { if (!c?.length) return NONE; if (p === null || isSaved(c)) return c; const last = c[c.length - 1]!, t = bucketOf(Date.now(), TF_MS[tf]); if (specOf(id).hours !== 'always' && Date.now() - last.time > 3 * TF_MS[tf] + 3_600_000) return c; const at5 = m5?.[m5.length - 1]?.time, small = [...(m5 ?? []), ...(m1 ?? []).filter((x) => at5 === undefined || x.time >= at5 + TF_MS.M5)];
    return t > last.time ? [...c, begun(small, t, TF_MS[tf], { time: Date.now(), open: last.close, high: p, low: p, close: p })].map((x, i, l) => (i === l.length - 1 ? { ...x, high: Math.max(x.high, x.open), low: Math.min(x.low, x.open) } : x)) : [...c.slice(0, -1), { ...last, high: Math.max(last.high, p), low: Math.min(last.low, p), close: p }]; }, [c, m5, m1, p, tf, id]);
}
const NONE: Candle[] = [];

/** Another chart of the grid during a replay: only what had closed by that moment, on the next bigger candles when its own do not go back that far. `c` is `null` while they are on the way. */
export function usePast(id: SymbolId, tf: Timeframe, at: number | null): { c: Candle[] | null; tf: Timeframe } {
  const key = `${id}|${tf}|${at === null}`, [up, setUp] = useState<{ key: string; tf: Timeframe }>({ key, tf }), use = up.key === key ? up.tf : tf, { c } = useTape(id, use, at);
  const past = useMemo(() => (at === null || !c ? null : c.slice(0, closedBy(c, at, TF_MS[use]))), [c, at, use]), next = past?.length === 0 ? bigger(use) : undefined;
  useEffect(() => { if (next) setUp({ key, tf: next }); }, [next, key]);
  return { c: next ? null : past, tf: use };
}
