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
  out.push('', 'Assumptions', ...r.assumptions.notes.map((n) => `  - ${n}`), `  - spread ${r.assumptions.costs.spread}, slippage ${r.assumptions.costs.slippage} (price units), target ${r.assumptions.exit.target}, trades closed after ${r.assumptions.exit.maxBarsOpen} candles`);
  out.push('', 'Past results do not predict future results. Signals are analysis, not financial advice. Losses can happen.');
  return out.join('\n');
}
