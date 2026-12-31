import { TF_MS, type Candle, type Timeframe } from '@bwenge/engine';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { candlesOf, costOf, CUT, readRows } from './entryLab.js';
import { ABOVE, BREAK, twoWays } from './marketFacts.js';
import { pack } from './stopLab.js';

/**
 * Plays the two-sided break of the chart's own candles through years of 5-minute prices: `node dist/break-lab.mjs <folder> [src/breaks.ts]`.
 * The stop and the target are picked on the years before 2025. The time since is played once, with that pick. Both with spread and slippage.
 */
export interface BreakTrade { symbol: string; t: number; /** Result for each 1 at risk, after costs. */ r: number }
export const TRIED = { stop: [1.5, 2, 3], pays: [1, 2, 3], charts: ['M5', 'M15', 'H1'] as Timeframe[] };
/** Every pick on one chart at once: the levels are the same for all of them. A candle that holds both the stop and the target counts as the stop. */
export function playBreaks(symbol: string, m5: Candle[], chart: Timeframe, cost: (p: number) => number, picks: Array<{ stop: number; pays: number }>): BreakTrade[][] {
  const ms = TF_MS[chart], big = ABOVE[chart]!, c = pack(m5, ms), h = pack(m5, TF_MS[big]);
  return picks.map((pick) => {
    const out: BreakTrade[] = []; let j = 0; for (let i = BREAK.look; i < c.length - 1;) {
      const now = c[i - 1]!.time + ms; while (j < h.length && h[j]!.time + TF_MS[big] <= now) j++;
      const w = twoWays(chart, c.slice(i - BREAK.look, i), h.slice(Math.max(0, j - 100), j), c[i - 1]!.close, now, 0, pick); if (!w) { i++; continue; }
      let k = i, s = 0; for (; k < c.length - 1 && c[k]!.time < w.until; k++) { s = c[k]!.close > w.up.trigger ? 1 : c[k]!.close < w.down.trigger ? -1 : 0; if (s) break; } if (!s) { i = Math.max(k, i + 1); continue; }
      const x = s > 0 ? w.up : w.down, at = c[k + 1]!.open, risk = s * (at - x.stop); if (!(risk > 0)) { i = k + 1; continue; } const target = x.target; let end: number | null = null, n = k + 1;
      if (s * (target - at) <= 0) { i = k + 1; continue; }
      for (; n < c.length && n <= k + BREAK.hold; n++) { const b = c[n]!; if (s > 0 ? b.low <= x.stop : b.high >= x.stop) { end = s > 0 ? Math.min(x.stop, b.open) : Math.max(x.stop, b.open); break; } if (s > 0 ? b.high >= target : b.low <= target) { end = target; break; } }
      if (end === null) { if (n >= c.length) break; end = c[n - 1]!.close; } out.push({ symbol, t: c[k + 1]!.time, r: (s * (end - at) - 2 * cost(at)) / risk }); i = Math.max(n, k + 1);
    } return out;
  });
}
/** The average, and half the width of the range the true one is in, 95 times in 100. Trades of one week count as one event. */
export function sureOf(a: BreakTrade[]): { n: number; r: number; give: number } {
  if (!a.length) return { n: 0, r: 0, give: 0 }; const r = a.reduce((s, x) => s + x.r, 0) / a.length, g = new Map<number, number>(); for (const x of a) { const w = Math.floor(x.t / 604_800_000); g.set(w, (g.get(w) ?? 0) + x.r - r); } return { n: a.length, r, give: (1.96 * Math.sqrt([...g.values()].reduce((s, v) => s + v * v, 0))) / a.length };
}
const r3 = (n: number) => Math.round(n * 1000) / 1000;
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2]!, ids = ['XAUUSD', 'EURUSD', 'GBPUSD', 'BTCUSD', 'ETHUSD', 'SOLUSD'].filter((x) => existsSync(join(dir, `${x}-M5.json.gz`))), picks = TRIED.stop.flatMap((stop) => TRIED.pays.map((pays) => ({ stop, pays })));
  const data = ids.map((id) => { const m = candlesOf(id, readRows(join(dir, `${id}-M5.json.gz`))); return { id, m, cost: costOf(id, m.at(-1)!.close) }; }), before = data.map((d) => ({ ...d, m: d.m.filter((x) => x.time < CUT) })), since = data.map((d) => ({ ...d, m: d.m.filter((x) => x.time >= CUT) }));
  const old = picks.map(() => [] as BreakTrade[]); for (const d of before) for (const chart of TRIED.charts) playBreaks(d.id, d.m, chart, d.cost, picks).forEach((t, k) => { for (const x of t) old[k]!.push(x); });
  /* every market and chart together picks one rule */ const score = old.map(sureOf); score.forEach((s, k) => console.log('before 2025', JSON.stringify(picks[k]), s.n, s.r.toFixed(3), '±', s.give.toFixed(3))); const best = picks[score.reduce((b, s, k) => (s.r > score[b]!.r ? k : b), 0)]!; console.log('picked', JSON.stringify(best));
  const results: Record<string, Record<string, { n: number; r: number; give: number }>> = {}; for (const chart of TRIED.charts) { results[chart] = {}; for (const d of since) { const s = sureOf(playBreaks(d.id, d.m, chart, d.cost, [best])[0]!); results[chart]![d.id] = { n: s.n, r: r3(s.r), give: r3(s.give) }; console.log('since 2025', chart, d.id, s.n, s.r.toFixed(3), '±', s.give.toFixed(3)); } }
  if (process.argv[3]) writeFileSync(process.argv[3], `/** How breaks on the chart's own candles did since 2025, written by breakLab.ts on ${new Date().toISOString().slice(0, 10)}. Never typed by hand. */\nexport const BREAKS = ${JSON.stringify({ ...best, results })};\n`);
}
