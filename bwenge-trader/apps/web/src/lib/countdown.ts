import { TF_MS, type Timeframe } from '@bwenge/engine';

/** Milliseconds until the forming candle closes, or null when the newest candle is not the one forming now (a closed market, a replay, stale data). */
export function msToClose(lastCandleOpen: number, tf: Timeframe, now: number): number | null {
  const ms = TF_MS[tf], left = lastCandleOpen + ms - now; return left >= 0 && left <= ms ? left : null;
}
/** `04:32` under an hour (like TradingView's 5-minute chart counting 05:00 down to 00:00), `1:59:03` from an hour up. */
export function countdownText(leftMs: number): string {
  const s = Math.max(0, Math.ceil(leftMs / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60, p = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${p(m)}:${p(r)}` : `${p(m)}:${p(r)}`;
}
