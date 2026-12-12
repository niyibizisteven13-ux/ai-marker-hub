import type { LoggedSignal } from '@bwenge/core';
import type { Signal } from '@bwenge/engine';

export type AlertKind = 'created' | 'triggered' | 'hit_tp' | 'hit_sl' | 'expired';
export interface AlertEvent { /** Unique per signal and kind, so the same thing is never sent twice. */ key: string; kind: AlertKind; signal: Signal }
export const ALL_KINDS: AlertKind[] = ['created', 'triggered', 'hit_tp', 'hit_sl', 'expired'];
/** What is sent unless the owner chooses otherwise: expiry is quiet. */
export const DEFAULT_KINDS: AlertKind[] = ['created', 'triggered', 'hit_tp', 'hit_sl'];

const STATUS_KIND: Partial<Record<Signal['status'], AlertKind>> = { triggered: 'triggered', hit_tp: 'hit_tp', hit_sl: 'hit_sl', expired: 'expired' };

/**
 * What happened between two refreshes: a signal appeared, or a known signal moved on (price reached the entry, hit the target or the stop,
 * or expired). A signal that jumped straight from waiting to a result in one candle reports the entry first, then the result.
 */
export function diffEvents(prev: LoggedSignal[], next: LoggedSignal[], fresh: readonly Signal[]): AlertEvent[] {
  const out: AlertEvent[] = []; const before = new Map(prev.map((l) => [l.signal.id, l.signal.status]));
  const freshIds = new Set(fresh.map((s) => s.id));
  for (const l of next) {
    const s = l.signal, old = before.get(s.id);
    if (freshIds.has(s.id) && old === undefined) out.push({ key: `${s.id}:created`, kind: 'created', signal: s });
    if (old === undefined || old === s.status) continue;
    if (old === 'pending' && (s.status === 'hit_tp' || s.status === 'hit_sl')) out.push({ key: `${s.id}:triggered`, kind: 'triggered', signal: s });
    const kind = STATUS_KIND[s.status]; if (kind) out.push({ key: `${s.id}:${kind}`, kind, signal: s });
  }
  return out;
}
