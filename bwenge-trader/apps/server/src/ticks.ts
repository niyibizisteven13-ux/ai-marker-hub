import { TF_MS, type Candle } from '@bwenge/engine';

/** The slice of the browser/Node WebSocket we use, so tests can stand in a fake. */
export interface WsLike { onopen: ((e: unknown) => void) | null; onmessage: ((e: { data: unknown }) => void) | null; onclose: ((e: unknown) => void) | null; onerror: ((e: unknown) => void) | null; send(data: string): void; close(): void }
export type WsFactory = (url: string) => WsLike;
export type TickInfo = { price: number; at: number; candle: Candle };
export interface TickFeed { /** Called on every new tick. Returns the way to stop listening. */ subscribe(cb: (t: TickInfo) => void): () => void; start(): void; stop(): void; /** The newest price and the forming M5 candle built from ticks, or null when ticks are not flowing. */ latest(): TickInfo | null; status(): { state: 'off' | 'connecting' | 'live' | 'silent' | 'error'; ticks: number; lastAt: number; error?: string } }

/**
 * Real-time prices from Finnhub's WebSocket (the key stays on the server). Every trade tick moves the price and builds the forming 5-minute candle.
 * If the socket drops it reconnects with a growing pause; if nothing arrives for `silentMs` (market closed, or the symbol is not on the plan) `latest()` returns null
 * so the app quietly uses the slower data vendor instead.
 */
export function createTickFeed(o: { apiKey: string; symbol?: string; ws?: WsFactory; now?: () => number; silentMs?: number; log?: (m: string) => void; setTimer?: typeof setTimeout; /** Free fallback: Finnhub's price endpoint, polled every `restEveryMs` while the socket is silent and the market is open. */ rest?: { fetcher?: typeof fetch; everyMs?: number; isOpen?: () => boolean } }): TickFeed {
  const now = o.now ?? Date.now, symbol = o.symbol ?? 'OANDA:XAU_USD', silentMs = o.silentMs ?? 20_000, log = o.log ?? (() => {}), timer = o.setTimer ?? setTimeout;
  const make: WsFactory = o.ws ?? ((url) => new (globalThis as unknown as { WebSocket: new (u: string) => WsLike }).WebSocket(url));
  let sock: WsLike | null = null, state: ReturnType<TickFeed['status']>['state'] = 'off', ticks = 0, lastAt = 0, error: string | undefined, stopped = true, retry = 0, price = 0, candle: Candle | null = null, reconnect: ReturnType<typeof setTimeout> | null = null;
  const M5 = TF_MS.M5;
  const listeners = new Set<(t: TickInfo) => void>();
  let wsAt = 0;
  const onTick = (p: number, t: number, rest = false) => {
    if (!Number.isFinite(p) || p <= 0) return; const when = Number.isFinite(t) && t > 0 ? t : now(), bucket = Math.floor(when / M5) * M5; const wasLive = state === 'live' && lastAt > 0 && now() - lastAt <= silentMs; price = p; lastAt = now(); if (!rest) wsAt = lastAt; ticks++; state = 'live'; retry = 0; if (!wasLive) log(`ticks: live, ${rest ? 'price endpoint' : 'socket'} gave ${p} (${ticks} so far)`);
    if (candle && candle.time === bucket) candle = { ...candle, high: Math.max(candle.high, p), low: Math.min(candle.low, p), close: p }; else if (!candle || bucket > candle.time) candle = { time: bucket, open: p, high: p, low: p, close: p };
    for (const l of listeners) l({ price, at: lastAt, candle: candle! });
  };
  // The free fallback: the price endpoint, only while the socket is not delivering. A reading counts only when its own timestamp moved (a closed market repeats the last one).
  let restTimer: ReturnType<typeof setTimeout> | null = null, restFails = 0, restT = 0; const restEvery = o.rest?.everyMs ?? 2000;
  const restPoll = async () => {
    if (stopped || !o.rest) return; let wait = restEvery;
    try {
      const live = wsAt > 0 && now() - wsAt <= silentMs; const open = o.rest.isOpen ? o.rest.isOpen() : true;
      if (!live && open) { const f = o.rest.fetcher ?? fetch, r = await f(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(symbol)}&token=${encodeURIComponent(o.apiKey)}`); const j = (await r.json().catch(() => null)) as { c?: number; t?: number } | null;
        if (r.ok && j && Number(j.c) > 0) { restFails = 0; if (Number(j.t) > restT) { restT = Number(j.t); onTick(Number(j.c), now(), true); } } else { restFails++; if (restFails === 3) log(`ticks: price endpoint gave nothing for ${symbol} (${r.status}); retrying every 5 minutes`); } }
    } catch { restFails++; }
    if (restFails >= 3) wait = 300_000; if (!stopped) restTimer = timer(() => void restPoll(), wait);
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
    subscribe(cb) { listeners.add(cb); return () => { listeners.delete(cb); }; },
    start() { if (!stopped) return; stopped = false; connect(); if (o.rest) restTimer = timer(() => void restPoll(), 3000); },
    stop() { stopped = true; if (reconnect) clearTimeout(reconnect); if (restTimer) clearTimeout(restTimer); try { sock?.close(); } catch { /* closing */ } sock = null; state = 'off'; },
    latest() { if (!candle || !lastAt || now() - lastAt > silentMs) return null; return { price, at: lastAt, candle }; },
    status() { const silent = state === 'live' && now() - lastAt > silentMs; return { state: silent ? 'silent' : state, ticks, lastAt, ...(error ? { error } : {}) }; },
  };
}
