import { parentPort, workerData } from 'node:worker_threads';
import { computeBacktest, type BtParams } from './backtester.js';
import type { Candle } from '@bwenge/engine';

// Runs one backtest off the main thread so the site stays responsive.
const { candles, params, market } = workerData as { candles: Candle[]; params: BtParams; market?: { name: string; spread: number; slippage: number; contract?: number; maxSpread?: number; always?: boolean; digits?: number } };
try { parentPort!.postMessage({ ok: true, result: computeBacktest(candles, params, Date.now, market) }); } catch (e) { parentPort!.postMessage({ ok: false, error: (e as Error).message }); }
