import { TF_MS, type Candle } from '@bwenge/engine';

/** The slice of the browser/Node WebSocket we use, so tests can stand in a fake. */
export interface WsLike { onopen: ((e: unknown) => void) | null; onmessage: ((e: { data: unknown }) => void) | null; onclose: ((e: unknown) => void) | null; onerror: ((e: unknown) => void) | null; send(data: string): void; close(): void }
export type WsFactory = (url: string) => WsLike;
export type TickInfo = { price: number; at: number; candle: Candle; /** The forming 1-minute candle, for the M1 chart. */ candle1?: Candle };
export interface TickFeed { /** Called on every new tick. Returns the way to stop listening. */ subscribe(cb: (t: TickInfo) => void): () => void; start(): void; stop(): void; /** The newest price and the forming M5 candle built from ticks, or null when ticks are not flowing. */ latest(): TickInfo | null; status(): { state: 'off' | 'connecting' | 'live' | 'silent' | 'error'; ticks: number; lastAt: number; error?: string } }
/** How to talk to one vendor's socket: where to connect, what to send to subscribe, and how to read a frame. */
export interface TickProtocol { name: string; url(): string; subscribe(vendorSymbols: string[]): string[]; parse(raw: string): { ticks: Array<{ s?: string; p: number; t: number }>; error?: string } }
/** Finnhub: trades for forex, metals and crypto; the key goes in the address. */
export const finnhubProtocol = (apiKey: string): TickProtocol => ({ name: 'finnhub', url: () => `wss://ws.finnhub.io?token=${encodeURIComponent(apiKey)}`, subscribe: (syms) => syms.map((symbol) => JSON.stringify({ type: 'subscribe', symbol })),
  parse(raw) { const m = JSON.parse(raw) as { type?: string; data?: Array<{ p: number; t: number; s?: string }>; msg?: string }; if (m.type === 'trade' && Array.isArray(m.data)) return { ticks: m.data.map((d) => ({ s: d.s, p: Number(d.p), t: Number(d.t) })) }; if (m.type === 'error') return { ticks: [], error: String(m.msg ?? 'error').slice(0, 120) }; return { ticks: [] }; } });
/** Coinbase's public market data feed: no account, no key. */
export const coinbaseProtocol: TickProtocol = { name: 'coinbase', url: () => 'wss://ws-feed.exchange.coinbase.com', subscribe: (syms) => [JSON.stringify({ type: 'subscribe', product_ids: syms, channels: ['ticker'] })],
  parse(raw) { const m = JSON.parse(raw) as { type?: string; price?: string; time?: string; product_id?: string; message?: string; reason?: string }; if (m.type === 'ticker') return { ticks: [{ s: m.product_id, p: Number(m.price), t: Date.parse(String(m.time)) }] }; if (m.type === 'error') return { ticks: [], error: String(m.message ?? m.reason ?? 'error').slice(0, 120) }; return { ticks: [] }; } };
/**
 * Binance's public market-data stream (no account, no key): the best bid and ask of a pair on every change. Used for PAX Gold (PAXGUSDT), the gold token
 * that moves with spot gold; `map` turns each mid price into what the chart should show (or null to skip it).
 */
export const binanceBookProtocol = (map: (symbol: string, mid: number, at: number) => number | null = (_s, m) => m, now: () => number = Date.now): TickProtocol => ({
  name: 'binance', url: () => 'wss://data-stream.binance.vision/stream?streams=paxgusdt@bookTicker', subscribe: () => [],
  parse(raw) {
    const m = JSON.parse(raw) as { data?: { s?: string; b?: string; a?: string }; s?: string; b?: string; a?: string; error?: { msg?: string } }, d = m.data ?? m;
    if (m.error) return { ticks: [], error: String(m.error.msg ?? 'error').slice(0, 120) };
    const bid = Number(d.b), ask = Number(d.a); if (!d.s || !(bid > 0) || !(ask > 0) || ask < bid) return { ticks: [] };
    const t = now(), p = map(d.s, (bid + ask) / 2, t); return p === null || !Number.isFinite(p) ? { ticks: [] } : { ticks: [{ s: d.s, p, t }] };
  },
});
interface HubOptions { /** Needed for Finnhub (and its price-endpoint fallback); not for Coinbase. */ apiKey?: string; protocol?: TickProtocol; ws?: WsFactory; now?: () => number; silentMs?: number; log?: (m: string) => void; setTimer?: typeof setTimeout; /** Free fallback: Finnhub's price endpoint, polled while a symbol's socket is silent and its market is open. */ rest?: { fetcher?: typeof fetch; everyMs?: number; isOpen?: (appSymbol: string) => boolean } }
export interface TickHub { feed(appSymbol: string): TickFeed; start(): void; stop(): void }

/**
 * Real-time prices from Finnhub's WebSocket (the key stays on the server): ONE socket carries every market. `symbols` maps the app's name to Finnhub's
 * (for example XAUUSD to OANDA:XAU_USD, BTCUSD to BINANCE:BTCUSDT). Each tick moves that market's price and builds its forming 5-minute candle.
 * If the socket drops it reconnects with a growing pause; if a market sends nothing for `silentMs` (closed, or not on the plan) its `latest()` returns null,
 * so the app quietly uses the slower data vendor for it.
 */
export function createTickHub(o: HubOptions & { symbols: Record<string, string> }): TickHub {
  const proto = o.protocol ?? finnhubProtocol(o.apiKey ?? ''), now = o.now ?? Date.now, silentMs = o.silentMs ?? 20_000, log = o.log ?? (() => {}), timer = o.setTimer ?? setTimeout, M5 = TF_MS.M5;
  const make: WsFactory = o.ws ?? ((url) => new (globalThis as unknown as { WebSocket: new (u: string) => WsLike }).WebSocket(url));
  const apps = Object.keys(o.symbols), byVendor = new Map(apps.map((a) => [o.symbols[a]!, a]));
  type S = { state: ReturnType<TickFeed['status']>['state']; ticks: number; lastAt: number; wsAt: number; price: number; candle: Candle | null; candle1: Candle | null; listeners: Set<(t: TickInfo) => void>; error?: string; restT: number; restFails: number; skipUntil: number };
  const st = new Map<string, S>(apps.map((a) => [a, { state: 'off', ticks: 0, lastAt: 0, wsAt: 0, price: 0, candle: null, candle1: null, listeners: new Set(), restT: 0, restFails: 0, skipUntil: 0 }]));
  let sock: WsLike | null = null, stopped = true, retry = 0, reconnect: ReturnType<typeof setTimeout> | null = null, restTimer: ReturnType<typeof setTimeout> | null = null;
  const setAll = (state: S['state']) => { for (const s of st.values()) s.state = state; };

  const onTick = (app: string, p: number, t: number, rest = false) => {
    const s = st.get(app); if (!s || !Number.isFinite(p) || p <= 0) return; const when = Number.isFinite(t) && t > 0 ? t : now(), bucket = Math.floor(when / M5) * M5;
    const wasLive = s.state === 'live' && s.lastAt > 0 && now() - s.lastAt <= silentMs; s.price = p; s.lastAt = now(); if (!rest) s.wsAt = s.lastAt; s.ticks++; s.state = 'live'; if (!rest) retry = 0;
    if (!wasLive) log(`ticks: ${app} live, ${rest ? 'price endpoint' : 'socket'} gave ${p} (${s.ticks} so far)`);
    const c = s.candle; if (c && c.time === bucket) s.candle = { ...c, high: Math.max(c.high, p), low: Math.min(c.low, p), close: p }; else if (!c || bucket > c.time) s.candle = { time: bucket, open: p, high: p, low: p, close: p };
    const b1 = Math.floor(when / TF_MS.M1) * TF_MS.M1, c1 = s.candle1; if (c1 && c1.time === b1) s.candle1 = { ...c1, high: Math.max(c1.high, p), low: Math.min(c1.low, p), close: p }; else if (!c1 || b1 > c1.time) s.candle1 = { time: b1, open: p, high: p, low: p, close: p };
    for (const l of s.listeners) l({ price: s.price, at: s.lastAt, candle: s.candle!, candle1: s.candle1! });
  };
  const connect = () => {
    if (stopped) return; setAll('connecting');
    try {
      const w = make(proto.url()); sock = w;
      w.onopen = () => { for (const msg of proto.subscribe([...byVendor.keys()])) w.send(msg); log(`ticks: subscribed to ${[...byVendor.keys()].join(', ')} (${proto.name})`); };
      w.onmessage = (e) => {
        try {
          const r = proto.parse(String(e.data));
          for (const d of r.ticks) { const app = d.s ? byVendor.get(d.s) : apps.length === 1 ? apps[0] : undefined; if (app) onTick(app, d.p, d.t); }
          if (r.error) { for (const s of st.values()) { s.error = r.error; s.state = 'error'; } log(`ticks: ${r.error}`); }
        } catch { /* ignore a bad frame */ }
      };
      w.onerror = () => { for (const s of st.values()) s.error = 'connection error'; };
      w.onclose = () => { sock = null; if (stopped) return; for (const s of st.values()) if (s.state !== 'error') s.state = 'connecting'; reconnect = timer(connect, Math.min(60_000, 2000 * 2 ** retry++)); };
    } catch (e) { for (const s of st.values()) { s.error = (e as Error).message; s.state = 'error'; } reconnect = timer(connect, Math.min(60_000, 2000 * 2 ** retry++)); }
  };
  // The free fallback: the price endpoint, only for a market whose socket is not delivering. A reading counts only when its own timestamp moved (a closed market repeats the last one).
  const restEvery = o.rest?.everyMs ?? 3000;
  const restPoll = async () => {
    if (stopped || !o.rest || !o.apiKey) return; let wait = restEvery;
    for (const app of apps) {
      const s = st.get(app)!; const live = s.wsAt > 0 && now() - s.wsAt <= silentMs, open = o.rest.isOpen ? o.rest.isOpen(app) : true; if (live || !open || now() < s.skipUntil) continue;
      try {
        const f = o.rest.fetcher ?? fetch, r = await f(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(o.symbols[app]!)}&token=${encodeURIComponent(o.apiKey)}`); const j = (await r.json().catch(() => null)) as { c?: number; t?: number } | null;
        if (r.ok && j && Number(j.c) > 0) { s.restFails = 0; if (Number(j.t) > s.restT) { s.restT = Number(j.t); onTick(app, Number(j.c), now(), true); } } else { s.restFails++; if (s.restFails >= 3) { s.skipUntil = now() + 300_000; s.restFails = 0; log(`ticks: price endpoint gave nothing for ${o.symbols[app]} (${r.status}); retrying in 5 minutes`); } }
      } catch { s.restFails++; if (s.restFails >= 3) { s.skipUntil = now() + 300_000; s.restFails = 0; } }
    }
    if (!stopped) restTimer = timer(() => void restPoll(), wait);
  };
  const facade = (app: string): TickFeed => ({
    subscribe(cb) { const s = st.get(app)!; s.listeners.add(cb); return () => { s.listeners.delete(cb); }; },
    start: () => hub.start(), stop: () => hub.stop(),
    latest() { const s = st.get(app); if (!s || !s.candle || !s.lastAt || now() - s.lastAt > silentMs) return null; return { price: s.price, at: s.lastAt, candle: s.candle, ...(s.candle1 ? { candle1: s.candle1 } : {}) }; },
    status() { const s = st.get(app)!, silent = s.state === 'live' && now() - s.lastAt > silentMs; return { state: silent ? 'silent' : s.state, ticks: s.ticks, lastAt: s.lastAt, ...(s.error ? { error: s.error } : {}) }; },
  });
  const hub: TickHub = {
    feed: (app) => facade(app),
    start() { if (!stopped) return; stopped = false; connect(); if (o.rest) restTimer = timer(() => void restPoll(), 3000); },
    stop() { stopped = true; if (reconnect) clearTimeout(reconnect); if (restTimer) clearTimeout(restTimer); try { sock?.close(); } catch { /* closing */ } sock = null; setAll('off'); },
  };
  return hub;
}

/** One market on its own socket (kept for simple uses and tests). */
export function createTickFeed(o: HubOptions & { symbol?: string }): TickFeed {
  const hub = createTickHub({ ...o, symbols: { XAUUSD: o.symbol ?? 'OANDA:XAU_USD' } }); return hub.feed('XAUUSD');
}
