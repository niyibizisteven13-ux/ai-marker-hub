import type { Candle, Timeframe } from '@bwenge/engine';
import { TF_MS } from '@bwenge/engine';
import type { HistoryRequest, MarketDataProvider } from './provider.js';
import { DataProviderError, type FetchLike } from './twelvedata.js';

/**
 * Gold from CoinGecko. CoinGecko has no spot XAU/USD, but it prices gold-backed tokens that each stand for one troy ounce held in a vault:
 * PAX Gold (PAXG) and Tether Gold (XAUT). They follow spot gold to within a few dollars and trade all week, so they are a free, keyless
 * second source for gold: candles when the main vendor is missing or failing, a cross-check of the price, and where gold is heading while
 * the spot market is closed at the weekend.
 */
export const GOLD_TOKENS = [{ id: 'pax-gold', symbol: 'PAXG', name: 'PAX Gold' }, { id: 'tether-gold', symbol: 'XAUT', name: 'Tether Gold' }] as const;
export interface GoldToken { id: string; symbol: string; name: string; price: number; change24h: number | null; high24h: number | null; low24h: number | null; volume24h: number | null; marketCap: number | null; updatedAt: number }
export interface GoldTokens { tokens: GoldToken[]; asOf: number; source: 'coingecko' }

export interface CoinGeckoOptions { apiKey?: string; /** A paid key: uses pro-api.coingecko.com. */ pro?: boolean; fetcher?: FetchLike; now?: () => number; /** Gap between two requests (ms). The keyless plan allows only a few a minute. */ spacingMs?: number; cacheMs?: number }

/**
 * CoinGecko gives price samples, not candles: every 5 minutes over the last day, hourly up to 90 days, daily beyond. A candle is built from the
 * samples inside it, opening where the previous one closed, so candles join up like real ones. Candles still forming are dropped.
 */
export function samplesToCandles(samples: Array<[number, number]>, tfMs: number, now: number): Candle[] {
  const out: Candle[] = []; let prev: number | null = null;
  for (const [t, p] of [...samples].filter(([t, p]) => Number.isFinite(t) && Number.isFinite(p) && p > 0).sort((a, b) => a[0] - b[0])) {
    const bucket = Math.floor(t / tfMs) * tfMs, last = out[out.length - 1];
    if (last && last.time === bucket) { last.high = Math.max(last.high, p); last.low = Math.min(last.low, p); last.close = p; }
    else { const open = prev ?? p; out.push({ time: bucket, open, high: Math.max(open, p), low: Math.min(open, p), close: p }); }
    prev = p;
  }
  return out.filter((c) => c.time + tfMs <= now);
}

/** How many days of samples a timeframe needs, and whether CoinGecko's sample spacing is fine enough for it. */
export function daysFor(tf: Timeframe, limit: number): number | null {
  const ms = TF_MS[tf]; if (ms < TF_MS.M5) return null; // samples are 5 minutes apart at best
  if (ms < TF_MS.H1) return 1; // 5-minute samples exist only for the last day
  if (ms < TF_MS.D1) return Math.min(90, Math.max(2, Math.ceil((limit * ms) / 86_400_000) + 1)); // hourly samples, up to 90 days
  return Math.min(365, Math.max(91, limit + 1)); // daily samples (the keyless plan reaches back one year)
}

export class CoinGeckoProvider implements MarketDataProvider {
  readonly name = 'coingecko';
  private fetcher: FetchLike; private now: () => number; private base: string; private headers: Record<string, string>; private spacing: number; private cacheMs: number;
  private cache = new Map<string, { at: number; body: Promise<any> }>(); private queue: Promise<unknown> = Promise.resolve(); private lastAt = 0;
  constructor(o: CoinGeckoOptions = {}) {
    this.now = o.now ?? Date.now; this.spacing = o.spacingMs ?? (o.apiKey ? 2100 : 6500); this.cacheMs = o.cacheMs ?? 60_000;
    this.base = o.pro ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';
    this.headers = { Accept: 'application/json', 'User-Agent': 'bwenge-trader', ...(o.apiKey ? { [o.pro ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key']: o.apiKey } : {}) };
    this.fetcher = o.fetcher ?? ((u) => fetch(u, { headers: this.headers }) as any);
  }

  /** Gold candles from the PAX Gold token (closed candles, oldest first). No 1- or 3-minute candles: the samples are 5 minutes apart. */
  async history(req: HistoryRequest): Promise<Candle[]> {
    if (req.symbol.toUpperCase() !== 'XAUUSD') throw new DataProviderError('BAD_RESPONSE', `CoinGecko is used for gold only, not ${req.symbol}.`);
    const limit = Math.min(Math.max(req.limit ?? 500, 1), 2500), days = daysFor(req.timeframe, limit);
    if (days === null) throw new DataProviderError('BAD_RESPONSE', `CoinGecko has no ${req.timeframe} gold candles (its prices are 5 minutes apart).`);
    const body = await this.get(`/coins/pax-gold/market_chart?vs_currency=usd&days=${days}`);
    if (!Array.isArray(body?.prices)) throw new DataProviderError('BAD_RESPONSE', 'CoinGecko returned something unreadable.');
    let c = samplesToCandles(body.prices, TF_MS[req.timeframe], this.now());
    if (req.from !== undefined) c = c.filter((x) => x.time >= req.from!); if (req.to !== undefined) c = c.filter((x) => x.time < req.to!);
    return c.slice(-limit);
  }

  /** The gold tokens' prices and last 24 hours. */
  async goldTokens(): Promise<GoldTokens> {
    const body = await this.get(`/coins/markets?vs_currency=usd&ids=${GOLD_TOKENS.map((t) => t.id).join(',')}&price_change_percentage=24h`, 20_000);
    if (!Array.isArray(body)) throw new DataProviderError('BAD_RESPONSE', 'CoinGecko returned something unreadable.');
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const tokens = GOLD_TOKENS.flatMap((t) => { const r = body.find((x: any) => x?.id === t.id), price = num(r?.current_price); if (!r || !price || price <= 0) return [];
      return [{ id: t.id, symbol: t.symbol, name: t.name, price, change24h: num(r.price_change_percentage_24h), high24h: num(r.high_24h), low24h: num(r.low_24h), volume24h: num(r.total_volume), marketCap: num(r.market_cap), updatedAt: Date.parse(r.last_updated) || this.now() }]; });
    if (!tokens.length) throw new DataProviderError('BAD_RESPONSE', 'CoinGecko had no gold token prices.');
    return { tokens, asOf: this.now(), source: 'coingecko' };
  }

  /** PAX Gold over the last 24 hours, 5 minutes apart (for a small chart), oldest first. */
  async goldSpark(): Promise<Array<[number, number]>> {
    const body = await this.get('/coins/pax-gold/market_chart?vs_currency=usd&days=1', 5 * 60_000);
    return Array.isArray(body?.prices) ? (body.prices as Array<[number, number]>).filter(([t, p]) => Number.isFinite(t) && Number.isFinite(p) && p > 0) : [];
  }

  /** One request at a time, spaced out, and the same answer reused for a while (a minute by default) (the scanner asks for several timeframes built from the same samples). */
  private get(path: string, ttl = this.cacheMs): Promise<any> {
    const hit = this.cache.get(path), now = this.now(); if (hit && now - hit.at < ttl) return hit.body;
    const body = (this.queue = this.queue.catch(() => undefined).then(async () => {
      const wait = this.lastAt + this.spacing - Date.now(); if (wait > 0) await new Promise((ok) => setTimeout(ok, wait));
      this.lastAt = Date.now(); return this.fetchOnce(path);
    }));
    this.cache.set(path, { at: now, body }); body.catch(() => this.cache.delete(path));
    return body;
  }
  private async fetchOnce(path: string): Promise<any> {
    let res; try { res = await this.fetcher(this.base + path); } catch (e) { throw new DataProviderError('NETWORK', `Could not reach CoinGecko: ${(e as Error).message}`); }
    if (res.status === 429) throw new DataProviderError('RATE_LIMIT', 'CoinGecko rate limit reached. Wait a minute and retry.');
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new DataProviderError('BAD_RESPONSE', String(body?.status?.error_message ?? body?.error ?? `CoinGecko answered ${res.status}`));
    return body;
  }
}
