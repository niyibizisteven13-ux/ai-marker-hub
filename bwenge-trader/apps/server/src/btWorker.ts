import { parentPort, workerData } from 'node:worker_threads';
import { computeBacktest, type BtParams } from './backtester.js';
import type { Candle } from '@bwenge/engine';

// Runs one backtest off the main thread so the site stays responsive.
const { candles, params } = workerData as { candles: Candle[]; params: BtParams };
try { parentPort!.postMessage({ ok: true, result: computeBacktest(candles, params) }); } catch (e) { parentPort!.postMessage({ ok: false, error: (e as Error).message }); }
