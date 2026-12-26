import type { NewsEvent } from './types.js';

/** The high-impact event whose window contains `time`, if any. Windows are `before` and `after` minutes around the event. */
export function newsBlock(time: number, events: NewsEvent[], before: number, after: number): NewsEvent | null {
  for (const e of events) if (e.impact === 'high' && time >= e.time - before * 60_000 && time <= e.time + after * 60_000) return e;
  return null;
}

/** Spread is abnormal if it is above the absolute cap or eats too much of the trade's risk. `spread` is in price units. Unknown spread passes. */
export function spreadProblem(spread: number | undefined, risk: number, maxPrice: number, maxRiskFraction: number, digits = 2): string | null {
  if (spread === undefined) return null;
  if (spread > maxPrice) return `spread ${spread.toFixed(digits)} is above the ${maxPrice.toFixed(digits)} limit`;
  if (risk > 0 && spread / risk > maxRiskFraction) return `spread ${spread.toFixed(digits)} is more than ${Math.round(maxRiskFraction * 100)}% of the risk`;
  return null;
}

/**
 * Recurring high-impact USD events for a date range, as a starting calendar: US jobs report (NFP, first Friday 13:30 UTC), CPI and FOMC must
 * be supplied from your own calendar because their dates are not fixed by a rule. Returns NFP only; add the rest to the JSON calendar.
 */
export function recurringNfp(fromMs: number, toMs: number): NewsEvent[] {
  const out: NewsEvent[] = []; const d = new Date(fromMs); d.setUTCDate(1); d.setUTCHours(0, 0, 0, 0);
  while (d.getTime() <= toMs) {
    const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)); const add = (5 - first.getUTCDay() + 7) % 7;
    const t = Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 1 + add, 13, 30);
    if (t >= fromMs && t <= toMs) out.push({ time: t, title: 'US Non-Farm Payrolls', impact: 'high' });
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return out;
}
