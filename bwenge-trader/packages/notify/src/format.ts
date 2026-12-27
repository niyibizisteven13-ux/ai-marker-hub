import { adviceAfterTarget } from '@bwenge/core';
import { resultR } from '@bwenge/engine';
import { cardHtml, type CardRow } from './card.js';
import type { AlertEvent } from './events.js';
import type { Setup } from './snapshot.js';

export interface Message { title: string; text: string; html: string; /** Same tag replaces the earlier notification for the same signal. */ tag: string }
const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16);

/** A trade as rows: where to get in, where it is wrong, where to take profit. */
export function setupRows(s: Setup): CardRow[] {
  const f = (n: number) => n.toFixed(s.digits ?? 2), risk = Math.abs(s.entryPrice - s.stopLoss) || 1;
  return [{ label: 'Entry', value: f(s.entryPrice) }, { label: 'Stop loss', value: f(s.stopLoss), more: `${f(risk)} away`, tone: 'down' },
    ...s.takeProfits.map((tp, i): CardRow => ({ label: `Take profit ${i + 1}`, value: f(tp), more: `${(Math.abs(tp - s.entryPrice) / risk).toFixed(1)}R`, tone: 'up' })),
    { label: 'Risk : reward', value: `1 : ${s.riskReward.toFixed(1)}` }, ...(s.confidence ? [{ label: 'Confidence', value: `${s.confidence} / 100` }] : [])];
}

/** The words of an alert, as a short title, a plain-text body and an HTML body for email. Text only comes from numbers and fixed phrases. */
export function formatAlert(ev: AlertEvent, demo = false, chart = true, link?: string): Message {
  const f = (n: number) => n.toFixed(ev.signal.digits ?? 2);
  const s = ev.signal, long = s.direction === 'long', arrow = long ? '▲' : '▼', side = long ? 'BUY' : 'SELL';
  const tps = s.takeProfits.map(f).join(' / '), r = resultR(s), prefix = demo ? 'Demo · ' : '';
  let title: string, line: string;
  switch (ev.kind) {
    case 'created': title = `${arrow} ${side} ${s.symbol} ${f(s.entryPrice)}`; line = `SL ${f(s.stopLoss)} · TP ${tps} · RR 1:${s.riskReward.toFixed(1)} · ${s.confidence}%`; break;
    case 'triggered': title = `⚡ Entry reached: ${side} ${s.symbol} ${f(s.entryPrice)}`; line = `SL ${f(s.stopLoss)} · TP ${tps}`; break;
    case 'hit_tp': title = `✔ Target hit: ${side} ${s.symbol}`; line = `+${s.riskReward.toFixed(1)}R · TP1 ${f(s.takeProfits[0]!)} reached. ${adviceAfterTarget(s)}`; break;
    case 'hit_sl': title = `✖ Stop hit: ${side} ${s.symbol}`; line = `${r.toFixed(1)}R · entry ${f(s.entryPrice)} → SL ${f(s.stopLoss)}`; break;
    default: title = `⌛ Expired: ${side} ${s.symbol} ${f(s.entryPrice)}`; line = 'The setup was not entered in time.'; break;
  }
  const text = `${prefix}${line}\n${new Date(s.time).toISOString().slice(0, 16).replace('T', ' ')} UTC · AI analysis, not financial advice. Trading can lose money.`;
  const tone = ev.kind === 'hit_tp' ? 'up' : ev.kind === 'hit_sl' ? 'down' : ev.kind === 'expired' ? 'plain' : long ? 'up' : 'down';
  const html = cardHtml({ title: prefix + title, tone, rows: [...setupRows(s), { label: 'Valid until', value: `${hhmm(s.expiresAt)} UTC` }], chart, line, ...(link ? { link: { text: 'Open the chart', url: link } } : {}) });
  return { title: prefix + title, text, html, tag: `bwenge-${s.id}` };
}
