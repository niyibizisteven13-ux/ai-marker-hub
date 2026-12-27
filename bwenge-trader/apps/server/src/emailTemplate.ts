import { cardHtml, cardText, type CardRow, type Tone } from '@bwenge/notify';

export interface AlertEmail {
  /** "alert" when a level was reached, "recheck" for the agent's follow-up. */ kind: 'alert' | 'recheck';
  symbol: string; /** What happened, e.g. "BTCUSD trades above 47,896.77". */ headline: string; price?: number | null; /** Decimals of this market's prices. */ digits?: number; /** The person's own note, or the agent's follow-up text. */ note?: string; url: string;
  /** "Gold, XAUUSD" under the title. */ sub?: string; /** A sponsor, only for people who see ads. */ ad?: { by: string; line: string; url: string };
  rows?: Array<[string, string]>; tone?: Tone; /** A picture of the market goes with it. */ chart?: boolean;
}

/** A price alert, in the same card as every other email. */
export function renderAlertEmail(a: AlertEmail): { subject: string; text: string; html: string } {
  const recheck = a.kind === 'recheck', d = a.digits ?? 2, rows: CardRow[] = [...(a.rows ?? []).map(([label, value]) => ({ label, value })), ...(a.note && !recheck ? [{ label: 'Your note', value: a.note }] : [])];
  const card = { title: a.headline, tone: a.tone ?? 'plain', sub: [a.sub, a.price && !recheck ? `Price now ${a.price.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}` : ''].filter(Boolean).join('. ') || undefined, rows, chart: a.chart, ...(recheck && a.note ? { words: a.note } : {}), link: { text: 'Open the chart', url: a.url }, foot: 'Stop an alert: open Alerts in Fidxtrade and remove it. Nothing was traded.', ...(a.ad ? { ad: a.ad } : {}) };
  return { subject: (recheck ? `Re-check: ${a.symbol}` : card.title).slice(0, 120), text: cardText(card), html: cardHtml(card) };
}
