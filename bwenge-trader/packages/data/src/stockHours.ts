import type { MarketStatus } from './market.js';

/** New York Stock Exchange days off and 13:00 closes, New York dates. Add a year when the exchange publishes it. */
const CLOSED = new Set(['2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25', '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24']);
const EARLY = new Set(['2026-11-27', '2026-12-24', '2027-11-26']);
const NY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Regular session: 09:30 to 16:00 in New York (its summer time included), Monday to Friday. */
export function isStockOpen(t: number): boolean {
  const p = Object.fromEntries(NY.formatToParts(t).map((x) => [x.type, x.value])), day = `${p.year}-${p.month}-${p.day}`, min = Number(p.hour) * 60 + Number(p.minute);
  if (p.weekday === 'Sat' || p.weekday === 'Sun' || CLOSED.has(day)) return false;
  return min >= 570 && min < (EARLY.has(day) ? 780 : 960);
}
/** Open now, and when that changes (looked up in 15-minute steps, at most six days ahead). */
export function stockStatus(now: number): MarketStatus {
  const step = 15 * 60_000, open = isStockOpen(now); let t = Math.floor(now / step) * step + step;
  for (let i = 0; i < 6 * 96 && isStockOpen(t) === open; i++) t += step;
  return { open, changesAt: t };
}
