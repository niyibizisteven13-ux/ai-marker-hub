import type { Candle, Timeframe } from '@bwenge/engine';
import { TF_MS } from '@bwenge/engine';
import type { HistoryRequest, MarketDataProvider } from './provider.js';
import { vendorSymbol } from './provider.js';
import { resample } from './resample.js';
import { DataProviderError, type FetchLike } from './twelvedata.js';

const GRANULARITY: Partial<Record<Timeframe, number>> = { M1: 60, M5: 300, M15: 900, H1: 3600, D1: 86_400 }; // 30 minutes and the rest are built from these
const PER_REQUEST = 300;

/**
 * Coinbase's public market data (Bitcoin, in US dollars): no account and no key, about 10 requests a second, so history loads fast and never competes with the
 * gold data plan. It has no 4-hour candles, so H4 is built from hourly ones. Candles still forming are dropped (the live feed supplies the forming one), so every
 * candle returned is closed, oldest first, like the other providers.
 */
export class CoinbaseProvider implements MarketDataProvider {
  readonly name = 'coinbase';
  constructor(private fetcher: FetchLike = (u) => fetch(u, { headers: { Accept: 'application/json', 'User-Agent': 'bwenge-trader' } }) as any, private now: () => number = Date.now, private pauseMs = 120, private base = 'https://api.exchange.coinbase.com') {}

  async history(req: HistoryRequest): Promise<Candle[]> {
    const limit = Math.min(Math.max(req.limit ?? 500, 1), 2500);
    if (req.timeframe === 'H4') { const h1 = await this.history({ ...req, timeframe: 'H1', limit: limit * 4 + 4 }); return resample(h1, 'H1', 'H4').slice(-limit); }
    const g = GRANULARITY[req.timeframe]; if (!g) throw new DataProviderError('BAD_RESPONSE', `Coinbase has no ${req.timeframe} candles.`);
    const product = vendorSymbol('coinbase', req.symbol), ms = TF_MS[req.timeframe], now = this.now(), out = new Map<number, Candle>();
    let end = Math.min(req.to ?? now + ms, now + ms), pages = 0;
    while (out.size < limit && pages < 12) {
      const start = end - PER_REQUEST * g * 1000; if (req.from !== undefined && end <= req.from) break;
      const rows = await this.page(product, g, Math.max(start, req.from ?? 0), end); pages++;
      for (const r of rows) { const t = Number(r[0]) * 1000, [low, high, open, close] = [r[1], r[2], r[3], r[4]].map(Number); if (!Number.isFinite(t) || ![low, high, open, close].every((v) => Number.isFinite(v) && v! > 0) || t + ms > now) continue; const c: Candle = { time: t, open: open!, high: Math.max(high!, open!, close!), low: Math.min(low!, open!, close!), close: close! }; const v = Number(r[5]); if (Number.isFinite(v) && v > 0) c.volume = v; out.set(t, c); }
      if (rows.length === 0 && start < now - 3 * 365 * 86_400_000) break; end = start; if (this.pauseMs) await new Promise((ok) => setTimeout(ok, this.pauseMs));
    }
    return [...out.values()].sort((a, b) => a.time - b.time).slice(-limit);
  }

  private async page(product: string, g: number, start: number, end: number): Promise<any[][]> {
    const url = `${this.base}/products/${product}/candles?granularity=${g}&start=${new Date(start).toISOString()}&end=${new Date(end).toISOString()}`;
    let res; try { res = await this.fetcher(url); } catch (e) { throw new DataProviderError('NETWORK', `Could not reach Coinbase: ${(e as Error).message}`); }
    if (res.status === 429) throw new DataProviderError('RATE_LIMIT', 'Coinbase rate limit reached. Wait a moment and retry.');
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new DataProviderError('BAD_RESPONSE', String(body?.message ?? `Coinbase answered ${res.status}`));
    if (!Array.isArray(body)) throw new DataProviderError('BAD_RESPONSE', 'Coinbase returned something unreadable.');
    return body;
  }
}
