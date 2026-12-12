import type { Candle, Signal } from './types.js';

/** Stable short hash (FNV-1a) used to build signal ids from the signal's own fixed fields. */
export function hashId(s: string): string { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); }

export function freezeSignal(s: Signal): Signal { return Object.freeze({ ...s, takeProfits: Object.freeze([...s.takeProfits]), reasons: Object.freeze([...s.reasons]), tags: Object.freeze([...s.tags]) }); }

const isFinal = (s: Signal) => s.status === 'hit_tp' || s.status === 'hit_sl' || s.status === 'expired';

/**
 * Moves a signal's status forward using ONE later candle. Returns a new frozen copy; the original is never touched and nothing but
 * `status` differs. Rules (deliberately pessimistic):
 *  - pending: price must trade through the entry to trigger; the stop being hit first, an expired time, or a close beyond the invalidation level cancels it (expired).
 *  - triggered: if one candle touches both the stop and the first target, the STOP is assumed to have been hit first.
 */
export function advanceSignal(s: Signal, c: Candle): Signal {
  if (isFinal(s) || c.time < s.time) return s;
  const long = s.direction === 'long', tp = s.takeProfits[0]!;
  const hitSl = long ? c.low <= s.stopLoss : c.high >= s.stopLoss, hitTp = long ? c.high >= tp : c.low <= tp;
  const touchesEntry = c.low <= s.entryPrice && c.high >= s.entryPrice;
  const withStatus = (status: Signal['status']) => freezeSignal({ ...s, status });
  if (s.status === 'pending') {
    if (c.time >= s.expiresAt) return withStatus('expired');
    if (long ? c.close < s.invalidationLevel : c.close > s.invalidationLevel) return withStatus('expired');
    if (!touchesEntry) { if (hitSl) return withStatus('expired'); return s; }
    // Triggered in this candle: anything beyond the entry in the same candle is judged pessimistically.
    if (hitSl) return withStatus('hit_sl');
    return hitTp ? withStatus('hit_tp') : withStatus('triggered');
  }
  if (hitSl) return withStatus('hit_sl');
  if (hitTp) return withStatus('hit_tp');
  return s;
}

/** Result of a finished signal in R (risk units): +riskReward when the first target was hit, -1 when the stop was hit, 0 otherwise. */
export function resultR(s: Signal): number { return s.status === 'hit_tp' ? s.riskReward : s.status === 'hit_sl' ? -1 : 0; }
