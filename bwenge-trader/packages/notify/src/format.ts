import { adviceAfterTarget } from '@bwenge/core';
import { resultR } from '@bwenge/engine';
import type { AlertEvent } from './events.js';

export interface Message { title: string; text: string; html: string; /** Same tag replaces the earlier notification for the same signal. */ tag: string }
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16);

/** The words of an alert, as a short title, a plain-text body and an HTML body for email. Text only comes from numbers and fixed phrases. */
export function formatAlert(ev: AlertEvent, demo = false): Message {
  const f = (n: number) => n.toFixed(ev.signal.digits ?? 2);
  const s = ev.signal, long = s.direction === 'long', arrow = long ? '▲' : '▼', side = long ? 'BUY' : 'SELL', risk = Math.abs(s.entryPrice - s.stopLoss);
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
  const colour = long ? '#22c59a' : '#f05252';
  const html = `<div style="font-family:system-ui,Segoe UI,Arial,sans-serif;background:#0b0e13;color:#e8ecf2;padding:20px;border-radius:14px;max-width:560px">
<div style="font-size:20px;font-weight:800;color:${colour}">${esc(prefix + title)}</div>
<table style="width:100%;border-collapse:collapse;margin:14px 0;font-size:15px">
<tr><td style="padding:6px 0;color:#8b95a5">Entry</td><td style="text-align:right;font-weight:700">${f(s.entryPrice)}</td></tr>
<tr><td style="padding:6px 0;color:#f05252">Stop loss</td><td style="text-align:right;font-weight:700">${f(s.stopLoss)} <span style="color:#8b95a5;font-weight:400">(${f(risk)} away)</span></td></tr>
${s.takeProfits.map((tp, i) => `<tr><td style="padding:6px 0;color:#22c59a">Take profit ${i + 1}</td><td style="text-align:right;font-weight:700">${f(tp)} <span style="color:#8b95a5;font-weight:400">(${(Math.abs(tp - s.entryPrice) / risk).toFixed(1)}R)</span></td></tr>`).join('')}
<tr><td style="padding:6px 0;color:#8b95a5">Reward : risk</td><td style="text-align:right;font-weight:700">1 : ${s.riskReward.toFixed(1)}</td></tr>
<tr><td style="padding:6px 0;color:#8b95a5">Confidence</td><td style="text-align:right;font-weight:700">${s.confidence} / 100</td></tr>
<tr><td style="padding:6px 0;color:#8b95a5">Valid until</td><td style="text-align:right">${hhmm(s.expiresAt)} UTC</td></tr>
</table>
<img src="cid:chart" alt="Chart" style="width:100%;border-radius:10px;border:1px solid #232a36" />
<p style="font-size:12px;color:#8b95a5;margin:14px 0 0">${esc(line)}<br>AI analysis, not financial advice. Trading can lose money and any signal can be wrong.</p></div>`;
  return { title: prefix + title, text, html, tag: `bwenge-${s.id}` };
}
