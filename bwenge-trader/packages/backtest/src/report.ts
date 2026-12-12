import type { BacktestResult, GroupStats } from './types.js';

const pct = (x: number) => `${(x * 100).toFixed(1)}%`, r2 = (x: number) => x.toFixed(2);
const day = (t: number) => new Date(t).toISOString().slice(0, 10);

function table(title: string, rows: Record<string, GroupStats>, limit = 20): string[] {
  const keys = Object.keys(rows).slice(0, limit); if (!keys.length) return [];
  const w = Math.max(...keys.map((k) => k.length), 8);
  return ['', title, `  ${'name'.padEnd(w)}  trades  win%   avgR  totalR  ${' '}`, ...keys.map((k) => { const g = rows[k]!; return `  ${k.padEnd(w)}  ${String(g.trades).padStart(6)}  ${pct(g.winRate).padStart(5)}  ${r2(g.avgR).padStart(5)}  ${r2(g.totalR).padStart(6)}  ${g.reliable ? '' : '(too few)'}`; })];
}

/** The text report: the warning comes first when the sample is small, then the numbers, then the breakdowns and the assumptions. */
export function formatReport(r: BacktestResult): string {
  const m = r.metrics; const out: string[] = [];
  out.push(`BACKTEST ${r.symbol}  entry ${r.entryTimeframe}, bias ${r.biasTimeframe}  ${day(r.from)} to ${day(r.to)}  (${r.candlesTested} candles tested)`);
  if (m.warning) out.push('', `!! ${m.warning}`);
  out.push('', `Trades        ${m.trades}   (wins ${m.wins}, losses ${m.losses})${r.openAtEnd ? `   [${r.openAtEnd} still open at the end, not counted]` : ''}${r.skipped.gappedPastLevels ? `   [${r.skipped.gappedPastLevels} skipped: opened past the levels]` : ''}`);
  out.push(`Win rate      ${pct(m.winRate)}   (95% range ${pct(m.winRateCI[0])} to ${pct(m.winRateCI[1])})`);
  out.push(`Average R     ${r2(m.avgR)}   (average win ${r2(m.avgWinR)}R, average loss ${r2(m.avgLossR)}R)`);
  out.push(`Profit factor ${m.profitFactor === null ? 'n/a (no losing trades)' : r2(m.profitFactor)}`);
  out.push(`Total R       ${r2(m.totalR)}   best ${r2(m.bestR)}R, worst ${r2(m.worstR)}R`);
  out.push(`Max drawdown  ${r2(m.maxDrawdownR)}R   /  ${r2(m.maxDrawdownPct)}% of the account`);
  out.push(`Longest losing streak ${m.maxConsecutiveLosses}   average trade length ${m.avgBarsHeld.toFixed(1)} candles`);
  out.push(`Account       ${m.startEquity.toFixed(0)} to ${m.endEquity.toFixed(0)}   (${m.returnPct >= 0 ? '+' : ''}${r2(m.returnPct)}%, risk ${r.assumptions.account.riskPercent}% per trade)`);
  out.push(...table('By direction', r.byDirection), ...table('By session', r.bySession), ...table('By detector / ingredient (a trade counts under each tag it had)', r.byDetector));
  out.push('', 'Assumptions', ...r.assumptions.notes.map((n) => `  - ${n}`), `  - spread ${r.assumptions.costs.spread}, slippage ${r.assumptions.costs.slippage} (price units), exit ${r.assumptions.exit.target === 'managed' ? `managed (${Math.round(r.assumptions.exit.partialPct * 100)}% at TP1, stop to entry, rest to TP2)` : `all out at ${r.assumptions.exit.target.toUpperCase()}`}, trades closed after ${r.assumptions.exit.maxBarsOpen} candles`);
  out.push('', 'Past results do not predict future results. Signals are analysis, not financial advice. Losses can happen.');
  return out.join('\n');
}

const row = (label: string, r: BacktestResult) => { const m = r.metrics; return `  ${label.padEnd(26)} ${String(m.trades).padStart(6)}  ${pct(m.winRate).padStart(6)}  ${r2(m.avgR).padStart(6)}  ${r2(m.totalR).padStart(7)}  ${r2(m.maxDrawdownR).padStart(6)}R  ${(m.profitFactor === null ? 'n/a' : r2(m.profitFactor)).padStart(6)}  ${m.reliable ? '' : 'too few'}`; };
const head = '  ' + 'name'.padEnd(26) + ' trades    win%    avgR   totalR   maxDD      PF';

/** Several ways of managing the same trades, side by side. */
export function formatComparison(rows: Array<{ label: string; result: BacktestResult }>): string {
  const best = [...rows].sort((a, b) => b.result.metrics.totalR - a.result.metrics.totalR)[0];
  return ['HOW THE TRADES ARE MANAGED (same signals, same costs)', head, ...rows.map((x) => row(x.label, x.result)), '', best ? `Highest total R: ${best.label}. Prefer the one that is also steady (a small drawdown), not only the biggest.` : ''].join('\n');
}

/** In-sample against out-of-sample: the later part of history was NOT used to look at the rules, so it is the honest test. */
export function formatSplit(inSample: BacktestResult, outSample: BacktestResult, cutIso: string): string {
  const a = inSample.metrics, b = outSample.metrics;
  const verdict = b.trades < 30 ? 'Too few out-of-sample trades to judge. Use more history.' : b.avgR <= 0 ? 'The later period LOSES money. Do not trust these rules yet.' : b.avgR < a.avgR * 0.5 ? 'The later period is much weaker than the earlier one: the rules may be over-fitted to the past.' : 'The later period holds up reasonably well. That is encouraging, not a promise.';
  return ['SPLIT TEST: earlier history against the later period (the honest test)', head, row(`before ${cutIso} (look)`, inSample), row(`after ${cutIso} (test)`, outSample), '', verdict].join('\n');
}
