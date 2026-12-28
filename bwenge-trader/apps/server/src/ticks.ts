import { TF_MS, type Candle } from '@bwenge/engine';

/** The slice of the browser/Node WebSocket we use, so tests can stand in a fake. */
export interface WsLike { onopen: ((e: unknown) => void) | null; onmessage: ((e: { data: unknown }) => void) | null; onclose: ((e: unknown) => void) | null; onerror: ((e: unknown) => void) | null; send(data: string): void; close(): void }
export type WsFactory = (url: string) => WsLike;
export type TickInfo = { price: number; at: number; candle: Candle; /** The forming 1-minute candle, for the M1 chart. */ candle1?: Candle; /** Between bid and ask, when the vendor gives both. */ spread?: number };
export interface TickFeed { /** Called on every new tick. Returns the way to stop listening. */ subscribe(cb: (t: TickInfo) => void): () => void; start(): void; stop(): void; /** The newest price and the forming M5 candle built from ticks, or null when ticks are not flowing. */ latest(): TickInfo | null; status(): { state: 'off' | 'connecting' | 'live' | 'silent' | 'error'; ticks: number; lastAt: number; error?: string } }
/** How to talk to one vendor's socket: where to connect, what to send to subscribe, and how to read a frame. */
export interface TickProtocol { name: string; /** Sent now and then so the vendor keeps the line open; its answer proves the line is alive. */ ping?: string; url(): string; subscribe(vendorSymbols: string[]): string[]; parse(raw: string): { ticks: Array<{ s?: string; p: number; t: number; /** Bid to ask. */ w?: number }>; minute?: { s: string; c: Candle }; error?: string } }
const mid = (bid: unknown, ask: unknown): number | null => { const b = Number(bid), a = Number(ask); return b > 0 && a > 0 && a >= b ? Number(((a + b) / 2).toPrecision(10)) : null; };
/** Hyperliquid's public stream (no account, no key): the best bid and ask of every market on each change; the price is the middle. */
export const hyperliquidProtocol: TickProtocol = { name: 'hyperliquid', url: () => 'wss://api.hyperliquid.xyz/ws', subscribe: (syms) => syms.flatMap((coin) => [{ type: 'bbo', coin }, { type: 'candle', coin, interval: '1m' }].map((subscription) => JSON.stringify({ method: 'subscribe', subscription }))), ping: JSON.stringify({ method: 'ping' }),
  parse(raw) {
    const m = JSON.parse(raw) as { channel?: string; data?: { coin?: string; time?: number; bbo?: Array<{ px?: string } | null> } | string };
    if (m.channel === 'error') return { ticks: [], error: String(m.data ?? 'error').slice(0, 120) }; if (m.channel === 'candle') { const c = m.data as unknown as Record<string, string | number>, n = (k: string) => Number(c[k]); return { ticks: [], minute: { s: String(c.s), c: { time: n('t'), open: n('o'), high: n('h'), low: n('l'), close: n('c'), volume: n('v') } } }; } if (m.channel !== 'bbo' || typeof m.data !== 'object') return { ticks: [] };
    const [b, a] = m.data.bbo ?? [], p = mid(b?.px, a?.px); return p === null ? { ticks: [] } : { ticks: [{ s: m.data.coin, p, t: Number(m.data.time), w: Number((Number(a!.px) - Number(b!.px)).toPrecision(8)) }] };
  } };
/** Kraken's public stream of currency pairs. Used only when the owner turned it on (see kraken.ts in the data package). */
export const krakenProtocol: TickProtocol = { name: 'kraken', url: () => 'wss://ws.kraken.com/v2', subscribe: (syms) => [JSON.stringify({ method: 'subscribe', params: { channel: 'ticker', symbol: syms, event_trigger: 'bbo' } })], ping: JSON.stringify({ method: 'ping' }),
  parse(raw) {
    const m = JSON.parse(raw) as { channel?: string; data?: Array<{ symbol?: string; bid?: number; ask?: number; timestamp?: string }>; success?: boolean; error?: string }; if (m.success === false) return { ticks: [], error: String(m.error ?? 'error').slice(0, 120) };
    return { ticks: m.channel === 'ticker' ? (m.data ?? []).flatMap((d) => { const p = mid(d.bid, d.ask); return p === null ? [] : [{ s: d.symbol, p, t: Date.parse(String(d.timestamp)) }]; }) : [] };
  } };
interface HubOptions { protocol: TickProtocol; ws?: WsFactory; now?: () => number; /** After this long without a tick a market counts as quiet. */ silentMs?: number; log?: (m: string) => void; setTimer?: typeof setTimeout; /** Ticks outside a market's hours are left out. */ isOpen?: (appSymbol: string, t: number) => boolean; pingMs?: number; /** The exchange's own 1-minute candle, on every change. */ onMinute?: (appSymbol: string, c: Candle) => void; onLine?: (up: boolean) => void }
export interface TickHub { feed(appSymbol: string): TickFeed; start(): void; stop(): void }

/**
 * Real-time prices: ONE socket carries every market of a vendor. `symbols` maps the app's name to the vendor's (XAUUSD to xyz:GOLD). Each tick moves that
 * market's price and builds its forming 1- and 5-minute candles. If the line drops, or goes dead without saying so, it reconnects with a growing pause.
 */
export function createTickHub(o: HubOptions & { symbols: Record<string, string> }): TickHub {
  const proto = o.protocol, now = o.now ?? Date.now, silentMs = o.silentMs ?? 120_000, pingMs = o.pingMs ?? 20_000, log = o.log ?? (() => {}), timer = o.setTimer ?? setTimeout, M5 = TF_MS.M5;
  const make: WsFactory = o.ws ?? ((url) => new (globalThis as unknown as { WebSocket: new (u: string) => WsLike }).WebSocket(url));
  const apps = Object.keys(o.symbols), byVendor = new Map(apps.map((a) => [o.symbols[a]!, a]));
  type S = { state: ReturnType<TickFeed['status']>['state']; ticks: number; lastAt: number; price: number; width?: number; candle: Candle | null; candle1: Candle | null; listeners: Set<(t: TickInfo) => void>; error?: string };
  const st = new Map<string, S>(apps.map((a) => [a, { state: 'off', ticks: 0, lastAt: 0, price: 0, candle: null, candle1: null, listeners: new Set() }]));
  let sock: WsLike | null = null, stopped = true, retry = 0, reconnect: ReturnType<typeof setTimeout> | null = null, beat: ReturnType<typeof setInterval> | null = null, heardAt = 0;
  const setAll = (state: S['state']) => { for (const s of st.values()) s.state = state; };

  const onTick = (app: string, p: number, t: number, w?: number) => {
    const s = st.get(app); if (!s || !Number.isFinite(p) || p <= 0) return; const when = Number.isFinite(t) && t > 0 ? t : now(); if (o.isOpen && !o.isOpen(app, when)) return; const bucket = Math.floor(when / M5) * M5;
    const wasLive = s.state === 'live' && s.lastAt > 0 && now() - s.lastAt <= silentMs; s.price = p; s.width = w; s.lastAt = now(); s.ticks++; s.state = 'live'; retry = 0;
    if (!wasLive) log(`ticks: ${app} live, socket gave ${p} (${s.ticks} so far)`);
    const c = s.candle; if (c && c.time === bucket) s.candle = { ...c, high: Math.max(c.high, p), low: Math.min(c.low, p), close: p }; else if (!c || bucket > c.time) s.candle = { time: bucket, open: p, high: p, low: p, close: p };
    const b1 = Math.floor(when / TF_MS.M1) * TF_MS.M1, c1 = s.candle1; if (c1 && c1.time === b1) s.candle1 = { ...c1, high: Math.max(c1.high, p), low: Math.min(c1.low, p), close: p }; else if (!c1 || b1 > c1.time) s.candle1 = { time: b1, open: p, high: p, low: p, close: p };
    for (const l of s.listeners) l({ price: s.price, at: s.lastAt, candle: s.candle!, candle1: s.candle1!, ...(w !== undefined && w >= 0 ? { spread: w } : {}) });
  };
  const connect = () => {
    if (stopped) return; setAll('connecting');
    try {
      const w = make(proto.url()); sock = w;
      heardAt = now(); w.onopen = () => { for (const msg of proto.subscribe([...byVendor.keys()])) w.send(msg); o.onLine?.(true); log(`ticks: subscribed to ${byVendor.size} markets (${proto.name})`); };
      w.onmessage = (e) => {
        heardAt = now();
        try {
          const r = proto.parse(String(e.data));
          for (const d of r.ticks) { const app = d.s ? byVendor.get(d.s) : apps.length === 1 ? apps[0] : undefined; if (app) onTick(app, d.p, d.t, d.w); }
          if (r.minute && Number.isFinite(r.minute.c.time) && r.minute.c.close > 0) { const app = byVendor.get(r.minute.s); if (app) o.onMinute?.(app, r.minute.c); }
          if (r.error) { for (const s of st.values()) { s.error = r.error; s.state = 'error'; } log(`ticks: ${r.error}`); }
        } catch { /* ignore a bad frame */ }
      };
      w.onerror = () => { for (const s of st.values()) s.error = 'connection error'; };
      w.onclose = () => { if (sock === w) sock = null; o.onLine?.(false); if (stopped) return; for (const s of st.values()) if (s.state !== 'error') s.state = 'connecting'; reconnect = timer(connect, Math.min(60_000, 2000 * 2 ** retry++)); };
    } catch (e) { for (const s of st.values()) { s.error = (e as Error).message; s.state = 'error'; } reconnect = timer(connect, Math.min(60_000, 2000 * 2 ** retry++)); }
  };
  // A line can die without closing: ping it, and start over when nothing (not even the answer) has come back for three pings.
  const beatNow = () => { const w = sock; if (stopped || !w) return; if (now() - heardAt > pingMs * 3) { log(`ticks: ${proto.name} went dead, reconnecting`); const shut = w.onclose; w.onclose = null; try { w.close(); } catch { /* already gone */ } shut?.({}); return; } if (proto.ping) try { w.send(proto.ping); } catch { /* not open yet */ } };
  const facade = (app: string): TickFeed => ({
    subscribe(cb) { const s = st.get(app)!; s.listeners.add(cb); return () => { s.listeners.delete(cb); }; },
    start: () => hub.start(), stop: () => hub.stop(),
    latest() { const s = st.get(app); if (!s || !s.candle || !s.lastAt || now() - s.lastAt > silentMs) return null; return { price: s.price, at: s.lastAt, candle: s.candle, ...(s.candle1 ? { candle1: s.candle1 } : {}), ...(s.width !== undefined ? { spread: s.width } : {}) }; },
    status() { const s = st.get(app)!, silent = s.state === 'live' && now() - s.lastAt > silentMs; return { state: silent ? 'silent' : s.state, ticks: s.ticks, lastAt: s.lastAt, ...(s.error ? { error: s.error } : {}) }; },
  });
  const hub: TickHub = {
    feed: (app) => facade(app),
    start() { if (!stopped) return; stopped = false; connect(); beat = setInterval(beatNow, pingMs); beat.unref?.(); },
    stop() { stopped = true; if (reconnect) clearTimeout(reconnect); if (beat) clearInterval(beat); try { sock?.close(); } catch { /* closing */ } sock = null; setAll('off'); },
  };
  return hub;
}
