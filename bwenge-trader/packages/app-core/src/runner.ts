import { analyze, TF_MS, type Analysis, type CandleSet, type Drawing, type Signal, type Timeframe, type Trend } from '@bwenge/engine';
import { addSignals, advanceAll, type LoggedSignal } from './signalLog.js';
import { scanHistory } from './scan.js';
import { toEngine, type Market, type Settings } from './settings.js';

/** Everything the extension (or any front end) needs to show, in one plain object that can be stored and handed between pages. */
export interface RunState {
  updatedAt: number; entryTf: Timeframe; price: number | null; change: number; lastCandle: number | null;
  trends: Partial<Record<Timeframe, Trend>>; bias: Trend; rejections: Array<{ direction: 'long' | 'short'; reason: string }>;
  log: LoggedSignal[]; drawings: Drawing[]; configKey: string; processedTo: number;
}

export const emptyRun = (entryTf: Timeframe): RunState => ({ updatedAt: 0, entryTf, price: null, change: 0, lastCandle: null, trends: {}, bias: 'range', rejections: [], log: [], drawings: [], configKey: '', processedTo: 0 });

/**
 * One refresh: takes the previous state and the latest candles and returns the new state plus any signals that appeared on this
 * refresh (for alerts). The first run, or a change of settings, rebuilds the log from recent history without alerting; after that
 * only candles newer than `processedTo` are processed, so a signal is announced exactly once.
 */
export function stepRun(prev: RunState | undefined, sets: CandleSet, settings: Settings, now: number, market?: Market): { state: RunState; fresh: Signal[]; analysis: Analysis | null } {
  const { config, news } = toEngine(settings, market); const entry = sets[settings.entryTf] ?? [];
  const configKey = JSON.stringify({ config, news, spread: settings.spread });
  const base = prev && prev.entryTf === settings.entryTf ? prev : emptyRun(settings.entryTf);
  if (entry.length < 80) return { state: { ...base, updatedAt: now, log: [], drawings: [], rejections: [], configKey: '', processedTo: 0 }, fresh: [], analysis: null };
  const last = entry[entry.length - 1]!, before = entry[entry.length - 2];
  const analysis = analyze({ candles: sets, config, news, spread: settings.spread });
  let log = base.log, fresh: Signal[] = [];
  if (base.configKey !== configKey || last.time < base.processedTo) {
    log = scanHistory(sets, config, settings.entryTf, news, settings.spread, 400, now);
  } else if (last.time > base.processedTo) {
    for (const c of entry.filter((x) => x.time > base.processedTo)) log = advanceAll(log, c);
    const before = new Set(log.map((l) => l.signal.id)); log = addSignals(log, analysis.signals, 'live', now);
    fresh = log.filter((l) => !before.has(l.signal.id)).map((l) => l.signal);
  }
  return {
    state: { updatedAt: now, entryTf: settings.entryTf, price: last.close, change: before ? last.close - before.close : 0, lastCandle: last.time, trends: analysis.trends, bias: analysis.bias, rejections: analysis.rejections, log: log.slice(-60), drawings: analysis.drawings, configKey, processedTo: last.time },
    fresh, analysis,
  };
}

/** Timeframes that must be loaded for a given entry timeframe. */
export function neededTimeframes(entry: Timeframe, bias: Timeframe): Timeframe[] { return [...new Set<Timeframe>([entry, bias, 'H4', 'D1'])]; }

/** True when a new candle of `tf` has closed since `fetchedAt` (plus a few seconds for the vendor to publish it). Keeps free-plan requests to one per candle. */
export function dueForRefresh(tf: Timeframe, fetchedAt: number | undefined, now: number, delayMs = 5000): boolean {
  if (!fetchedAt) return true; const ms = TF_MS[tf]; return Math.floor((now - delayMs) / ms) > Math.floor((fetchedAt - delayMs) / ms);
}
