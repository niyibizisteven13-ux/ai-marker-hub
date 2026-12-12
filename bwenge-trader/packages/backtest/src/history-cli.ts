#!/usr/bin/env node
import { resolve } from 'node:path';
import { TwelveDataProvider } from '@bwenge/data';
import { downloadHistory, readDotEnv } from './history.js';

const HELP = `Download real XAUUSD history (M5 candles) into a CSV file for the backtester.

  pnpm history [--days 365] [--out data/xauusd-m5.csv]

Needs your Twelve Data key: put TWELVEDATA_API_KEY in bwenge-trader/.env (or set it in the environment).
The free plan allows about 8 requests a minute, so a year takes a few minutes. Run it again at any time to continue or to add newer candles.`;
const argv = process.argv.slice(2); const get = (k: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined; };
const base = process.env.INIT_CWD ?? process.cwd();
async function main() {
  if (argv.includes('--help')) { console.log(HELP); return; }
  const env = { ...readDotEnv(resolve(base, '.env')), ...readDotEnv(resolve(base, 'bwenge-trader/.env')), ...readDotEnv(resolve(base, '../../.env')), ...process.env };
  const key = env.TWELVEDATA_API_KEY?.trim(); if (!key) throw new Error('No Twelve Data key. Put TWELVEDATA_API_KEY=... in bwenge-trader/.env and run again.');
  const days = Math.min(1500, Math.max(7, Number(get('days') ?? 365) || 365)), out = resolve(base, get('out') ?? 'data/xauusd-m5.csv');
  console.log(`Downloading ${days} days of XAUUSD M5 to ${out}\n`);
  const r = await downloadHistory({ provider: new TwelveDataProvider(key), days, out, log: (m) => console.log('  ' + m) });
  console.log(`\nDone: ${r.candles} candles (${r.added} new) in ${r.requests} requests.\nNow run:  pnpm backtest ${get('out') ?? 'data/xauusd-m5.csv'} --compare`);
}
main().catch((e) => { console.error(`\nError: ${e instanceof Error ? e.message : e}`); process.exit(1); });
