import { DERIVED_FROM, TF_MS, type Candle, type Timeframe } from '@bwenge/engine';
import { DataProviderError, type FetchLike } from './errors.js';
import type { HistoryRequest, MarketDataProvider } from './provider.js';
import { vendorSymbol } from './provider.js';
import { resample } from './resample.js';
import { Budget, openCandles } from './hyperliquid.js';

const MINUTES: Partial<Record<Timeframe, number>> = { M1: 1, M5: 5, M15: 15, M30: 30, H1: 60, H4: 240, D1: 1440 };
/**
 * Kraken's public currency pairs (the last 720 candles of each size, no key). OFF unless the owner turns it on: Kraken's terms ask for its written
 * permission (marketdata@kraken.com) before an app shows its data to other people.
 */
export class KrakenProvider implements MarketDataProvider {
  readonly name = 'kraken';
  constructor(private o: { fetcher?: FetchLike; now?: () => number; budget?: Budget; base?: string } = {}) { this.budget = o.budget ?? new Budget(50, o.now, 5); }
  readonly budget: Budget;
  async history(req: HistoryRequest, priority: 'now' | 'later' = 'later'): Promise<Candle[]> {
    const tf = req.timeframe, limit = Math.max(1, req.limit ?? 500); const from = MINUTES[tf] ? undefined : DERIVED_FROM[tf]; if (from) return resample(await this.history({ ...req, timeframe: from, limit: 720 }, priority), from, tf).slice(-limit);
    const m = MINUTES[tf]; if (!m) throw new DataProviderError('BAD_RESPONSE', `Kraken has no ${tf} candles.`); await this.budget.take(1, priority === 'now');
    const now = (this.o.now ?? Date.now)(); let res; try { res = await (this.o.fetcher ?? (fetch as unknown as FetchLike))(`${this.o.base ?? 'https://api.kraken.com'}/0/public/OHLC?pair=${vendorSymbol('kraken', req.symbol).replace('/', '')}&interval=${m}`); } catch (e) { throw new DataProviderError('NETWORK', `Could not reach Kraken: ${(e as Error).message}`); }
    const body = await res.json().catch(() => null), err = String(body?.error?.[0] ?? ''); if (res.status === 429 || /Rate limit|Throttled/i.test(err)) { this.budget.pause(20_000); throw new DataProviderError('RATE_LIMIT', 'Kraken asked us to slow down.'); }
    const rows = Object.entries(body?.result ?? {}).find(([k]) => k !== 'last')?.[1]; if (!Array.isArray(rows)) throw new DataProviderError('BAD_RESPONSE', err || `Kraken answered ${res.status}.`);
    const out = (rows as unknown[][]).map((r) => { const [t, open, high, low, close, , volume] = r.map(Number) as number[]; return { time: t! * 1000, open: open!, high: high!, low: low!, close: close!, volume: volume! }; }).filter((c) => c.open > 0 && c.close > 0 && c.time + TF_MS[tf] <= now && c.time >= (req.from ?? 0) && c.time < (req.to ?? Infinity));
    return openCandles(req.symbol, tf, out).slice(-limit);
  }
}
