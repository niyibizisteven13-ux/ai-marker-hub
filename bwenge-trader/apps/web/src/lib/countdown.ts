import { TF_MS, type Timeframe } from '@bwenge/engine';

/**
 * Milliseconds until the current candle closes, counted on the candles' own clock (so it stays right even when the data vendor is a candle behind), or null when
 * the newest candle is not recent: a closed market, a replay or demo, or stale data. "Recent" means within 45 minutes (or three candles on the short charts) of now.
 */
export function msToClose(lastCandleOpen: number, tf: Timeframe, now: number): number | null {
  const ms = TF_MS[tf], elapsed = now - lastCandleOpen; if (elapsed < 0 || elapsed > ms + Math.min(3 * ms, 45 * 60_000)) return null;
  return ms - (elapsed % ms);
}
/** `04:32` under an hour (like TradingView's 5-minute chart counting 05:00 down to 00:00), `1:59:03` from an hour up. */
export function countdownText(leftMs: number): string {
  const s = Math.max(0, Math.ceil(leftMs / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60, p = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${p(m)}:${p(r)}` : `${p(m)}:${p(r)}`;
}
