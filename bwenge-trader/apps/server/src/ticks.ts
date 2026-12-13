import { TF_MS, type Candle } from '@bwenge/engine';

/** The slice of the browser/Node WebSocket we use, so tests can stand in a fake. */
export interface WsLike { onopen: ((e: unknown) => void) | null; onmessage: ((e: { data: unknown }) => void) | null; onclose: ((e: unknown) => void) | null; onerror: ((e: unknown) => void) | null; send(data: string): void; close(): void }
export type WsFactory = (url: string) => WsLike;
export interface TickFeed { start(): void; stop(): void; /** The newest price and the forming M5 candle built from ticks, or null when ticks are not flowing. */ latest(): { price: number; at: number; candle: Candle } | null; status(): { state: 'off' | 'connecting' | 'live' | 'silent' | 'error'; ticks: number; lastAt: number; error?: string } }

/**
 * Real-time prices from Finnhub's WebSocket (the key stays on the server). Every trade tick moves the price and builds the forming 5-minute candle.
 * If the socket drops it reconnects with a growing pause; if nothing arrives for `silentMs` (market closed, or the symbol is not on the plan) `latest()` returns null
 * so the app quietly uses the slower data vendor instead.
 */
export function createTickFeed(o: { apiKey: string; symbol?: string; ws?: WsFactory; now?: () => number; silentMs?: number; log?: (m: string) => void; setTimer?: typeof setTimeout }): TickFeed {
  const now = o.now ?? Date.now, symbol = o.symbol ?? 'OANDA:XAU_USD', silentMs = o.silentMs ?? 20_000, log = o.log ?? (() => {}), timer = o.setTimer ?? setTimeout;
  const make: WsFactory = o.ws ?? ((url) => new (globalThis as unknown as { WebSocket: new (u: string) => WsLike }).WebSocket(url));
  let sock: WsLike | null = null, state: ReturnType<TickFeed['status']>['state'] = 'off', ticks = 0, lastAt = 0, error: string | undefined, stopped = true, retry = 0, price = 0, candle: Candle | null = null, reconnect: ReturnType<typeof setTimeout> | null = null;
  const M5 = TF_MS.M5;
  const onTick = (p: number, t: number) => {
    if (!Number.isFinite(p) || p <= 0) return; const when = Number.isFinite(t) && t > 0 ? t : now(), bucket = Math.floor(when / M5) * M5; price = p; lastAt = now(); ticks++; state = 'live'; retry = 0;
    if (candle && candle.time === bucket) candle = { ...candle, high: Math.max(candle.high, p), low: Math.min(candle.low, p), close: p }; else if (!candle || bucket > candle.time) candle = { time: bucket, open: p, high: p, low: p, close: p };
  };
  const connect = () => {
    if (stopped) return; state = 'connecting';
    try {
      const s = make(`wss://ws.finnhub.io?token=${encodeURIComponent(o.apiKey)}`); sock = s;
      s.onopen = () => { s.send(JSON.stringify({ type: 'subscribe', symbol })); log(`ticks: subscribed to ${symbol}`); };
      s.onmessage = (e) => { try { const m = JSON.parse(String(e.data)) as { type?: string; data?: Array<{ p: number; t: number }>; msg?: string }; if (m.type === 'trade' && Array.isArray(m.data)) for (const d of m.data) onTick(Number(d.p), Number(d.t)); else if (m.type === 'error') { error = String(m.msg ?? 'error').slice(0, 120); state = 'error'; log(`ticks: ${error}`); } } catch { /* ignore a bad frame */ } };
      s.onerror = () => { error = 'connection error'; };
      s.onclose = () => { sock = null; if (stopped) return; if (state !== 'error') state = 'connecting'; const wait = Math.min(60_000, 2000 * 2 ** retry++); reconnect = timer(connect, wait); };
    } catch (e) { error = (e as Error).message; state = 'error'; reconnect = timer(connect, Math.min(60_000, 2000 * 2 ** retry++)); }
  };
  return {
    start() { if (!stopped) return; stopped = false; connect(); },
    stop() { stopped = true; if (reconnect) clearTimeout(reconnect); try { sock?.close(); } catch { /* closing */ } sock = null; state = 'off'; },
    latest() { if (!candle || !lastAt || now() - lastAt > silentMs) return null; return { price, at: lastAt, candle }; },
    status() { const silent = state === 'live' && now() - lastAt > silentMs; return { state: silent ? 'silent' : state, ticks, lastAt, ...(error ? { error } : {}) }; },
  };
}
