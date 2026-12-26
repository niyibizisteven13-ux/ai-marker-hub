#!/usr/bin/env node
import { resolve } from 'node:path';
import { HyperliquidProvider, isSymbolId } from '@bwenge/data';
import { downloadHistory } from './history.js';

const HELP = `Download real candles into a CSV file for the backtester. No account and no key.

  pnpm history [--symbol XAUUSD] [--tf M15] [--days 365] [--out data/xauusd-m15.csv]

The public feed keeps the last 5,000 candles of each size: about 17 days of M5, 52 days of M15, 200 days of H1 (closed hours are left out).
Run it again at any time: newer candles are added to the file, so your own history grows.`;
const argv = process.argv.slice(2); const get = (k: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined; };
async function main() {
  if (argv.includes('--help')) { console.log(HELP); return; }
  const symbol = (get('symbol') ?? 'XAUUSD').toUpperCase(), tf = (get('tf') ?? 'M15').toUpperCase(); if (!isSymbolId(symbol)) throw new Error(`Unknown market ${symbol}.`); if (tf !== 'M5' && tf !== 'M15' && tf !== 'H1') throw new Error('--tf is M5, M15 or H1.');
  const days = Math.min(1500, Math.max(7, Number(get('days') ?? 365) || 365)), file = get('out') ?? `data/${symbol.toLowerCase()}-${tf.toLowerCase()}.csv`, out = resolve(process.env.INIT_CWD ?? process.cwd(), file);
  console.log(`Downloading ${symbol} ${tf} to ${out}\n`);
  const r = await downloadHistory({ provider: new HyperliquidProvider(), symbol, timeframe: tf, days, out, pauseMs: 1000, log: (m) => console.log('  ' + m) });
  console.log(`\nDone: ${r.candles} candles (${r.added} new) in ${r.requests} requests.\nNow run:  pnpm backtest ${file} --compare`);
}
main().catch((e) => { console.error(`\nError: ${e instanceof Error ? e.message : e}`); process.exit(1); });
