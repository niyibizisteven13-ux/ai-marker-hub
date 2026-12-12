import { advanceSignal, resultR, type Candle, type Signal } from '@bwenge/engine';

export interface LoggedSignal { signal: Signal; /** When the app first saw it, ms. */ seenAt: number; source: 'history' | 'live'; closedAt?: number }
export const isFinal = (s: Signal) => s.status === 'hit_tp' || s.status === 'hit_sl' || s.status === 'expired';
export const isActive = (s: Signal) => s.status === 'pending' || s.status === 'triggered';

/** Moves every open signal forward with one new closed candle. Pure: returns a new list. */
export function advanceAll(log: LoggedSignal[], c: Candle): LoggedSignal[] {
  let changed = false;
  const out = log.map((l) => {
    if (isFinal(l.signal)) return l;
    const next = advanceSignal(l.signal, c); if (next === l.signal) return l;
    changed = true; return { ...l, signal: next, closedAt: isFinal(next) ? c.time + 1 : l.closedAt };
  });
  return changed ? out : log;
}

const strategyOf = (s: Signal) => (s.tags.includes('swift') ? 'swift' : 'smc');
/** Adds new signals unless the id is known or an open signal of the same strategy and direction is still running (one idea at a time per strategy and direction). */
export function addSignals(log: LoggedSignal[], incoming: readonly Signal[], source: LoggedSignal['source'], now: number): LoggedSignal[] {
  let out = log;
  for (const s of incoming) {
    if (out.some((l) => l.signal.id === s.id)) continue;
    if (out.some((l) => isActive(l.signal) && l.signal.direction === s.direction && strategyOf(l.signal) === strategyOf(s))) continue;
    out = [...out, { signal: s, seenAt: now, source }];
  }
  return out;
}

export interface Performance {
  closed: number; wins: number; losses: number; expired: number; open: number; winRate: number; avgR: number; totalR: number; profitFactor: number | null;
  maxDrawdownR: number; longestLosingStreak: number; reliable: boolean; warning: string | null; curve: Array<{ time: number; cumR: number }>;
  byDirection: Record<'long' | 'short', { trades: number; winRate: number; avgR: number }>;
}
const MIN = 30;
/** Results of the signal log with IDEAL fills at the signal's own entry, stop and first target (no spread or slippage). The backtester is the one that includes costs. */
export function performance(log: LoggedSignal[]): Performance {
  const done = log.filter((l) => l.signal.status === 'hit_tp' || l.signal.status === 'hit_sl').sort((a, b) => (a.closedAt ?? 0) - (b.closedAt ?? 0));
  let cum = 0, peak = 0, dd = 0, streak = 0, maxStreak = 0, pos = 0, neg = 0; const curve: Performance['curve'] = [];
  for (const l of done) { const r = resultR(l.signal); cum += r; peak = Math.max(peak, cum); dd = Math.max(dd, peak - cum); if (r > 0) { pos += r; streak = 0; } else { neg += r; streak++; maxStreak = Math.max(maxStreak, streak); } curve.push({ time: l.closedAt ?? l.signal.time, cumR: cum }); }
  const wins = done.filter((l) => l.signal.status === 'hit_tp').length;
  const dir = (d: 'long' | 'short') => { const x = done.filter((l) => l.signal.direction === d); const r = x.reduce((a, l) => a + resultR(l.signal), 0); return { trades: x.length, winRate: x.length ? x.filter((l) => l.signal.status === 'hit_tp').length / x.length : 0, avgR: x.length ? r / x.length : 0 }; };
  return {
    closed: done.length, wins, losses: done.length - wins, expired: log.filter((l) => l.signal.status === 'expired').length, open: log.filter((l) => isActive(l.signal)).length,
    winRate: done.length ? wins / done.length : 0, avgR: done.length ? cum / done.length : 0, totalR: cum, profitFactor: neg < 0 ? pos / -neg : null, maxDrawdownR: dd, longestLosingStreak: maxStreak,
    reliable: done.length >= MIN, warning: done.length === 0 ? 'No finished signals yet.' : done.length < MIN ? `Only ${done.length} finished signals (fewer than ${MIN}): treat these numbers as unreliable.` : null, curve, byDirection: { long: dir('long'), short: dir('short') },
  };
}
