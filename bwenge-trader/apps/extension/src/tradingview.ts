import type { Timeframe } from '@bwenge/engine';
import { isGoldSymbol } from '@bwenge/data';

export interface ChartInfo { symbol: string | null; timeframe: Timeframe | null; gold: boolean }

/** TradingView's interval labels ("1", "15", "60", "240", "1D", "D", "1h", "4h") as a Bwenge timeframe, or null for anything else (seconds, weeks, months). */
export function mapInterval(raw: string | null | undefined): Timeframe | null {
  if (!raw) return null; const t = raw.trim().toLowerCase().replace(/\s+/g, '');
  const table: Record<string, Timeframe> = { '1': 'M1', '1m': 'M1', '1min': 'M1', '5': 'M5', '5m': 'M5', '5min': 'M5', '15': 'M15', '15m': 'M15', '15min': 'M15', '60': 'H1', '1h': 'H1', '1hr': 'H1', '240': 'H4', '4h': 'H4', '4hr': 'H4', d: 'D1', '1d': 'D1', '1440': 'D1' };
  return table[t] ?? null;
}

/** The symbol is the first word of TradingView's page title ("XAUUSD 2,345.67 ▲ +0.3% …"); an exchange prefix ("OANDA:XAUUSD") is dropped. */
export function symbolFromTitle(title: string | null | undefined): string | null {
  const m = /^\s*([A-Za-z0-9_:.\-!/]{3,24})\b/.exec(title ?? ''); if (!m) return null;
  const s = m[1]!.includes(':') ? m[1]!.split(':').pop()! : m[1]!; return s.toUpperCase();
}

/**
 * Reads only what is visible on the page: the symbol and the timeframe. Every lookup is optional and wrapped, so if TradingView changes its page
 * the result is simply "unknown" and the overlay stays hidden instead of breaking anything.
 */
export function readChart(doc: Document, url: string): ChartInfo {
  let symbol: string | null = null, timeframe: Timeframe | null = null;
  try { symbol = symbolFromTitle(doc.title); } catch { /* unknown */ }
  try {
    const sel = doc.querySelector('#header-toolbar-intervals button[aria-checked="true"], #header-toolbar-intervals [role="radio"][aria-checked="true"], button[data-role="button"][aria-pressed="true"][data-value]');
    timeframe = mapInterval(sel?.getAttribute('data-value') ?? sel?.textContent ?? null);
  } catch { /* unknown */ }
  if (!timeframe) { try { timeframe = mapInterval(new URL(url).searchParams.get('interval')); } catch { /* unknown */ } }
  return { symbol, timeframe, gold: symbol !== null && isGoldSymbol(symbol) };
}
