import type { GroupStats, Metrics, Trade } from './types.js';

export const MIN_RELIABLE_TRADES = 30;

/** 95% Wilson score interval for a win rate: honest about how wide the uncertainty is with few trades. */
export function wilson(wins: number, n: number, z = 1.96): [number, number] {
  if (n === 0) return [0, 0]; const p = wins / n, d = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / d, half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

export function groupStats(trades: Trade[]): GroupStats {
  const wins = trades.filter((t) => t.r > 0).length, totalR = trades.reduce((a, t) => a + t.r, 0);
  return { trades: trades.length, wins, winRate: trades.length ? wins / trades.length : 0, avgR: trades.length ? totalR / trades.length : 0, totalR, reliable: trades.length >= MIN_RELIABLE_TRADES };
}

/** Everything the report needs, from CLOSED trades only (open-at-end trades are left out). */
export function computeMetrics(all: Trade[], startEquity: number): Metrics {
  const trades = all.filter((t) => t.outcome !== 'open_at_end'); const g = groupStats(trades);
  const wins = trades.filter((t) => t.r > 0), losses = trades.filter((t) => t.r <= 0);
  const sumPos = wins.reduce((a, t) => a + t.r, 0), sumNeg = losses.reduce((a, t) => a + t.r, 0);
  let cum = 0, peak = 0, ddR = 0, eq = startEquity, eqPeak = startEquity, ddPct = 0, streak = 0, maxStreak = 0;
  for (const t of trades) {
    cum += t.r; peak = Math.max(peak, cum); ddR = Math.max(ddR, peak - cum);
    eq = t.equityAfter; eqPeak = Math.max(eqPeak, eq); ddPct = Math.max(ddPct, eqPeak > 0 ? ((eqPeak - eq) / eqPeak) * 100 : 0);
    if (t.r <= 0) { streak++; maxStreak = Math.max(maxStreak, streak); } else streak = 0;
  }
  const endEquity = trades.length ? trades[trades.length - 1]!.equityAfter : startEquity;
  return {
    ...g, losses: losses.length, winRateCI: wilson(g.wins, g.trades), expectancyR: g.avgR,
    avgWinR: wins.length ? sumPos / wins.length : 0, avgLossR: losses.length ? sumNeg / losses.length : 0, profitFactor: sumNeg < 0 ? sumPos / -sumNeg : null,
    bestR: trades.length ? Math.max(...trades.map((t) => t.r)) : 0, worstR: trades.length ? Math.min(...trades.map((t) => t.r)) : 0,
    maxDrawdownR: ddR, maxDrawdownPct: ddPct, maxConsecutiveLosses: maxStreak, avgBarsHeld: trades.length ? trades.reduce((a, t) => a + t.barsHeld, 0) / trades.length : 0,
    netPnl: endEquity - startEquity, returnPct: startEquity > 0 ? ((endEquity - startEquity) / startEquity) * 100 : 0, startEquity, endEquity,
    warning: g.trades === 0 ? 'No trades: nothing to judge.' : g.trades < MIN_RELIABLE_TRADES ? `Only ${g.trades} trades (fewer than ${MIN_RELIABLE_TRADES}): these results are unreliable, do not trust them.` : null,
  };
}

export function groupBy(trades: Trade[], key: (t: Trade) => string[]): Record<string, GroupStats> {
  const m = new Map<string, Trade[]>();
  for (const t of trades) if (t.outcome !== 'open_at_end') for (const k of key(t)) { const a = m.get(k); if (a) a.push(t); else m.set(k, [t]); }
  return Object.fromEntries([...m.entries()].sort((a, b) => b[1].length - a[1].length).map(([k, v]) => [k, groupStats(v)]));
}
