import type { WsFactory, WsLike } from './ticks.js';

/** The order book and the last trades of one market, as the exchange publishes them. */
export interface BookView { at: number; /** Price and size, best first. */ bids: Array<[number, number]>; asks: Array<[number, number]>; /** Newest first: time, price, size, 1 for a buy. */ trades: Array<[number, number, number, 1 | -1]> }
export interface BookFeed { watch(coin: string, cb: (b: BookView) => void): () => void; stop(): void; watching(): string[] }
const side = (x: unknown): Array<[number, number]> => (Array.isArray(x) ? x.slice(0, 20).flatMap((l): Array<[number, number]> => { const p = Number(l?.px), s = Number(l?.sz); return p > 0 && s > 0 ? [[p, s]] : []; }) : []);
const KEEP = 40;

/** One line to the exchange, open only while someone is looking at a book. A market is let go a few seconds after its last viewer leaves. */
export function createBookFeed(o: { ws?: WsFactory; now?: () => number; url?: string; log?: (m: string) => void; everyMs?: number; lingerMs?: number } = {}): BookFeed {
  const now = o.now ?? Date.now, log = o.log ?? (() => {}), every = o.everyMs ?? 200, linger = o.lingerMs ?? 8_000, make: WsFactory = o.ws ?? ((u) => new (globalThis as unknown as { WebSocket: new (u: string) => WsLike }).WebSocket(u));
  type M = { view: BookView; subs: Set<(b: BookView) => void>; bye: ReturnType<typeof setTimeout> | null; timer: ReturnType<typeof setTimeout> | null; seen: Set<number> }; const all = new Map<string, M>(); let sock: WsLike | null = null, up = false, retry = 0, again: ReturnType<typeof setTimeout> | null = null, beat: ReturnType<typeof setInterval> | null = null, heard = 0;
  const ask = (method: 'subscribe' | 'unsubscribe', coin: string) => { if (up) for (const type of ['l2Book', 'trades']) try { sock?.send(JSON.stringify({ method, subscription: { type, coin } })); } catch { /* the line just dropped */ } };
  const flush = (m: M) => { if (!m.timer) m.timer = setTimeout(() => { m.timer = null; for (const f of m.subs) f(m.view); }, every); };
  const read = (raw: string) => {
    const j = JSON.parse(raw) as { channel?: string; data?: any };
    if (j.channel === 'l2Book') { const m = all.get(String(j.data?.coin)); if (!m) return; m.view = { ...m.view, at: Number(j.data.time) || now(), bids: side(j.data.levels?.[0]), asks: side(j.data.levels?.[1]) }; flush(m); }
    else if (j.channel === 'trades' && Array.isArray(j.data)) for (const t of j.data) { const m = all.get(String(t?.coin)), p = Number(t?.px), s = Number(t?.sz), id = Number(t?.tid); if (!m || !(p > 0) || !(s > 0) || m.seen.has(id)) continue; m.seen.add(id); if (m.seen.size > 400) m.seen = new Set([...m.seen].slice(-200)); m.view = { ...m.view, trades: [[Number(t.time) || now(), p, s, t.side === 'B' ? 1 : -1] as BookView['trades'][number], ...m.view.trades].sort((a, b) => b[0] - a[0]).slice(0, KEEP) }; flush(m); }
  };
  const shut = () => { if (beat) clearInterval(beat); beat = null; if (again) clearTimeout(again); again = null; const w = sock; sock = null; up = false; if (w) { w.onclose = null; try { w.close(); } catch { /* already gone */ } } };
  const lost = () => { sock = null; up = false; if (beat) clearInterval(beat); beat = null; if (all.size) again = setTimeout(open, Math.min(30_000, 1000 * 2 ** retry++)); };
  const open = () => {
    if (sock || !all.size) return; try { const w = make(o.url ?? 'wss://api.hyperliquid.xyz/ws'); sock = w; heard = now();
      w.onopen = () => { up = true; retry = 0; for (const c of all.keys()) ask('subscribe', c); }; w.onmessage = (e) => { heard = now(); try { read(String(e.data)); } catch { /* a bad frame */ } }; w.onerror = () => {}; w.onclose = () => { if (sock === w) lost(); };
      beat = setInterval(() => { if (now() - heard > 45_000) { log('book: the line went dead, reconnecting'); w.onclose = null; try { w.close(); } catch { /* already gone */ } lost(); } else if (up) try { w.send('{"method":"ping"}'); } catch { /* closing */ } }, 15_000); beat.unref?.();
    } catch { lost(); }
  };
  return {
    watch(coin, cb) {
      let m = all.get(coin); if (!m) { m = { view: { at: 0, bids: [], asks: [], trades: [] }, subs: new Set(), bye: null, timer: null, seen: new Set() }; all.set(coin, m); ask('subscribe', coin); } const mine = m; if (mine.bye) { clearTimeout(mine.bye); mine.bye = null; } mine.subs.add(cb); if (!sock && !again) open(); if (mine.view.at) cb(mine.view);
      return () => { if (!mine.subs.delete(cb) || mine.subs.size) return; mine.bye = setTimeout(() => { if (mine.timer) clearTimeout(mine.timer); ask('unsubscribe', coin); all.delete(coin); if (!all.size) shut(); }, linger); mine.bye.unref?.(); };
    },
    stop() { for (const m of all.values()) { if (m.bye) clearTimeout(m.bye); if (m.timer) clearTimeout(m.timer); } all.clear(); shut(); }, watching: () => [...all.keys()],
  };
}
