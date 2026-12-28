import type { Candle } from '@bwenge/engine';
import { readWhole, writeWhole } from './file.js';

/**
 * A long or a short that somebody draws on the chart is followed here, also while the app is closed: it waits for its entry, and ends at the stop
 * or at the target. The result is kept and the drawing leaves the chart. No money and no order: it is only a drawing with a result.
 */
export interface DrawnIn { id: string; side: 'long' | 'short'; entry: number; stop: number; target: number; /** Where its entry stands on the chart. */ at: number }
export interface Drawn extends DrawnIn { symbol: string; made: number; state: 'waiting' | 'open'; /** The price was on the other side: it waits for a break. */ breakout?: boolean; openedAt?: number; /** Candles up to here were looked at. */ seen: number; /** The candle that filled it: what it did before that is not held against it. */ fill?: number }
export interface DrawnEnd { id: string; symbol: string; side: 'long' | 'short'; how: 'target' | 'stop' | 'removed'; r: number; at: number }
interface Saved { live: Record<string, Drawn[]>; /** Ended, and the page that drew it may not know yet. */ done: Record<string, DrawnEnd[]> }
export interface DrawnOptions { file: string; candles: (symbol: string) => Candle[]; barMs: number; onOpen?: (user: string, d: Drawn) => void; onEnd: (user: string, d: Drawn, e: DrawnEnd) => void; now?: () => number; log?: (s: string) => void }
const MOST = 30, OLD = 30 * 86_400_000;
const good = (d: DrawnIn) => { const s = d.side === 'long' ? 1 : -1; return [d.entry, d.stop, d.target, d.at].every(Number.isFinite) && d.entry > 0 && d.stop > 0 && d.target > 0 && s * (d.entry - d.stop) > 0 && s * (d.target - d.entry) > 0; };
export function createDrawn(o: DrawnOptions) {
  const now = o.now ?? Date.now, had = readWhole<Saved>(o.file, o.log ?? (() => {})), s: Saved = { live: had?.live ?? {}, done: had?.done ?? {} }, save = () => { try { writeWhole(o.file, JSON.stringify(s)); } catch (e) { o.log?.(`drawn positions not saved: ${String(e)}`); } };
  const rOf = (d: Drawn, price: number) => Math.round(((d.side === 'long' ? 1 : -1) * (price - d.entry)) / Math.abs(d.entry - d.stop) * 100) / 100;
  const end = (u: string, d: Drawn, how: DrawnEnd['how'], r: number, tell = true) => { s.live[u] = (s.live[u] ?? []).filter((x) => x !== d); const e: DrawnEnd = { id: d.id, symbol: d.symbol, side: d.side, how, r, at: now() }; if (tell) s.done[u] = [...(s.done[u] ?? []).filter((x) => now() - x.at < OLD), e].slice(-60); o.onEnd(u, d, e); };
  /** One price range after another. A range that holds both the stop and the target counts as the stop, and the range of the entry can only lose. */
  const step = (u: string, d: Drawn, high: number, low: number, time: number): boolean => {
    const long = d.side === 'long', stop = long ? low <= d.stop : high >= d.stop; let fresh = false;
    if (d.state === 'waiting') { if (!(low <= d.entry && high >= d.entry)) return false; d.state = 'open'; d.openedAt = now(); d.fill = time; fresh = true; o.onOpen?.(u, d); }
    if (stop) { end(u, d, 'stop', -1); return true; } if (!fresh && (long ? high >= d.target : low <= d.target)) { end(u, d, 'target', rOf(d, d.target)); return true; } return false;
  };
  return {
    of: (u: string) => s.live[u] ?? [], users: () => Object.keys(s.live).filter((u) => s.live[u]!.length), symbols: () => [...new Set(Object.values(s.live).flat().map((d) => d.symbol))], ended: () => Object.values(s.done).flat(),
    /** The page tells what is drawn on a market now, and what was taken off. It hears what has ended. */
    sync(u: string, symbol: string, list: DrawnIn[], gone: string[]): DrawnEnd[] {
      const t = now(), x = o.candles(symbol).at(-1); let any = false; const mine = s.live[u] ?? [];
      for (const d of mine.filter((m) => m.symbol === symbol && gone.includes(m.id))) { any = true; if (d.state === 'open' && x) end(u, d, 'removed', rOf(d, x.close), false); else s.live[u] = (s.live[u] ?? []).filter((m) => m !== d); }
      if (x) for (const n of list) {
        if (!good(n) || s.done[u]?.some((e) => e.id === n.id)) continue; const was = (s.live[u] ?? []).find((m) => m.id === n.id);
        if (was) { if (was.entry === n.entry && was.stop === n.stop && was.target === n.target && was.side === n.side) continue; any = true; if (was.entry === n.entry && was.side === n.side) { was.stop = n.stop; was.target = n.target; continue; } s.live[u] = s.live[u]!.filter((m) => m !== was); }
        else if (t - n.at > 2 * o.barMs + 60_000 || (s.live[u] ?? []).length >= MOST) continue; // drawn on old candles: a study of the past, and not a plan
        const near = Math.abs(n.entry - x.close) <= 0.1 * Math.abs(n.entry - n.stop), long = n.side === 'long'; any = true;
        (s.live[u] ??= []).push({ id: n.id, side: n.side, entry: n.entry, stop: n.stop, target: n.target, at: n.at, symbol, made: t, state: near ? 'open' : 'waiting', ...(near ? { openedAt: t } : {}), ...(!near && long === n.entry > x.close ? { breakout: true } : {}), seen: x.time });
      }
      const said = (s.done[u] ?? []).filter((e) => e.symbol === symbol && list.some((n) => n.id === e.id)); if (any) save(); return said;
    },
    tick() {
      let any = false; for (const [u, all] of Object.entries(s.live)) for (const d of [...all]) {
        const c = o.candles(d.symbol), last = c.at(-1); if (!last) continue; let over = false;
        for (const x of c) if (x.time > d.seen) { const was = d.state; over = d.fill === x.time ? x === last && step(u, d, x.close, x.close, x.time) : step(u, d, x.high, x.low, x.time); any ||= over || was !== d.state || x !== last; if (over) break; if (x !== last) d.seen = x.time; } // a new candle, whole; the one still being made is looked at again
        if (!over && last.time === d.seen && step(u, d, last.close, last.close, last.time)) any = true; // the candle it was drawn in: only the price from now on counts
      } if (any) save();
    },
  };
}
