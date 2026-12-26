import { DERIVED_FROM, TF_MS, type Candle, type Timeframe } from '@bwenge/engine';
import { DataProviderError, type FetchLike } from './errors.js';
import { resample } from './resample.js';
import { isSymbolId, specOf } from './symbols.js';

const INTERVAL: Partial<Record<Timeframe, string>> = { M1: '1m', M3: '3m', M5: '5m', M15: '15m', M30: '30m', H1: '1h', H2: '2h', H4: '4h', H6: '6h', H12: '12h', D1: '1d' };
const PAGE = 1000;
/**
 * Years of closed crypto candles from Binance's public market data address (no key). Only for the past: live prices and signals stay on the app's
 * own feed, which gives its newest 5,000 candles of each size and nothing before them. These are dollar-stablecoin (USDT) prices.
 */
export class BinanceArchive {
  constructor(private o: { fetcher?: FetchLike; now?: () => number; base?: string } = {}) {}
  private running = 0; private queue: Array<() => void> = []; private quietUntil = 0;
  has(symbol: string) { return isSymbolId(symbol) && specOf(symbol).group === 'crypto'; }
  /** At most six questions at a time, whoever asks. */
  private async turn<T>(f: () => Promise<T>): Promise<T> { if (this.running >= 6) await new Promise<void>((ok) => this.queue.push(ok)); this.running++; try { return await f(); } finally { this.running--; this.queue.shift()?.(); } }
  private async page(symbol: string, tf: Timeframe, start: number, end: number): Promise<Candle[]> {
    const now = (this.o.now ?? Date.now)(); if (now < this.quietUntil) throw new DataProviderError('RATE_LIMIT', 'The archive asked us to slow down.');
    const url = `${this.o.base ?? 'https://data-api.binance.vision'}/api/v3/klines?symbol=${specOf(symbol).short}USDT&interval=${INTERVAL[tf]}&startTime=${start}&endTime=${end}&limit=${PAGE}`;
    let r; try { r = await (this.o.fetcher ?? (fetch as unknown as FetchLike))(url); } catch (e) { throw new DataProviderError('NETWORK', `The archive did not answer: ${(e as Error).message}`); }
    if (r.status === 429 || r.status === 418) { this.quietUntil = now + 60_000; throw new DataProviderError('RATE_LIMIT', 'The archive asked us to slow down.'); }
    const rows = await r.json().catch(() => null) as unknown; if (r.status !== 200 || !Array.isArray(rows)) throw new DataProviderError('BAD_RESPONSE', `The archive answered ${r.status}.`);
    return (rows as unknown[][]).map((x) => ({ time: Number(x[0]), open: Number(x[1]), high: Number(x[2]), low: Number(x[3]), close: Number(x[4]), volume: Number(x[5]) })).filter((c) => c.time + TF_MS[tf] <= now && [c.open, c.high, c.low, c.close].every((v) => Number.isFinite(v) && v > 0));
  }
  /** The last `limit` closed candles that start before `to`, oldest first. */
  async history(q: { symbol: string; timeframe: Timeframe; to: number; limit: number }): Promise<Candle[]> {
    const tf = q.timeframe; if (!this.has(q.symbol)) return [];
    if (!INTERVAL[tf]) { const from = DERIVED_FROM[tf]!; return resample(await this.history({ ...q, timeframe: from, limit: (q.limit + 1) * (TF_MS[tf] / TF_MS[from]) }), from, tf).slice(-q.limit); }
    const ms = TF_MS[tf], end = Math.ceil(q.to / ms) * ms, n = Math.ceil(q.limit / PAGE);
    const pages = await Promise.all(Array.from({ length: n }, (_, i) => { const e = end - (n - 1 - i) * PAGE * ms; return this.turn(() => this.page(q.symbol, tf, e - PAGE * ms, e - 1)); }));
    return pages.flat().slice(-q.limit);
  }
}
