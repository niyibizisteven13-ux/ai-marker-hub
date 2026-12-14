import type { Candle, Timeframe } from '@bwenge/engine';
import { TF_MS } from '@bwenge/engine';
import type { HistoryRequest, MarketDataProvider } from './provider.js';
import { vendorSymbol } from './provider.js';

/** What the vendor serves itself. 3 and 10 minutes are not on offer: they are built from 1 and 5 minutes (see DERIVED_FROM). */
const INTERVAL: Partial<Record<Timeframe, string>> = { M1: '1min', M5: '5min', M15: '15min', M30: '30min', H1: '1h', H4: '4h', D1: '1day' };
export type FetchLike = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

export class DataProviderError extends Error { constructor(public code: 'AUTH' | 'RATE_LIMIT' | 'BAD_RESPONSE' | 'NETWORK' | 'NO_KEY', message: string) { super(message); } }

/**
 * Twelve Data (free plan) as a MarketDataProvider. The API key is a DATA key only; Bwenge has no broker key anywhere.
 * Run this on a server (or the Vite dev proxy): never ship the key to the browser. Candles still forming are dropped,
 * so every candle returned is closed. The free plan is rate limited, so callers should fetch once per candle close.
 */
export class TwelveDataProvider implements MarketDataProvider {
  readonly name = 'twelvedata';
  constructor(private apiKey: string | undefined, private fetcher: FetchLike = (u) => fetch(u) as any, private now: () => number = Date.now, private base = 'https://api.twelvedata.com') {}

  async history(req: HistoryRequest): Promise<Candle[]> {
    if (!this.apiKey) throw new DataProviderError('NO_KEY', 'No Twelve Data key. Put TWELVEDATA_API_KEY in your .env file.');
    if (!INTERVAL[req.timeframe]) throw new DataProviderError('BAD_RESPONSE', `Twelve Data has no ${req.timeframe} candles; they are built from a smaller timeframe.`);
    const p = new URLSearchParams({ symbol: vendorSymbol('twelvedata', req.symbol), interval: INTERVAL[req.timeframe]!, outputsize: String(Math.min(Math.max(req.limit ?? 500, 1), 5000)), order: 'asc', timezone: 'UTC', apikey: this.apiKey });
    if (req.from !== undefined) p.set('start_date', new Date(req.from).toISOString().slice(0, 19).replace('T', ' '));
    if (req.to !== undefined) p.set('end_date', new Date(req.to).toISOString().slice(0, 19).replace('T', ' '));
    let res; try { res = await this.fetcher(`${this.base}/time_series?${p}`); } catch (e) { throw new DataProviderError('NETWORK', `Could not reach Twelve Data: ${(e as Error).message}`); }
    const body = await res.json().catch(() => null);
    if (!body) throw new DataProviderError('BAD_RESPONSE', 'Twelve Data returned something unreadable.');
    if (body.status === 'error' || body.code) {
      const code = Number(body.code ?? res.status);
      if (code === 401 || code === 403) throw new DataProviderError('AUTH', 'Twelve Data rejected the key. Check TWELVEDATA_API_KEY.');
      if (code === 429) throw new DataProviderError('RATE_LIMIT', 'Twelve Data rate limit reached. Wait a minute and retry.');
      throw new DataProviderError('BAD_RESPONSE', String(body.message ?? 'Twelve Data error'));
    }
    const rows: any[] = Array.isArray(body.values) ? body.values : [];
    const ms = TF_MS[req.timeframe], now = this.now(); const out: Candle[] = [];
    for (const r of rows) {
      const t = Date.parse(`${String(r.datetime).replace(' ', 'T')}${String(r.datetime).length <= 10 ? 'T00:00:00' : ''}Z`);
      const [o, h, l, c] = [r.open, r.high, r.low, r.close].map(Number);
      if (!Number.isFinite(t) || ![o, h, l, c].every((v) => Number.isFinite(v) && v! > 0)) continue;
      if (t + ms > now) continue; // still forming
      const cd: Candle = { time: t, open: o!, high: Math.max(h!, o!, c!), low: Math.min(l!, o!, c!), close: c! }; const v = Number(r.volume); if (Number.isFinite(v) && v > 0) cd.volume = v; out.push(cd);
    }
    return out.sort((a, b) => a.time - b.time);
  }
}
