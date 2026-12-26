import { PineError, runPine, type Candle, type PineOptions } from '@bwenge/engine';

export interface PineJob { id: number; code: string; candles: Candle[]; opts: Omit<PineOptions, 'data'>; /** Other markets and timeframes, by "symbol|timeframe". */ data: Record<string, Candle[]> }
/** Scripts run here, away from the page: a slow one can be stopped without the chart noticing. */
export function runJob(j: PineJob) {
  const t = performance.now(); try { const out = runPine(j.code, j.candles, { ...j.opts, data: (s, tf) => j.data[`${s}|${tf}`] ?? null }); return { id: j.id, out, ms: performance.now() - t }; }
  catch (e) { return { id: j.id, error: e instanceof PineError ? { line: e.line, col: e.col, text: e.text } : { line: 0, col: 0, text: 'This script did not run.' }, ms: performance.now() - t }; }
}
const host = globalThis as unknown as { document?: unknown; process?: unknown; postMessage?: (x: unknown) => void; onmessage?: (e: MessageEvent<PineJob>) => void };
if (!host.document && !host.process && host.postMessage) host.onmessage = (e) => host.postMessage!(runJob(e.data));
