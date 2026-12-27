import { adviceAfterTarget } from '@bwenge/core';
import { resultR } from '@bwenge/engine';
import { cardHtml, cardText, type CardMail, type CardRow, type Step } from './card.js';
import type { AlertEvent } from './events.js';
import type { Setup } from './snapshot.js';

export interface Message { title: string; text: string; html: string; /** The email's own subject and plain text. */ subject: string; plain: string; /** Same tag replaces the earlier notification for the same signal. */ tag: string }
const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16);

/** A trade as a ladder: where to get in, where it is wrong, where to take profit. */
export function setupSteps(s: Setup): Step[] {
  const f = (n: number) => n.toFixed(s.digits ?? 2), risk = Math.abs(s.entryPrice - s.stopLoss) || 1;
  return [{ label: 'Entry', price: s.entryPrice, text: f(s.entryPrice) }, { label: 'Stop', price: s.stopLoss, text: f(s.stopLoss), more: `${f(risk)} away`, tone: 'down' },
    ...s.takeProfits.map((tp, i): Step => ({ label: s.takeProfits.length > 1 ? `Target ${i + 1}` : 'Target', price: tp, text: f(tp), more: `${(Math.abs(tp - s.entryPrice) / risk).toFixed(1)}R`, tone: 'up' }))];
}
export const setupRows = (s: Setup): CardRow[] => [{ label: 'Risk to reward', value: `1 to ${s.riskReward.toFixed(1)}` }, ...(s.confidence ? [{ label: 'Signs in agreement', value: `${s.confidence} of 100` }] : [])];
/** "Buy Gold, XAUUSD". */
export const sideOf = (s: Setup, name?: string) => `${s.direction === 'long' ? 'Buy' : 'Sell'} ${name && name !== s.symbol ? `${name}, ` : ''}${s.symbol}`;

/** The words of an alert, as a short title, a plain-text body and an HTML body for email. Text only comes from numbers and fixed phrases. */
export function formatAlert(ev: AlertEvent, demo = false, chart = true, link?: string, name?: string): Message {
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
  const tone = ev.kind === 'hit_tp' ? 'up' : ev.kind === 'hit_sl' ? 'down' : ev.kind === 'expired' ? 'plain' : long ? 'up' : 'down', over = ev.kind === 'hit_tp' || ev.kind === 'hit_sl';
  const head = { created: long ? 'Buy' : 'Sell', triggered: 'Entry reached', hit_tp: 'Target hit', hit_sl: 'Stop hit', expired: 'Expired' }[ev.kind as string] ?? 'Expired', size = ev.kind === 'hit_tp' ? `+${s.riskReward.toFixed(1)}R` : ev.kind === 'hit_sl' ? `${r.toFixed(1)}R`.replace('-', '\u2212') : ev.kind === 'created' ? f(s.entryPrice) : undefined;
  const card: CardMail = { title: prefix + head, tone, sub: ev.kind === 'created' ? `${name && name !== s.symbol ? `${name}, ` : ''}${s.symbol}` : sideOf(s, name), ...(size ? { big: size } : {}), ladder: setupSteps(s), rows: [...setupRows(s), ...(over || ev.kind === 'expired' ? [] : [{ label: 'Valid until', value: `${hhmm(s.expiresAt)} UTC` }])], chart, ...(ev.kind === 'hit_tp' ? { words: adviceAfterTarget(s) } : ev.kind === 'expired' ? { words: line } : {}), ...(link ? { link: { text: 'Open the chart', url: link } } : {}) };
  return { title: prefix + title, text, html: cardHtml(card), subject: `${prefix}${head}${ev.kind === 'created' ? ` ${s.symbol} at ${f(s.entryPrice)}` : `: ${side} ${s.symbol}`}${over ? ` ${size}` : ''}`, plain: cardText(card), tag: `bwenge-${s.id}` };
}
