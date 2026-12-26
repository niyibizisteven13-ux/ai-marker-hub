import { useSyncExternalStore } from 'react';
import type { Candle } from '@bwenge/engine';

import { brickSize, kagi, lineBreak, pointFigure, rangeBars, renko, type Brick } from './bricks.js';

export type ChartType = 'candles' | 'hollow' | 'heikin' | 'volcandles' | 'bars' | 'highlow' | 'line' | 'markers' | 'step' | 'area' | 'hlcarea' | 'baseline' | 'columns' | 'renko' | 'linebreak' | 'range' | 'kagi' | 'pnf';
export type ChartScale = 'normal' | 'log' | 'percent';
/** How the chart is drawn: remembered on this device, the same for every market. */
export interface Look { type: ChartType; scale: ChartScale; volume: boolean; /** Green and red candles instead of white and grey. */ tint: boolean; up: string; down: string; /** Volume by price at the right of the chart. */ profile: boolean }
export const CHART_TYPES: Array<[ChartType, string]> = [['candles', 'Candles'], ['hollow', 'Hollow candles'], ['heikin', 'Heikin Ashi'], ['volcandles', 'Volume candles'], ['bars', 'Bars'], ['highlow', 'High-low'], ['line', 'Line'], ['markers', 'Line with markers'], ['step', 'Step line'], ['area', 'Area'], ['hlcarea', 'HLC area'], ['baseline', 'Baseline'], ['columns', 'Columns'], ['renko', 'Renko'], ['linebreak', 'Line break'], ['range', 'Range bars'], ['kagi', 'Kagi'], ['pnf', 'Point and figure']];
/** The types that forget time: a new brick comes only when price moves enough. */
export const BRICKS = new Set<ChartType>(['renko', 'linebreak', 'range', 'kagi', 'pnf']);
export function bricks(t: ChartType, c: Candle[], digits: number): Brick[] { const s = brickSize(c, digits); return t === 'renko' ? renko(c, s) : t === 'linebreak' ? lineBreak(c) : t === 'range' ? rangeBars(c, s * 1.5) : t === 'kagi' ? kagi(c, s * 1.5) : t === 'pnf' ? pointFigure(c, Math.max(1 / 10 ** digits, s / 2)) : c; }
export const DEFAULT_LOOK: Look = { type: 'candles', scale: 'normal', volume: true, tint: false, up: '#3ecf8e', down: '#ff6b6b', profile: false };

const ink = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : d);
export function parseLook(raw: string | null): Look {
  try { const o = JSON.parse(raw ?? 'null') as Partial<Look> | null; return { type: CHART_TYPES.some(([t]) => t === o?.type) ? o!.type! : 'candles', scale: o?.scale === 'log' || o?.scale === 'percent' ? o.scale : 'normal', volume: o?.volume !== false, tint: o?.tint === true, up: ink(o?.up, DEFAULT_LOOK.up), down: ink(o?.down, DEFAULT_LOOK.down), profile: o?.profile === true }; } catch { return DEFAULT_LOOK; }
}
const KEY = 'bwenge.look.v1', subs = new Set<() => void>(); let look = (() => { try { return parseLook(localStorage.getItem(KEY)); } catch { return DEFAULT_LOOK; } })();
export const setLook = (p: Partial<Look>) => { look = { ...look, ...p }; try { localStorage.setItem(KEY, JSON.stringify(look)); } catch { /* ignore */ } subs.forEach((f) => f()); };
export const useLook = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => look, () => DEFAULT_LOOK);

/** One Heikin Ashi candle: the average of the real one, opening in the middle of the last. */
export const heikin = (c: Candle, prev: Candle | null): Candle => { const close = (c.open + c.high + c.low + c.close) / 4, open = prev ? (prev.open + prev.close) / 2 : (c.open + c.close) / 2; return { time: c.time, open, close, high: Math.max(c.high, open, close), low: Math.min(c.low, open, close) }; };
export const heikinAll = (cs: Candle[]): Candle[] => { const out: Candle[] = []; for (const c of cs) out.push(heikin(c, out[out.length - 1] ?? null)); return out; };
