import { useSyncExternalStore } from 'react';
import type { Candle } from '@bwenge/engine';

export type ChartType = 'candles' | 'hollow' | 'heikin' | 'bars' | 'line' | 'area';
export type ChartScale = 'normal' | 'log' | 'percent';
/** How the chart is drawn: remembered on this device, the same for every market. */
export interface Look { type: ChartType; scale: ChartScale; volume: boolean }
export const CHART_TYPES: Array<[ChartType, string]> = [['candles', 'Candles'], ['hollow', 'Hollow candles'], ['heikin', 'Heikin Ashi'], ['bars', 'Bars'], ['line', 'Line'], ['area', 'Area']];
export const DEFAULT_LOOK: Look = { type: 'candles', scale: 'normal', volume: true };

export function parseLook(raw: string | null): Look {
  try { const o = JSON.parse(raw ?? 'null') as Partial<Look> | null; return { type: CHART_TYPES.some(([t]) => t === o?.type) ? o!.type! : 'candles', scale: o?.scale === 'log' || o?.scale === 'percent' ? o.scale : 'normal', volume: o?.volume !== false }; } catch { return DEFAULT_LOOK; }
}
const KEY = 'bwenge.look.v1', subs = new Set<() => void>(); let look = (() => { try { return parseLook(localStorage.getItem(KEY)); } catch { return DEFAULT_LOOK; } })();
export const setLook = (p: Partial<Look>) => { look = { ...look, ...p }; try { localStorage.setItem(KEY, JSON.stringify(look)); } catch { /* ignore */ } subs.forEach((f) => f()); };
export const useLook = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => look, () => DEFAULT_LOOK);

/** One Heikin Ashi candle: the average of the real one, opening in the middle of the last. */
export const heikin = (c: Candle, prev: Candle | null): Candle => { const close = (c.open + c.high + c.low + c.close) / 4, open = prev ? (prev.open + prev.close) / 2 : (c.open + c.close) / 2; return { time: c.time, open, close, high: Math.max(c.high, open, close), low: Math.min(c.low, open, close) }; };
export const heikinAll = (cs: Candle[]): Candle[] => { const out: Candle[] = []; for (const c of cs) out.push(heikin(c, out[out.length - 1] ?? null)); return out; };
