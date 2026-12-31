import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { isSymbolId, priceText, sourceOf, specOf, SYMBOL_IDS, type Move, type SymbolId } from '@bwenge/data';
import type { Signal } from '@bwenge/engine';
import { DEFAULT_SETTINGS, isActive, type LoggedSignal, type Settings } from '@bwenge/core';
import { readSaved, writeSaved } from './saved.js';
import { signedOut } from './net.js';

export interface TrackRecord { trades: number; wins: number; winRate: number; avgR: number; days: number; reliable: boolean }
export interface MarketSignal { id: string; direction: 'long' | 'short'; status: string; time: number; entry: number; stop: number; targets: number[]; rr: number; full: Signal }
export interface MarketRow { id: SymbolId; price: number | null; change: number | null; spark: number[]; bias: 'up' | 'down' | 'range' | null; signal: MarketSignal | null; /** There is a live signal here that this person has not opened. */ locked?: boolean; record: TrackRecord | null; at: number | null; open: boolean }
export interface NewsItem { id: string; title: string; source: string; time: number; url: string | null; tags: string[]; level: 1 | 2 | 3; /** A picture can be asked for. */ pic?: boolean; /** What the AI expects it to move. */ read?: { moves: Move[]; why: string; /** What news like this did before, as measured by the server. */ past?: { symbol: string; size: number; n: number } } }
/** A market that went much further than usual, and what was behind it. */
export interface Moved { id: string; symbol: string; at: number; pct: number; /** It went along with this market. */ with?: string; why?: string; sure?: 'likely' | 'possible'; source?: string; url?: string | null }
export interface NewsEvent { time: number; title: string; country: string; impact: string; forecast?: string; previous?: string; /** What this number is, for the ones with a plain rule. */ about?: { key: string; name: string; what: string; higher: Move[]; rank: 1 | 2 | 3; past?: Array<{ month: string; value: number }>; actual?: number } }
export interface News { items: NewsItem[]; events: NewsEvent[]; at: number; moved?: Moved[] }

/** A price in its market's own decimals. */
export const px = (symbol: string | undefined, n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) ? '–' : priceText(specOf(symbol).id, n, true));
export const sidePct = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(2)}%`;
/** How long ago, as short as it can be: now, 4m, 2h, 3d. */
export const ago = (t: number, now = Date.now()) => { const m = Math.max(0, Math.floor((now - t) / 60_000)); return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`; };
/** A market's own past signals in one line, never dressed up. */
export const recordText = (r: TrackRecord | null) => (!r || r.trades < 1 ? 'Not measured yet' : r.reliable ? `${Math.round(r.winRate * 100)}% of ${r.trades} won, ${r.avgR >= 0 ? '+' : '−'}${Math.abs(r.avgR).toFixed(2)}R each` : `Only ${r.trades} past trades`);
/** Live signals, best measured record first; unmeasured ones last. */
export const liveCalls = (rows: MarketRow[] | null) => (rows ?? []).filter((r) => r.signal && r.open).sort((a, b) => score(b) - score(a) || b.signal!.time - a.signal!.time);
/** Markets with a live signal this person has not opened. */
export const lockedCalls = (rows: MarketRow[] | null) => (rows ?? []).filter((r) => r.locked && r.open);
const score = (r: MarketRow) => (r.record?.reliable ? r.record.avgR : -9);

/** True while this browser runs the same rules as the server's board: the standard ones, on its timeframe. Account size, risk and looks do not change a signal. */
export const sameRules = (s: Settings) => { const rules = (x: Settings) => JSON.stringify(Object.entries({ ...DEFAULT_SETTINGS, ...x, accountSize: 0, riskPercent: 0, showEma: false, spread: 0 }).sort(([a], [b]) => a.localeCompare(b))); return rules(s) === rules(DEFAULT_SETTINGS); };
/** The chart and the markets list never disagree: the server's live signal is always on the chart, and with the same rules it is the only live one (this browser sees less history and no news). */
export function oneTruth(log: LoggedSignal[], called: Signal | null, same: boolean): LoggedSignal[] {
  const kept = same ? log.filter((l) => !isActive(l.signal) || l.signal.id === called?.id) : log;
  return called && !kept.some((l) => l.signal.id === called.id) ? [...kept, { signal: called, seenAt: called.time, source: 'live' }] : kept;
}

/** One shared poll per route, only while something shows it and the tab is visible. */
function poller<T>(url: string, everyMs: number, name: string, asSaved: (x: T) => T) {
  // The last answer of the previous visit is there before the first frame.
  let data: T | null = (() => { const x = readSaved<T>(name); return x && typeof x === 'object' ? asSaved(x) : null; })(), savedAt = 0, timer: ReturnType<typeof setInterval> | undefined, off = false; const subs = new Set<() => void>();
  const load = async () => { if (off || document.hidden) return; try { const r = await fetch(url); signedOut(r); if (r.status === 404 || r.status === 503) { off = true; clearInterval(timer); return; } if (!r.ok) return; data = await r.json() as T; subs.forEach((f) => f()); if (Date.now() - savedAt > 30_000) { savedAt = Date.now(); writeSaved(name, data); } } catch { /* keep the last answer */ } };
  const wake = () => { if (!document.hidden) void load(); };
  const subscribe = (f: () => void) => { subs.add(f); if (subs.size === 1) { off = false; void load(); timer = setInterval(() => void load(), everyMs); document.addEventListener('visibilitychange', wake); } return () => { subs.delete(f); if (!subs.size) { clearInterval(timer); document.removeEventListener('visibilitychange', wake); } }; };
  return { subscribe, load, get: () => data };
}
const none = () => () => {}, nil = () => null;
const board = poller<{ markets?: MarketRow[] }>('/api/markets', 5_000, 'markets', (x) => ({ ...x, markets: Array.isArray(x.markets) ? x.markets.map((r) => ({ ...r, signal: null, locked: false })) : undefined })) /* a saved signal is never offered as a live one */, wire = poller<News>('/api/news', 5_000, 'news', (x) => x);
export const reloadMarkets = () => board.load();
export const useMarkets = (on: boolean): MarketRow[] | null => { const d = useSyncExternalStore(on ? board.subscribe : none, on ? board.get : nil); return Array.isArray(d?.markets) ? d.markets : null; };
export const useNews = (on: boolean): News | null => { const d = useSyncExternalStore(on ? wire.subscribe : none, on ? wire.get : nil); return Array.isArray(d?.items) ? { ...d, events: d.events ?? [] } : null; };

/** Every market's live price from one stream, open while something shows it and the tab is visible. Each row listens to its own market only. */
export const livePrices = (() => {
  const last = new Map<string, number>(), subs = new Map<string, Set<() => void>>(); let es: EventSource | null = null, n = 0;
  const sync = () => { const want = n > 0 && !document.hidden && typeof EventSource !== 'undefined'; if (want && !es) { es = new EventSource('/api/prices/stream'); es.onmessage = (e) => { try { for (const [id, p] of Object.entries(JSON.parse(e.data as string) as Record<string, number>)) if (p > 0 && last.get(id) !== p) { last.set(id, p); subs.get(id)?.forEach((f) => f()); } } catch { /* a broken line */ } }; } else if (!want && es) { es.close(); es = null; last.clear(); } };
  return { get: (id: string) => last.get(id) ?? null, subscribe: (id: string, f: () => void) => { const s = subs.get(id) ?? new Set(); subs.set(id, s); s.add(f); if (n++ === 0) document.addEventListener('visibilitychange', sync); sync(); return () => { s.delete(f); if (--n === 0) { document.removeEventListener('visibilitychange', sync); setTimeout(sync, 1000); } }; } };
})();
export const useLivePrice = (id: SymbolId, on: boolean): number | null => { const sub = useCallback((f: () => void) => (on ? livePrices.subscribe(id, f) : () => {}), [id, on]); return useSyncExternalStore(sub, () => (on ? livePrices.get(id) : null), nil); };
/** Today's change at the price of this moment (the board measures it every few seconds). */
export const liveChange = (r: Pick<MarketRow, 'price' | 'change'> | undefined, p: number | null): number | null => (!r || r.change === null || r.price === null ? null : p === null ? r.change : (p / (r.price / (1 + r.change / 100)) - 1) * 100);
/** The markets this server really has a feed for; without a server, the ones that need no switch. */
export const offered = (rows: MarketRow[] | null): SymbolId[] => { const have = rows ? new Set(rows.map((r) => r.id)) : null; return SYMBOL_IDS.filter((id) => (have ? have.has(id) : !!sourceOf(id))); };

const KEY = 'bwenge.stars.v1'; let stars: SymbolId[] = (() => { try { const a = JSON.parse(localStorage.getItem(KEY) ?? 'null') as unknown; return Array.isArray(a) ? a.filter(isSymbolId) : ['XAUUSD', 'BTCUSD', 'EURUSD']; } catch { return ['XAUUSD', 'BTCUSD', 'EURUSD']; } })();
const starSubs = new Set<() => void>();
export const loadStars = () => stars;
export const toggleStar = (id: SymbolId) => { stars = stars.includes(id) ? stars.filter((x) => x !== id) : [...stars, id]; try { localStorage.setItem(KEY, JSON.stringify(stars)); } catch { /* ignore */ } starSubs.forEach((f) => f()); };
export const onStars = (f: () => void) => { starSubs.add(f); return () => { starSubs.delete(f); }; };
export const useStars = () => useSyncExternalStore(onStars, loadStars);

/** Marks the news as seen, so the rail can show a dot only when something new arrived. */
const SEEN = 'bwenge.news.seen';
export const newsSeen = () => { try { return Number(localStorage.getItem(SEEN)) || 0; } catch { return 0; } };
export function useMarkSeen(newest: number | undefined) { useEffect(() => { if (newest) try { localStorage.setItem(SEEN, String(newest)); } catch { /* ignore */ } }, [newest]); }
