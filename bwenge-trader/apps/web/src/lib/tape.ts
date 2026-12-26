import { useCallback, useEffect, useRef, useState } from 'react';
import { bucketOf, TF_MS, type Candle, type Timeframe } from '@bwenge/engine';
import type { SymbolId } from '@bwenge/data';
import { tidy } from './useOlder.js';

/** How many candles had closed by `at`. One that was still open then would show what came after. */
export const closedBy = (c: Candle[], at: number, ms: number): number => { let lo = 0, hi = c.length; while (lo < hi) { const m = (lo + hi) >> 1; if (c[m]!.time + ms <= at) lo = m + 1; else hi = m; } return lo; };
/** The page of candles to ask for around a moment: enough before it to fill a chart and some after it to walk into. Moments near each other share one page. */
export const pageAt = (at: number, ms: number, now: number) => Math.min(bucketOf(now, ms), bucketOf((Math.floor(at / (300 * ms)) + 2) * 300 * ms, ms));

const pages = new Map<string, Promise<Candle[]>>();
/** The thousand candles before a moment. The past does not change, so every page is asked for once in a visit. */
export function page(symbol: SymbolId, tf: Timeframe, before: number): Promise<Candle[]> {
  const k = `${symbol}|${tf}|${before}`, hit = pages.get(k); if (hit) return hit;
  const p = fetch(`/api/history?tf=${tf}&symbol=${symbol}&before=${before}`).then(async (r) => { if (!r.ok) throw new Error(); return tidy(((await r.json()) as { candles?: Candle[] }).candles, Infinity); });
  if (pages.size > 60) pages.delete(pages.keys().next().value!); pages.set(k, p); p.catch(() => pages.delete(k)); return p;
}
export const join = (a: Candle[], b: Candle[]): Candle[] => { const last = a[a.length - 1]?.time ?? -1, more = b.filter((c) => c.time > last); return more.length ? [...a, ...more] : a; };

const ORDER: Timeframe[] = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1'];
export const bigger = (tf: Timeframe) => ORDER.find((o) => TF_MS[o] > TF_MS[tf]);
/** Where a replay from `t` can really start: on these candles, else on the next bigger ones that go back that far, else at the first candle there is. */
export async function startAt(symbol: SymbolId, tf: Timeframe, t: number, now = Date.now()): Promise<{ tf: Timeframe; at: number; first: number } | null> {
  let best: { tf: Timeframe; at: number; first: number } | null = null;
  for (const x of [tf, ...ORDER.filter((o) => TF_MS[o] > TF_MS[tf])]) {
    const ms = TF_MS[x], c = await page(symbol, x, pageAt(t, ms, now)); const n = closedBy(c, t, ms); if (n >= 20) return { tf: x, at: t, first: c[0]!.time };
    if (c.length > 40 && (!best || c[19]!.time + ms < best.at)) best = { tf: x, at: c[19]!.time + ms, first: c[0]!.time };
  }
  return best ?? (async () => { const ms = TF_MS.D1, c = await page(symbol, 'D1', bucketOf(now, ms)); return c.length > 40 ? { tf: 'D1' as Timeframe, at: c[19]!.time + ms, first: c[0]!.time } : null; })();
}

/** A stretch of the past that grows as replay walks into it, so a replay can run from years ago to today without loading everything. */
export function useTape(symbol: SymbolId, tf: Timeframe, at: number | null) {
  const ms = TF_MS[tf], key = `${symbol}|${tf}`, [t, set] = useState<{ key: string; c: Candle[] } | null>(null), busy = useRef(''), [tries, again] = useState(0);
  const mine = t?.key === key ? t.c : null, n = mine && at !== null ? closedBy(mine, at, ms) : 0, last = mine?.[mine.length - 1]?.time ?? 0;
  const off = at !== null && (!mine || (mine.length > 0 && (at < mine[0]!.time + ms || at > last + 1200 * ms))), ahead = at !== null && !off && !!mine?.length && mine.length - n < 200 && last + 2 * ms < Date.now();
  useEffect(() => { if (at === null) { set(null); busy.current = ''; } }, [at === null]);
  useEffect(() => {
    if (!off || at === null) return; const before = pageAt(at, ms, Date.now()), id = `${key}|${before}`; busy.current = id;
    let timer: ReturnType<typeof setTimeout>; void page(symbol, tf, before).then((c) => { if (busy.current === id) set({ key, c }); }).catch(() => { timer = setTimeout(() => again((x) => x + 1), 8000); }); return () => clearTimeout(timer);
  }, [off, key, at === null ? 0 : pageAt(at, ms, Date.now()), tries]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!ahead) return; const id = `${key}>${last}`; if (busy.current === id) return; busy.current = id; let stop = false, timer: ReturnType<typeof setTimeout>;
    // Over a weekend there is nothing in the next stretch: look a little further each time, but never so far that a candle is skipped.
    void (async () => { for (let k = 1; k <= 6 && !stop; k++) { const before = Math.min(bucketOf(Date.now(), ms), last + k * 900 * ms), c = await page(symbol, tf, before); if (c.some((x) => x.time > last)) { if (!stop) set((o) => (o?.key === key ? { key, c: join(o.c, c) } : o)); return; } if (before >= bucketOf(Date.now(), ms)) return; } })().catch(() => { timer = setTimeout(() => { busy.current = ''; again((x) => x + 1); }, 8000); });
    return () => { stop = true; busy.current = ''; clearTimeout(timer); };
  }, [ahead, key, last, tries]); // eslint-disable-line react-hooks/exhaustive-deps
  const first = mine?.[0]?.time ?? 0, back = useCallback(() => { if (!first) return; void page(symbol, tf, bucketOf(first, ms)).then((c) => { const old = c.filter((x) => x.time < first); if (old.length) set((o) => (o?.key === key && o.c[0]?.time === first ? { key, c: [...old, ...o.c] } : o)); }).catch(() => {}); }, [first, key, ms]); // eslint-disable-line react-hooks/exhaustive-deps
  return { /** `null` while the first page is on the way. */ c: mine, more: back };
}
