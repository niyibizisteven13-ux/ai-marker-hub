import { DERIVED_FROM, TF_MS, type Candle, type Timeframe } from '@bwenge/engine';
import { DataProviderError, type FetchLike } from './errors.js';
import type { HistoryRequest, MarketDataProvider } from './provider.js';
import { vendorSymbol } from './provider.js';
import { resample } from './resample.js';
import { isOpenFor, specOf } from './symbols.js';

const INTERVAL: Partial<Record<Timeframe, string>> = { M1: '1m', M3: '3m', M5: '5m', M15: '15m', M30: '30m', H1: '1h', H2: '2h', H4: '4h', H12: '12h', D1: '1d' };
/** The exchange keeps this many candles of each size. */
export const HL_MAX = 5000;

/**
 * Keeps requests inside the exchange's limit (1,200 points a minute for one address; a candle request costs 20 plus one per 60 candles).
 * People waiting go first, background work after.
 */
export class Budget {
  private tokens: number; private at: number; private queue: Array<{ cost: number; now: boolean; go: () => void }> = []; private timer: ReturnType<typeof setTimeout> | null = null;
  constructor(private perMinute = 1080, private clock: () => number = Date.now, private burst = 200, /** Kept back from background work, so a person who opens a chart never waits behind it. */ private reserve = 0) { this.tokens = burst; this.at = clock(); }
  take(cost: number, now = false): Promise<void> { return new Promise((go) => { if (now && this.timer) { clearTimeout(this.timer); this.timer = null; } const c = Math.min(cost, this.burst), i = now ? this.queue.findIndex((q) => !q.now) : -1; const job = { cost: c, now, go }; if (i >= 0) this.queue.splice(i, 0, job); else this.queue.push(job); this.pump(); }); }
  /** Nothing more goes out for a while (the exchange said to slow down). */
  pause(ms: number) { this.tokens = -(this.perMinute * ms) / 60_000; this.at = this.clock(); }
  waiting() { return this.queue.length; }
  private pump() {
    if (this.timer) return; const t = this.clock(); this.tokens = Math.min(this.burst, this.tokens + ((t - this.at) * this.perMinute) / 60_000); this.at = t;
    const need = (j: { cost: number; now: boolean }) => j.cost + (j.now ? 0 : Math.min(this.reserve, this.burst - j.cost));
    while (this.queue[0] && need(this.queue[0]) <= this.tokens) { const j = this.queue.shift()!; this.tokens -= j.cost; j.go(); }
    const next = this.queue[0]; if (next) this.timer = setTimeout(() => { this.timer = null; this.pump(); }, Math.max(20, ((need(next) - this.tokens) * 60_000) / this.perMinute));
  }
}

/** Candles from hours when the real market is closed are left out, so a stock chart is the New York session and gold has no weekend. A daily candle is judged by its midday in New York. */
export const openCandles = (symbol: string, tf: Timeframe, c: Candle[]): Candle[] => (specOf(symbol).hours === 'always' ? c : c.filter((x) => isOpenFor(symbol, tf === 'D1' ? x.time + 15 * 3_600_000 : x.time)));

/** Where a closed market stopped: asking from there gets its last candles at once, not an empty weekend. */
export function lastOpen(symbol: string, t: number): number {
  const H = TF_MS.H1; if (specOf(symbol).hours === 'always' || isOpenFor(symbol, t)) return t;
  for (let h = Math.floor(t / H) * H, i = 0; i < 120; i++, h -= H) if (isOpenFor(symbol, h) || isOpenFor(symbol, h + H / 2)) return Math.min(t, h + H);
  return t;
}

/** The exchange trades day and night, so its own 4-hour and daily candles run on past the real close. As far as the 15-minute candles reach, those sizes are built from open hours only, and every timeframe ends on the same price. */
export function sameClose(symbol: string, base: Candle[], m15: Candle[], tf: Timeframe, now: number): Candle[] {
  if (specOf(symbol).hours === 'always' || !m15.length) return base;
  const own = resample(m15, 'M15', tf, true).filter((c) => c.time >= m15[0]!.time && c.time + TF_MS[tf] <= now);
  return own.length ? [...base.filter((c) => c.time < own[0]!.time), ...own] : base;
}

/**
 * Hyperliquid's public market data: gold, silver, oil, indices, currencies, US stocks and crypto from one place, with no account and no key.
 * These are perpetual contracts that follow the real price; they trade day and night, so closed hours are removed here. Every candle returned is closed, oldest first.
 */
export class HyperliquidProvider implements MarketDataProvider {
  readonly name = 'hyperliquid';
  constructor(private o: { fetcher?: FetchLike; now?: () => number; budget?: Budget; base?: string } = {}) { this.budget = o.budget ?? new Budget(1080, Date.now, 200, 80); }
  readonly budget: Budget;

  async history(req: HistoryRequest, priority: 'now' | 'later' = 'later'): Promise<Candle[]> {
    const limit = Math.min(Math.max(req.limit ?? 500, 1), HL_MAX), tf = req.timeframe, stock = specOf(req.symbol).hours === 'us';
    // A stock's hours start at 9:30 in New York: its bigger candles are built from 15 minutes, so they hold the session only.
    if (stock && (tf === 'H1' || tf === 'H4')) return resample(await this.history({ ...req, timeframe: 'M15', limit: HL_MAX }, priority), 'M15', tf).slice(-limit);
    if (!INTERVAL[tf] || (stock && (tf === 'H2' || tf === 'H12'))) { const from = DERIVED_FROM[tf]; if (from) return resample(await this.history({ ...req, timeframe: from, limit: Math.min(HL_MAX, (limit + 1) * (TF_MS[tf] / TF_MS[from])) }, priority), from, tf).slice(-limit); }
    if (!INTERVAL[tf]) throw new DataProviderError('BAD_RESPONSE', `Hyperliquid has no ${tf} candles.`);
    const ms = TF_MS[tf], now = (this.o.now ?? Date.now)(), end = lastOpen(req.symbol, Math.min(req.to ?? now, now)), wide = specOf(req.symbol).hours === 'always' ? 1 : stock && tf !== 'D1' ? 5.4 : 1.45;
    const load = async (bars: number) => openCandles(req.symbol, tf, await this.ask(vendorSymbol('hyperliquid', req.symbol), tf, Math.max(req.from ?? 0, end - bars * ms), end, now, priority));
    const bars = Math.min(HL_MAX, Math.ceil(limit * wide) + 1); let out = await load(bars);
    if (!out.length && bars < HL_MAX && req.from === undefined) out = await load(HL_MAX); // only closed hours in reach: look further back
    // For a person's chart. The candle store does this itself, from candles it already holds.
    if (priority === 'now' && req.to === undefined && wide !== 1 && (tf === 'H4' || tf === 'H12' || tf === 'D1')) out = sameClose(req.symbol, out, await this.history({ symbol: req.symbol, timeframe: 'M15', limit: 600 }, priority).catch(() => []), tf, now);
    return out.slice(-limit);
  }

  private async ask(coin: string, tf: Timeframe, from: number, to: number, now: number, priority: 'now' | 'later', again = true): Promise<Candle[]> {
    const ms = TF_MS[tf]; await this.budget.take(20 + Math.ceil(Math.min(HL_MAX, (to - from) / ms) / 60), priority === 'now'); let res;
    try { res = await (this.o.fetcher ?? (fetch as unknown as FetchLike))(`${this.o.base ?? 'https://api.hyperliquid.xyz'}/info`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'candleSnapshot', req: { coin, interval: INTERVAL[tf], startTime: Math.floor(from), endTime: Math.floor(to) } }) }); }
    catch (e) { throw new DataProviderError('NETWORK', `Could not reach Hyperliquid: ${(e as Error).message}`); }
    if (res.status === 429) { this.budget.pause(again ? 4_000 : 20_000); if (again) return this.ask(coin, tf, from, to, now, priority, false); throw new DataProviderError('RATE_LIMIT', 'Hyperliquid asked us to slow down.'); }
    const rows = (await res.json().catch(() => null)) as unknown; if (!res.ok || !Array.isArray(rows)) throw new DataProviderError('BAD_RESPONSE', `Hyperliquid answered ${res.status}.`);
    const out: Candle[] = [];
    for (const r of rows as Array<Record<string, unknown>>) {
      const t = Number(r.t), [open, high, low, close, volume] = [r.o, r.h, r.l, r.c, r.v].map(Number) as [number, number, number, number, number];
      if (!Number.isFinite(t) || ![open, high, low, close].every((v) => Number.isFinite(v) && v > 0) || t + ms > now || t >= to) continue;
      out.push({ time: t, open, high: Math.max(high, open, close), low: Math.min(low, open, close), close, ...(Number.isFinite(volume) ? { volume } : {}) });
    }
    return out.sort((a, b) => a.time - b.time);
  }
}
