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
