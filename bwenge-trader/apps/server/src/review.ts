import { resultR, type Signal } from '@bwenge/engine';
import type { RunState } from '@bwenge/core';
import type { PaperOrder } from './paper.js';
import type { RunRecord } from './runlog.js';
import type { CalEvent } from './news.js';
import type { Brief } from './brief.js';
import type { Edge } from './edge.js';

export interface Review { day: string; at: number; text: string; facts: string; /** Prices in the text that are not in the facts. */ unverified: string[] }
export const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);
/** The review is written at 22:05 UTC on weekdays: an hour after New York closes and after gold closes on Fridays. */
export function isReviewTime(t: number): boolean { const d = new Date(t), wd = d.getUTCDay(); return wd >= 1 && wd <= 5 && d.getUTCHours() * 60 + d.getUTCMinutes() >= 22 * 60 + 5; }

/**
 * The review without a large model, written by code: the small one tells a day wrong ("the market was closed" about a day without signals).
 * It repeats the facts in order and draws only the conclusions the numbers allow.
 */
export function reviewByRules(facts: string): string {
  const l = facts.split('\n'), get = (s: string) => l.find((x) => x.startsWith(s)), sig = get('Engine signals today:') ?? '', paper = l.filter((x) => x.startsWith('Paper trades closed today')), week = get('Week so far:'), ev = get('Big US events today:') ?? 'No big US events today.', edge = l.find((x) => /EDGE TABLE/.test(x)) ?? '', n = Number(/Engine signals today: (\d+)/.exec(sig)?.[1] ?? 0), hit = Number(/Target hit (\d+)/.exec(sig)?.[1] ?? 0), lost = Number(/stopped (\d+)/.exec(sig)?.[1] ?? 0), net = /Net result of the finished ones: (-?[\d.]+)R/.exec(sig)?.[1], ai = Number(/errors (\d+)/.exec(get('AI runs today:') ?? '')?.[1] ?? 0), traded = paper.filter((x) => !/: 0\.$/.test(x)), done = hit + lost;
  return [`What happened: ${n ? sig.replace('Engine signals today:', 'Signals:') : 'No signal qualified.'} ${ev}${week ? ` ${week}` : ''}`,
    `What worked: ${hit ? `${hit} ${hit === 1 ? 'signal' : 'signals'} reached the target.` : 'No signal reached its target.'}${traded.length ? ` ${traded.join(' ')}` : ''}`,
    `What did not: ${lost ? `${lost} ${lost === 1 ? 'signal was' : 'signals were'} stopped.` : 'No signal was stopped.'}${ai ? ` The AI failed ${ai} ${ai === 1 ? 'time' : 'times'}.` : ''}`,
    `Suggestions: ${done && net ? `${done} finished ${done === 1 ? 'signal' : 'signals'} in one day, ${net}R in all, ${done === 1 ? 'is' : 'are'} too few to change anything.` : 'Nothing to change after a day without a finished signal.'}${/No setup has a proven edge yet/.test(edge) ? ' No setup has a proven edge yet, so consider staying on paper.' : ''}`].join('\n');
}

export interface FactsInput { day: string; run?: RunState; orders: PaperOrder[]; runs: RunRecord[]; events: CalEvent[]; brief?: Brief; edge?: Edge }
const r2 = (n: number) => (Math.round(n * 100) / 100).toFixed(2);
/** Everything that happened on one day, as plain facts (no opinions). The reviewer may only use these. */
export function collectFacts(i: FactsInput): string {
  const inDay = (t: number) => dayOf(t) === i.day, lines: string[] = [`DAY ${i.day} (UTC)`];
  const sigs: Signal[] = (i.run?.log ?? []).map((l) => l.signal).filter((s) => inDay(s.time));
  const by = (st: string) => sigs.filter((s) => s.status === st).length;
  lines.push(sigs.length ? `Engine signals today: ${sigs.length} (${sigs.filter((s) => s.direction === 'long').length} buy, ${sigs.filter((s) => s.direction === 'short').length} sell). Target hit ${by('hit_tp')}, stopped ${by('hit_sl')}, expired ${by('expired')}, still open ${by('pending') + by('triggered')}. Net result of the finished ones: ${r2(sigs.reduce((a, s) => a + resultR(s), 0))}R.` : 'Engine signals today: none.');
  for (const src of ['ai', 'engine'] as const) { const done = i.orders.filter((o) => o.source === src && o.status === 'closed' && o.closedAt && inDay(o.closedAt) && (o.outcome === 'tp' || o.outcome === 'sl')); lines.push(`Paper trades closed today (${src === 'ai' ? 'AI agent' : 'rules engine'}): ${done.length}${done.length ? `, ${done.filter((o) => (o.rNet ?? 0) > 0).length} won, net ${r2(done.reduce((a, o) => a + (o.rNet ?? 0), 0))}R` : ''}.`); }
  const runs = i.runs.filter((r) => inDay(r.at)), plans = runs.filter((r) => r.plan).length, rejected = runs.filter((r) => r.steps.includes('Plan rejected by risk rules')).length, errors = runs.filter((r) => r.error).length;
  lines.push(`AI runs today: ${runs.length} (agent ${runs.filter((r) => r.kind === 'agent').length}, chat ${runs.filter((r) => r.kind === 'chat').length}, analyse ${runs.filter((r) => r.kind === 'analyse').length}). Plans accepted ${plans}, plans rejected by the risk rules ${rejected}, errors ${errors}.`);
  const ev = i.events.filter((e) => e.country === 'USD' && e.impact === 'high' && inDay(e.time)); lines.push(ev.length ? `Big US events today: ${ev.map((e) => `${new Date(e.time).toISOString().slice(11, 16)} ${e.title}`).join('; ')}.` : 'No big US events today.');
  if (i.brief) lines.push(`Week so far: opened ${i.brief.weekOpen ?? 'n/a'}${i.brief.gap !== null ? ` (gap ${i.brief.gap >= 0 ? '+' : ''}${i.brief.gap})` : ''}, range ${i.brief.rangeSoFar ? `${i.brief.rangeSoFar.low}-${i.brief.rangeSoFar.high}` : 'n/a'}, price ${i.brief.price ?? 'n/a'}.`);
  if (i.edge) lines.push(i.edge.text.split('\n').slice(0, 3).join(' '));
  return lines.join('\n');
}
