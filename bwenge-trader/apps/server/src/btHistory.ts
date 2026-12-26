import { existsSync, readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import { dropClosedMarket, lotValue, parseCsv, specOf, type MarketDataProvider } from '@bwenge/data';
import { downloadHistory } from '@bwenge/backtest/src/history.js';
import { TF_MS, type Candle } from '@bwenge/engine';
import { computeBacktest, normalizeParams, type BtTf, type BtParams, type BtSummary } from './backtester.js';

export interface BtStatus { state: 'off' | 'downloading' | 'ready' | 'error'; candles: number; from: number | null; to: number | null; days: number; error?: string }
export type Bar = [number, number, number, number, number];
export interface BacktestApi { status(): BtStatus; run(p: BtParams): Promise<BtSummary>; /** The last `days` of M15 candles as [seconds, open, high, low, close], for the live replay. */ candles(days: number, tf?: BtTf): Bar[] | Promise<Bar[]>; /** All stored M15 candles (for building the signal memory). */ all?(): Candle[] }

export type BtMarket = NonNullable<Parameters<typeof computeBacktest>[3]>;
/** What a backtest needs to know about a market. */
export const btMarketOf = (symbol: string, price = 0): BtMarket => { const s = specOf(symbol); return { name: s.name.toLowerCase(), spread: s.spread, slippage: s.slippage, contract: lotValue(symbol, price), maxSpread: s.maxSpread, always: s.hours === 'always', digits: s.decimals }; };
/**
 * Tests on other candles than 15 minutes: the longest history the market's source gives in that timeframe, asked for when someone tests it and kept
 * for ten minutes. One test at a time, like the 15-minute ones.
 */
export function anyTimeframe(base: BacktestApi, symbol: string, load: (tf: BtTf) => Promise<Candle[]>, workerFile?: string, now: () => number = Date.now, /** Days of 15-minute candles the source has, when that is more than the stored ones. */ deep = 0): BacktestApi {
  const held = new Map<BtTf, { at: number; c: Promise<Candle[]> }>(); let busy = false;
  const get = (tf: BtTf) => { const h = held.get(tf); if (h && now() - h.at < 600_000) return h.c; const c = load(tf).then((x) => x.filter((k) => k.time + TF_MS[tf] <= now())); held.set(tf, { at: now(), c }); c.catch(() => held.delete(tf)); return c; };
  return {
    ...base, status: () => { const s = base.status(); return deep > s.days ? { ...s, state: 'ready', days: deep } : s; },
    candles: async (days, tf) => { if ((!tf || tf === 'M15') && !deep) return base.candles(days); const c = await get(tf ?? 'M15'), from = (c[c.length - 1]?.time ?? 0) - Math.min(365, Math.max(1, days)) * 86_400_000; return c.filter((x) => x.time >= from).map((x): Bar => [x.time / 1000, x.open, x.high, x.low, x.close]); },
    run: async (p) => {
      const q = normalizeParams(p); if (!q) throw new Error('Bad settings.'); if (!q.tf && !deep) return base.run(q); if (busy) throw new Error('Another backtest is running. Try again in a few seconds.'); busy = true;
      try { const c = await get(q.tf ?? 'M15'); return await runBacktestWorker(workerFile, c, q, btMarketOf(symbol, c[c.length - 1]?.close), now); } finally { busy = false; }
    },
  };
}
/** One backtest in its own thread (in this one when there is no worker file, as in tests). */
export const runBacktestWorker = (workerFile: string | undefined, candles: Candle[], p: BtParams, market: BtMarket, now: () => number = Date.now): Promise<BtSummary> => !workerFile || !existsSync(workerFile) ? Promise.resolve().then(() => computeBacktest(candles, p, now, market)) : new Promise((ok, no) => {
  const w = new Worker(workerFile, { workerData: { candles, params: p, market } }); const timer = setTimeout(() => { void w.terminate(); no(new Error('The backtest took too long.')); }, 120_000);
  w.once('message', (m: { ok: boolean; result?: BtSummary; error?: string }) => { clearTimeout(timer); void w.terminate(); m.ok ? ok(m.result!) : no(new Error(m.error)); }); w.once('error', (e) => { clearTimeout(timer); no(e); });
});

/**
 * Real gold history for backtests: one year of M15 candles kept in a file on the server, downloaded once in the background (about six
 * requests to the data vendor) and topped up daily. Backtests run in a worker thread, one at a time, and finished runs are remembered for a while.
 */
export function createBacktestService(o: { provider?: MarketDataProvider; file: string; /** Candles per request. */ chunk?: number; workerFile?: string; /** Market (default gold); costs and wording follow its spec. */ symbol?: 'XAUUSD' | 'BTCUSD'; /** Spread and slippage override (gold uses the server settings). */ costs?: { spread: number; slippage: number }; keepDays?: number; now?: () => number; log?: (m: string) => void; pauseMs?: number }): BacktestApi & { refresh(): Promise<void> } {
  const now = o.now ?? Date.now, log = o.log ?? (() => {}), keep = o.keepDays ?? 365, sp = specOf(o.symbol ?? 'XAUUSD'), market = { name: sp.name.toLowerCase(), spread: o.costs?.spread ?? sp.spread, slippage: o.costs?.slippage ?? sp.slippage, contract: sp.contract, maxSpread: sp.maxSpread, always: sp.hours === 'always' }, clean = (c: Candle[]) => (sp.hours === 'weekdays' ? dropClosedMarket(c) : c);
  let candles: Candle[] = []; let state: BtStatus['state'] = o.provider ? 'ready' : 'off'; let error: string | undefined; let loading: Promise<void> | null = null; let busy = false; let lastRefresh = 0;
  const cache = new Map<string, { at: number; result: BtSummary }>();
  const load = () => { try { candles = existsSync(o.file) ? clean(parseCsv(readFileSync(o.file, 'utf8')).candles) : []; } catch { candles = []; } };
  load(); if (!o.provider) state = 'off'; else if (candles.length < 700) state = 'downloading';
  const refresh = async () => {
    if (!o.provider || loading) return loading ?? undefined; state = candles.length >= 700 ? 'ready' : 'downloading'; error = undefined;
    loading = (async () => { try { await downloadHistory({ provider: o.provider!, symbol: sp.id, days: keep, out: o.file, timeframe: 'M15', pauseMs: o.pauseMs ?? 9000, ...(o.chunk ? { chunk: o.chunk } : {}), now, log }); load(); cache.clear(); lastRefresh = now(); state = candles.length >= 700 ? 'ready' : 'error'; if (state === 'error') error = 'The data vendor returned too little history.'; log(`backtest history ready (${market.name}): ${candles.length} M15 candles`); } catch (e) { error = (e as Error).message; state = candles.length >= 700 ? 'ready' : 'error'; log(`backtest history failed: ${error}`); } finally { loading = null; } })();
    return loading;
  };
  const runInWorker = (p: BtParams) => runBacktestWorker(o.workerFile, candles, p, market, now);
  return {
    refresh,
    status: () => { if (o.provider && !loading && state !== 'downloading' && now() - lastRefresh > 20 * 3_600_000) void refresh(); return { state, candles: candles.length, from: candles[0]?.time ?? null, to: candles.length ? candles[candles.length - 1]!.time + TF_MS.M15 : null, days: candles.length ? Math.round((candles[candles.length - 1]!.time - candles[0]!.time) / 86_400_000) : 0, ...(error ? { error } : {}) }; },
    all: () => candles,
    candles(days) { const from = (candles[candles.length - 1]?.time ?? 0) - Math.min(120, Math.max(1, days)) * 86_400_000; const out: Bar[] = []; for (const c of candles) if (c.time >= from) out.push([c.time / 1000, c.open, c.high, c.low, c.close]); return out; },
    async run(p) {
      const q = normalizeParams(p); if (!q) throw new Error('Bad settings.'); if (candles.length < 700) throw new Error(state === 'downloading' ? `${sp.name} history is still downloading. Try again in a minute.` : state === 'off' ? 'Backtests need live data on this server.' : `No ${market.name} history yet.`);
      const key = createHash('sha1').update(JSON.stringify([q, candles.length, candles[candles.length - 1]!.time])).digest('hex'); const hit = cache.get(key); if (hit && now() - hit.at < 30 * 60_000) return hit.result;
      if (busy) throw new Error('Another backtest is running. Try again in a few seconds.'); busy = true;
      try { const result = await runInWorker(q); cache.set(key, { at: now(), result }); if (cache.size > 40) cache.delete(cache.keys().next().value as string); return result; } finally { busy = false; }
    },
  };
}
