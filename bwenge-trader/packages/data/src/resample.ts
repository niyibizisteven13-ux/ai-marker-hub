import type { Candle, Timeframe } from '@bwenge/engine';
import { bucketOf, TF_MS } from '@bwenge/engine';

/**
 * Builds higher-timeframe candles from lower ones (for example M5 to M15, H1, H4, D1). Buckets are aligned to UTC (H4 at 00, 04, 08…;
 * D1 at 00:00 UTC). The first bucket is dropped if the data starts inside it and the last is dropped if the data ends inside it, so
 * every candle returned covers its whole period. Interior buckets with missing bars (market closed) are kept.
 */
/** Combines candles into a larger timeframe. A leading bucket that starts before the data, and (unless `keepForming`) a trailing one that is not finished, are left out. */
export function resample(c: Candle[], from: Timeframe, to: Timeframe, keepForming = false): Candle[] {
  const a = TF_MS[from], b = TF_MS[to];
  if (b < a) throw new Error(`Cannot build ${to} candles from ${from}: the target is shorter than the source`);
  if (b === a) return c.map((x) => ({ ...x }));
  if (b % a !== 0) throw new Error(`${to} is not a multiple of ${from}`);
  const out: Candle[] = [];
  const groups = new Map<number, Candle[]>();
  for (const x of c) { const s = bucketOf(x.time, b); const g = groups.get(s); if (g) g.push(x); else groups.set(s, [x]); }
  const starts = [...groups.keys()].sort((p, q) => p - q);
  starts.forEach((s, k) => {
    const g = groups.get(s)!; if (k === 0 && g[0]!.time > s) return; if (!keepForming && k === starts.length - 1 && g[g.length - 1]!.time + a < s + b) return;
    const vols = g.every((x) => x.volume !== undefined);
    const bar: Candle = { time: s, open: g[0]!.open, high: Math.max(...g.map((x) => x.high)), low: Math.min(...g.map((x) => x.low)), close: g[g.length - 1]!.close };
    if (vols) bar.volume = g.reduce((t, x) => t + (x.volume ?? 0), 0); out.push(bar);
  });
  return out;
}

/** The sizes the rules read. The other chart sizes are combined from these when someone opens them. */
const ENGINE_TFS: Timeframe[] = ['M1', 'M3', 'M5', 'M10', 'M15', 'M30', 'H1', 'H4', 'D1'];
/** Every timeframe the engine can use that can be built from `base` (the base itself included). */
export function buildAllTimeframes(base: Candle[], baseTf: Timeframe): Partial<Record<Timeframe, Candle[]>> {
  const out: Partial<Record<Timeframe, Candle[]>> = {};
  for (const tf of ENGINE_TFS) if (TF_MS[tf] >= TF_MS[baseTf] && TF_MS[tf] % TF_MS[baseTf] === 0) out[tf] = resample(base, baseTf, tf);
  return out;
}
