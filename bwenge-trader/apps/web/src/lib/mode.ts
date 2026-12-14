import type { FeedMode } from './feed.js';

const KEY = 'bwenge.mode.v1';
export type ChartSource = 'bwenge' | 'tv';
const SRC_KEY = 'bwenge.chart.v1';

/**
 * Which data to open with: the person's last choice if there is one, otherwise LIVE whenever the server has a data key, otherwise the demo.
 * File mode is never restored (the file is gone after a reload).
 */
/** Before the server has answered (`liveAvailable` unknown) the page starts on live data, so the real candles are already loading while the question is asked; it falls back to the demo only if the server says there is no data key. */
export const startingMode = (stored: string | null): FeedMode => (stored === 'demo' ? 'demo' : 'live');
export function pickInitialMode(stored: string | null, liveAvailable: boolean | null): FeedMode {
  if (stored === 'live' && liveAvailable) return 'live';
  if (stored === 'demo') return 'demo';
  return liveAvailable ? 'live' : 'demo';
}
export const loadStoredMode = (s: Pick<Storage, 'getItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined) => { try { return s?.getItem(KEY) ?? null; } catch { return null; } };
export const saveMode = (m: FeedMode, s: Pick<Storage, 'setItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined) => { try { if (m !== 'file') s?.setItem(KEY, m); } catch { /* ignore */ } };
export const loadChartSource = (s: Pick<Storage, 'getItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined): ChartSource => { try { return s?.getItem(SRC_KEY) === 'tv' ? 'tv' : 'bwenge'; } catch { return 'bwenge'; } };
export const saveChartSource = (c: ChartSource, s: Pick<Storage, 'setItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined) => { try { s?.setItem(SRC_KEY, c); } catch { /* ignore */ } };

export type ChartMode = 'clean' | 'full' | 'bare';
const MODE_KEY = 'bwenge.chartmode.v1';
export const loadChartMode = (s: Pick<Storage, 'getItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined): ChartMode => { try { const v = s?.getItem(MODE_KEY); return v === 'full' || v === 'bare' ? v : 'clean'; } catch { return 'clean'; } };
export const saveChartMode = (m: ChartMode, s: Pick<Storage, 'setItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined) => { try { s?.setItem(MODE_KEY, m); } catch { /* ignore */ } };

/** What the chart draws in each detail level: bare is candles only, clean is the few things that matter, full is everything. */
export function visibleFor<D, S>(mode: ChartMode, drawings: D[], signals: S[], showEma: boolean) {
  if (mode === 'bare') return { drawings: [] as D[], signals: [] as S[], ema: false, markers: false };
  return { drawings, signals, ema: showEma, markers: true };
}
const FOCUS_KEY = 'bwenge.focus.v1';
export const loadFocus = (s: Pick<Storage, 'getItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined) => { try { return s?.getItem(FOCUS_KEY) === '1'; } catch { return false; } };
export const saveFocus = (on: boolean, s: Pick<Storage, 'setItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined) => { try { s?.setItem(FOCUS_KEY, on ? '1' : '0'); } catch { /* ignore */ } };

/** TradingView's interval codes for our timeframes. */
export const TV_INTERVAL = { M1: '1', M3: '3', M5: '5', M10: '10', M15: '15', M30: '30', H1: '60', H4: '240', D1: 'D' } as const;
