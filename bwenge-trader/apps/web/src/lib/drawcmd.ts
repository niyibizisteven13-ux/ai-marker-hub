import type { Drawing } from '@bwenge/engine';
import type { AiMark } from '@bwenge/core';

/** What a typed drawing command turns into: marks to add, a clear, or a polite refusal. Handled in the browser, so it is instant and costs no credits. */
export type DrawCmd = { kind: 'add'; marks: AiMark[]; reply: string } | { kind: 'clear'; reply: string } | { kind: 'refuse'; reply: string };

const NUM = String.raw`(?<![\w.])(\d[\d,]*(?:\.\d+)?)(?!\w)`;
const num = (s: string) => Number(s.replace(/,/g, ''));
const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const VERB = /^(?:please |pls |kindly |can you |could you |would you |go and )?(?:draw|add|put|mark|plot|place|set|create|show|make|drop)\b/;
const LABELS: Array<[RegExp, string]> = [[/\bsupport\b/, 'Support'], [/\bresistance\b/, 'Resistance'], [/\bentry\b/, 'Entry'], [/\bstop(?: ?loss)?\b|\bsl\b/, 'Stop'], [/\btake ?profit\b|\btarget\b|\btp\b/, 'Target']];

/**
 * Understands the plain drawing commands people type ("draw a line at 48,000", "zone from 47,500 to 47,800", "trend line from 47000 to 48000 over 50 bars",
 * "fib from 46000 to 48500", "clear all drawings") so they appear at once. Anything else (a question, a request for analysis) returns null and goes to the agent.
 * A price more than 30% away from the current price is refused, not drawn.
 */
export function parseDrawCommand(raw: string, price: number | null): DrawCmd | null {
  const t = raw.trim().toLowerCase().replace(/[?!]+$/g, '').replace(/\s+/g, ' ').replace(/\.$/, ''); if (!t || !price) return null;
  if (/^(?:please |pls )?(?:clear|remove|delete|erase|wipe|reset)(?: (?:all|every|my|the|ai))*(?: (?:lines|drawings|zones|marks|levels|everything|chart|layer))?$/.test(t)) return { kind: 'clear', reply: 'Cleared the drawings.' };
  // Only a drawing is done here. An address, an alert or a second wish goes to the AI, which reads all of it.
  if (/@|https?:|www\.|\b(?:alerts?|notify|e-?mail|remind|tell me|let me know|signals?|when|if|plan|explain|why)\b/.test(t)) return null;
  const short = t.split(' ').length <= 9; if (!VERB.test(t) && !(short && /^(?:a |the )?(?:line|level|zone|trend ?line|fib\w*)\b/.test(t))) return null;
  const far = (n: number) => !(n > 0) || Math.abs(n - price) / price > 0.3, fmt = (n: number) => money(n);
  const refuse = (n: number): DrawCmd => ({ kind: 'refuse', reply: `${fmt(n)} is far from the current price (${fmt(price)}). Give me a level within about 30% of it.` });

  let m = new RegExp(String.raw`\bfib\w*\b.*?\b(?:from|between)\s+${NUM}\s*(?:to|and|->|-)\s*${NUM}`).exec(t);
  if (m) { const a = num(m[1]!), b = num(m[2]!); const bad = [a, b].find(far); if (bad !== undefined) return refuse(bad); if (Math.abs(a - b) / price < 0.0005) return { kind: 'refuse', reply: 'The two prices are too close for a Fibonacci. Give me the start and end of a real move.' }; return { kind: 'add', marks: [{ kind: 'fib', fromBars: 60, fromPrice: a, toBars: 3, toPrice: b, label: '' }], reply: `Drew a Fibonacci from ${fmt(a)} to ${fmt(b)}.` }; }

  m = new RegExp(String.raw`\btrend ?line\b.*?\bfrom\s+${NUM}\s*(?:to|and|->|-)\s*${NUM}(?:\s+(?:over|across|in|for)\s+(?:the last\s+)?(\d+)\s*(?:bars?|candles?))?`).exec(t);
  if (m) { const a = num(m[1]!), b = num(m[2]!), bars = Math.min(400, Math.max(5, Number(m[3] ?? 40))); const bad = [a, b].find(far); if (bad !== undefined) return refuse(bad); return { kind: 'add', marks: [{ kind: 'trend', fromBars: bars, fromPrice: a, toBars: 2, toPrice: b, extend: true, label: '' }], reply: `Drew a trend line from ${fmt(a)} to ${fmt(b)} over ${bars} candles.` }; }

  m = new RegExp(String.raw`\b(?:zone|box|rectangle|area|block)\b.*?\b(?:from|between)\s+${NUM}\s*(?:to|and|->|-)\s*${NUM}`).exec(t);
  if (m) { const a = num(m[1]!), b = num(m[2]!), lo = Math.min(a, b), hi = Math.max(a, b); const bad = [lo, hi].find(far); if (bad !== undefined) return refuse(bad); if (hi === lo) return { kind: 'refuse', reply: 'A zone needs two different prices.' }; const label = LABELS.find(([re]) => re.test(t))?.[1] ?? ''; return { kind: 'add', marks: [{ kind: 'zone', low: lo, high: hi, label }], reply: `Drew a zone from ${fmt(lo)} to ${fmt(hi)}.` }; }

  if (/\b(?:line|lines|level|levels|support|resistance|entry|stop|sl|target|tp|take ?profit)\b/.test(t)) {
    const rest = t.replace(/\b\d+\s*(?:bars?|candles?|pips?|%)\b/g, ' '); const prices = [...rest.matchAll(new RegExp(NUM, 'g'))].map((x) => num(x[1]!)).filter((n) => n >= 1);
    if (prices.length === 0) return null; const bad = prices.find(far); if (bad !== undefined) return refuse(bad);
    const uniq = [...new Set(prices)].slice(0, 6), label = LABELS.find(([re]) => re.test(t))?.[1] ?? '';
    return { kind: 'add', marks: uniq.map((p) => ({ kind: 'level' as const, price: p, label })), reply: uniq.length === 1 ? `Drew ${label ? `${label.toLowerCase()} ` : 'a line '}at ${fmt(uniq[0]!)}.` : `Drew ${uniq.length} lines at ${uniq.map(fmt).join(', ')}.` };
  }
  return null;
}

const sig = (d: Drawing) => (d.type === 'line' ? `l${d.price}` : d.type === 'zone' ? `z${d.low}-${d.high}` : d.type === 'trend' ? `t${d.p1}-${d.p2}` : d.type === 'fib' ? `f${d.p1}-${d.p2}` : d.type === 'vline' ? `v${d.time}` : d.type === 'note' ? `n${d.price}${d.text}` : `x${d.id}`);
/** New drawings join the ones already on the chart (so they stay), without doubles, newest kept, at most `max`. */
export function mergeDrawings(old: Drawing[], add: Drawing[], max = 40): Drawing[] {
  const seen = new Set(add.map(sig)), kept = old.filter((d) => !seen.has(sig(d))); return [...kept, ...add].slice(-max);
}
