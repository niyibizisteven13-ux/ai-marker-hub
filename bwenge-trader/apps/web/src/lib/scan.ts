import { analyze, lastClosedIndex, TF_MS, type Candle, type CandleSet, type DeepPartial, type EngineConfig, type NewsEvent, type Timeframe } from '@bwenge/engine';
import { addSignals, advanceAll, type LoggedSignal } from './signalLog.js';

/** The candle sets as they stood at `time`: each timeframe cut to the candles that had closed, so analysing "then" cannot see "now". */
export function setsAt(full: CandleSet, time: number, lookback = 500): CandleSet {
  const out: CandleSet = {};
  for (const tf of Object.keys(full) as Timeframe[]) { const c = full[tf]!; const i = lastClosedIndex(c, tf, time); if (i >= 0) out[tf] = c.slice(Math.max(0, i + 1 - lookback), i + 1); }
  return out;
}

/**
 * Replays the last `bars` entry-timeframe candles through the engine to rebuild the signal log: every signal the app WOULD have
 * shown, with its status moved forward by the candles that followed. Same no-lookahead rule as live analysis.
 */
export function scanHistory(full: CandleSet, config: DeepPartial<EngineConfig>, entryTf: Timeframe, news: NewsEvent[], spread: number, bars = 400, now = Date.now()): LoggedSignal[] {
  const entry = full[entryTf]; if (!entry || entry.length < 80) return [];
  let log: LoggedSignal[] = []; const start = Math.max(70, entry.length - bars);
  for (let k = start; k < entry.length; k++) {
    if (k > start) log = advanceAll(log, entry[k]!);
    const t = entry[k]!.time + TF_MS[entryTf];
    const res = analyze({ candles: setsAt(full, t), config, news, spread });
    log = addSignals(log, res.signals, 'history', now);
  }
  return log;
}

export type { Candle };
