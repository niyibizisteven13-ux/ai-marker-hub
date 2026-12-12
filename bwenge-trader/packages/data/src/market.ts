import type { Candle } from '@bwenge/engine';

/**
 * Spot gold trades from Sunday 23:00 UTC to Friday 22:00 UTC. Some data feeds still publish flat "indicative" candles at the weekend;
 * they are not real trading and must never be tested or analysed. A candle is judged by its open time.
 */
export function isGoldOpen(timeMs: number): boolean {
  const d = new Date(timeMs), day = d.getUTCDay(), h = d.getUTCHours();
  if (day === 6) return false; if (day === 5 && h >= 22) return false; if (day === 0 && h < 23) return false; return true;
}
export const dropClosedMarket = (candles: Candle[]): Candle[] => candles.filter((c) => isGoldOpen(c.time));

export interface MarketStatus { open: boolean; /** When it next opens (if closed) or closes (if open), ms UTC. */ changesAt: number }
/** Is gold trading right now, and when does that change? Looks ahead in 15-minute steps (at most 3 days), so it follows isGoldOpen exactly. */
export function marketStatus(nowMs: number): MarketStatus {
  const step = 15 * 60_000, open = isGoldOpen(nowMs); let t = Math.floor(nowMs / step) * step + step;
  for (let i = 0; i < 3 * 96 && isGoldOpen(t) === open; i++) t += step;
  return { open, changesAt: t };
}
/** "2d 4h", "14h 5m", "35m". */
export function untilText(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60_000)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  return d ? `${d}d ${h}h` : h ? `${h}h ${mm}m` : `${mm}m`;
}
