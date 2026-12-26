import { TF_MS, rating, type Candle, type Rating, type Timeframe } from '@bwenge/engine';
import type { SymbolId } from '@bwenge/data';
import type { BoardRow } from './board.js';

export interface ScreenRow { id: SymbolId; price: number | null; change: number | null; open: boolean; /** Change over the last week and month, in percent. */ week: number | null; month: number | null; /** Where price is in the year's range, 0 to 100. */ yearPos: number | null; tech: Rating | null }
type Held = (id: SymbolId, tf: Timeframe, limit: number) => Candle[] | null;
const kept = new Map<string, { at: number; tech: Map<SymbolId, Rating | null>; long: Map<SymbolId, Pick<ScreenRow, 'week' | 'month' | 'yearPos'>> }>();
const DAY = 86_400_000;

/** Every market side by side, worked out from the candles already in memory. The heavy part is shared by everyone for a few seconds. */
export function screen(tf: Timeframe, rows: BoardRow[], held: Held, now: number, keepMs = 15_000): { at: number; tf: Timeframe; rows: ScreenRow[] } {
  let k = kept.get(tf); const missing = !k || rows.some((r) => !k!.tech.get(r.id));
  if (!k || now < k.at || now - k.at > (missing ? Math.min(keepMs, 5_000) : keepMs)) {
    const tech = new Map<SymbolId, Rating | null>(), long = new Map<SymbolId, Pick<ScreenRow, 'week' | 'month' | 'yearPos'>>();
    for (const r of rows) {
      const c = held(r.id, tf, 320) ?? [], closed = c.filter((x) => x.time + TF_MS[tf] <= now); tech.set(r.id, rating(closed));
      const d = held(r.id, 'D1', 400) ?? [], last = r.price ?? d[d.length - 1]?.close, ago = (days: number) => { const t = now - days * DAY, i = d.findIndex((x) => x.time + DAY > t); return i > 0 && last ? (100 * (last - d[i - 1]!.close)) / d[i - 1]!.close : null; }, y = d.filter((x) => x.time > now - 365 * DAY), hi = Math.max(...y.map((x) => x.high)), lo = Math.min(...y.map((x) => x.low));
      long.set(r.id, { week: ago(7), month: ago(30), yearPos: last && y.length > 100 && hi > lo ? Math.max(0, Math.min(100, (100 * (last - lo)) / (hi - lo))) : null });
    }
    k = { at: now, tech, long }; kept.set(tf, k);
  }
  const at = k; return { at: at.at, tf, rows: rows.map((r) => ({ id: r.id, price: r.price, change: r.change, open: r.open, ...(at.long.get(r.id) ?? { week: null, month: null, yearPos: null }), tech: at.tech.get(r.id) ?? null })) };
}
