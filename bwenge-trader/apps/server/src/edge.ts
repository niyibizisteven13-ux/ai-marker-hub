import type { GroupStats } from '@bwenge/backtest';
import type { BtSummary } from './backtester.js';

export interface EdgeItem { key: string; label: string; trades: number; winRate: number; avgR: number; reliable: boolean; verdict: 'good' | 'weak' | 'neutral' | 'unproven' }
export interface Edge { builtAt: number; days: number; trades: number; items: EdgeItem[]; text: string }
const NAME: Record<string, string> = { zones: 'Zones', swift: 'Swift', buy: 'buy', sell: 'sell' };
const label = (key: string) => key.split('|').map((p) => NAME[p] ?? (p ? p[0]!.toUpperCase() + p.slice(1) : p)).join(' · ');

/** What the numbers say worked, from the last backtest: only buckets with 30 or more trades are judged; the rest stay "unproven". This is measurement, not prediction. */
export function buildEdge(s: BtSummary, now: number): Edge {
  const items: EdgeItem[] = Object.entries(s.byBucket).map(([key, g]: [string, GroupStats]) => ({ key, label: label(key), trades: g.trades, winRate: g.winRate, avgR: g.avgR, reliable: g.reliable, verdict: !g.reliable ? 'unproven' as const : g.avgR >= 0.1 ? 'good' as const : g.avgR <= -0.1 ? 'weak' as const : 'neutral' as const }))
    .filter((i) => i.trades >= 5).sort((a, b) => b.avgR - a.avgR);
  const line = (i: EdgeItem) => `${i.label}: ${i.trades} trades, win ${(i.winRate * 100).toFixed(0)}%, avg ${i.avgR >= 0 ? '+' : ''}${i.avgR.toFixed(2)}R`;
  const good = items.filter((i) => i.verdict === 'good'), weak = items.filter((i) => i.verdict === 'weak').reverse();
  const text = [`EDGE TABLE (last ${s.params.days} days, ${s.metrics.trades} trades, costs included):`, good.length ? `Worked (30+ trades): ${good.slice(0, 5).map(line).join(' | ')}` : 'No setup has a proven edge yet.', weak.length ? `Lost money (30+ trades): ${weak.slice(0, 5).map(line).join(' | ')}` : '', `${items.filter((i) => i.verdict === 'unproven').length} buckets have too few trades to judge.`].filter(Boolean).join('\n');
  return { builtAt: now, days: s.params.days, trades: s.metrics.trades, items, text };
}
