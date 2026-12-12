#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseCsv, buildAllTimeframes, generateSyntheticGold, dropClosedMarket } from '@bwenge/data';
import type { NewsEvent, Timeframe } from '@bwenge/engine';
import { TF_MS } from '@bwenge/engine';
import { runBacktest } from './backtest.js';
import { formatComparison, formatReport, formatSplit } from './report.js';

const HELP = `Bwenge backtester

Usage:
  pnpm backtest <candles.csv> [options]
  pnpm backtest --demo                 run on a SYNTHETIC chart (smoke test only, not real data)

Options:
  --tf M5|M15|H1      timeframe of the file (default: detected from the spacing)
  --entry M15         timeframe signals are made on (default M15)     --bias H1   bias timeframe (default H1)
  --from 2024-01-01   --to 2024-06-30   limit the tested period (history before --from is still used as context)
  --spread 0.30       spread in dollars per ounce (default 0.30)      --slippage 0.10   (default 0.10)
  --risk 1            percent of the account risked per trade (default 1)   --equity 10000
  --target tp1|tp2|managed   how trades are closed (default tp1). managed = take half at TP1, stop to entry, rest to TP2   --partial 0.5   share closed at TP1
  --max-bars 96       close a trade after N candles
  --compare           run tp1, tp2 and managed side by side
  --split 0.7         test the first 70% of history and, separately, the last 30% (the honest out-of-sample check)
  --offset 120        the file's clock minus UTC, in minutes (a broker on UTC+2 is 120)
  --news news.json    high-impact events: [{"time":"2024-03-08T13:30:00Z","title":"NFP","impact":"high"}]
  --json out.json     also write the full result (every trade) to a file
`;

function args(argv: string[]) {
  const o: Record<string, string | true> = {}; const pos: string[] = [];
  for (let i = 0; i < argv.length; i++) { const a = argv[i]!; if (a.startsWith('--')) { const k = a.slice(2); const n = argv[i + 1]; if (n === undefined || n.startsWith('--')) o[k] = true; else { o[k] = n; i++; } } else pos.push(a); }
  return { o, pos };
}
const num = (v: string | true | undefined, d: number) => (typeof v === 'string' && Number.isFinite(Number(v)) ? Number(v) : d);
const date = (v: string | true | undefined) => (typeof v === 'string' ? Date.parse(v.length <= 10 ? `${v}T00:00:00Z` : v) : undefined);

/** pnpm runs scripts from the package folder; INIT_CWD is where the person typed the command, so relative paths mean what they expect. */
const here = (p: string) => resolve(process.env.INIT_CWD ?? process.cwd(), p);

async function main() {
  const { o, pos } = args(process.argv.slice(2));
  if (o.help || (!pos[0] && !o.demo)) { console.log(HELP); return; }
  let base; let baseTf: Timeframe;
  if (o.demo) { base = generateSyntheticGold({ days: 120, seed: 11 }); baseTf = 'M5'; console.log('DEMO: synthetic data. The numbers below mean nothing about real markets.\n'); }
  else {
    const parsed = parseCsv(readFileSync(here(pos[0]!), 'utf8'), { utcOffsetMinutes: num(o.offset, 0) }); base = dropClosedMarket(parsed.candles); const r = parsed.report;
    console.error(`Read ${r.kept} candles (${r.skippedUnreadable} unreadable rows skipped, ${r.skippedDuplicate} duplicates, ${r.repairedOhlc} repaired, ${r.unexpectedGaps} unexpected gaps).`);
    baseTf = (typeof o.tf === 'string' ? o.tf.toUpperCase() : r.timeframe) as Timeframe;
    if (!baseTf || !(baseTf in TF_MS)) throw new Error('Could not tell the timeframe of this file. Pass --tf M5 (or M1, M15, H1).');
  }
  if (base.length < 500) throw new Error(`Only ${base.length} candles: too little to backtest.`);
  const entry = (typeof o.entry === 'string' ? o.entry.toUpperCase() : 'M15') as Timeframe, bias = (typeof o.bias === 'string' ? o.bias.toUpperCase() : 'H1') as Timeframe;
  const candles = buildAllTimeframes(base, baseTf);
  if (!candles[entry]) throw new Error(`Cannot build ${entry} candles from a ${baseTf} file.`);
  let news: NewsEvent[] = []; if (typeof o.news === 'string') news = (JSON.parse(readFileSync(here(o.news), 'utf8')) as Array<{ time: string | number; title: string; impact: NewsEvent['impact'] }>).map((e) => ({ ...e, time: typeof e.time === 'number' ? e.time : Date.parse(e.time) }));
  const t0 = Date.now(); type Target = 'tp1' | 'tp2' | 'managed';
  const target: Target = o.target === 'tp2' ? 'tp2' : o.target === 'managed' ? 'managed' : 'tp1';
  const common = { candles, news, engine: { entryTimeframe: entry, biasTimeframe: bias }, costs: { spread: num(o.spread, 0.3), slippage: num(o.slippage, 0.1) }, account: { startEquity: num(o.equity, 10_000), riskPercent: num(o.risk, 1) } };
  const exitFor = (t: Target) => ({ target: t, partialPct: Math.min(0.9, Math.max(0.1, num(o.partial, 0.5))), maxBarsOpen: num(o['max-bars'], 96) });
  const result = runBacktest({ ...common, from: date(o.from), to: date(o.to), exit: exitFor(target), onProgress: process.stderr.isTTY ? (d, t) => process.stderr.write(`\r  testing ${Math.round((d / t) * 100)}%`) : undefined });
  process.stderr.write(`${process.stderr.isTTY ? '\r' : ''}  done in ${((Date.now() - t0) / 1000).toFixed(1)}s            \n\n`);
  console.log(formatReport(result));
  if (o.compare) { console.log('\n' + formatComparison((['tp1', 'tp2', 'managed'] as Target[]).map((t) => ({ label: t === 'managed' ? 'managed (half off, then BE)' : `all out at ${t.toUpperCase()}`, result: t === target ? result : runBacktest({ ...common, from: date(o.from), to: date(o.to), exit: exitFor(t) }) })))); }
  if (o.split) {
    const f = Math.min(0.9, Math.max(0.5, num(o.split, 0.7))), t1 = candles[entry]![0]!.time, t2 = candles[entry]!.at(-1)!.time, cut = Math.round(t1 + (t2 - t1) * f);
    console.log('\n' + formatSplit(runBacktest({ ...common, to: cut, exit: exitFor(target) }), runBacktest({ ...common, from: cut, exit: exitFor(target) }), new Date(cut).toISOString().slice(0, 10)));
  }
  if (typeof o.json === 'string') { writeFileSync(here(o.json), JSON.stringify(result, null, 2)); console.log(`\nFull result written to ${o.json}`); }
}
main().catch((e) => { console.error(`\nError: ${e instanceof Error ? e.message : e}`); process.exit(1); });
