import { useEffect, useSyncExternalStore } from 'react';
import { isSymbolId, priceText, specOf, type SymbolId } from '@bwenge/data';
import type { Signal } from '@bwenge/engine';
import { DEFAULT_SETTINGS, isActive, type LoggedSignal, type Settings } from '@bwenge/core';

export interface TrackRecord { trades: number; wins: number; winRate: number; avgR: number; days: number; reliable: boolean }
export interface MarketSignal { id: string; direction: 'long' | 'short'; status: string; time: number; entry: number; stop: number; targets: number[]; rr: number; full: Signal }
export interface MarketRow { id: SymbolId; price: number | null; change: number | null; spark: number[]; bias: 'up' | 'down' | 'range' | null; signal: MarketSignal | null; record: TrackRecord | null; at: number | null; open: boolean }
export interface NewsItem { id: string; title: string; source: string; time: number; url: string | null; tags: string[]; level: 1 | 2 | 3 }
export interface NewsEvent { time: number; title: string; country: string; impact: string; forecast?: string; previous?: string }
export interface News { items: NewsItem[]; events: NewsEvent[]; at: number }

/** A price in its market's own decimals. */
export const px = (symbol: string | undefined, n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) ? '–' : priceText(specOf(symbol).id, n, true));
export const sidePct = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(2)}%`;
/** How long ago, as short as it can be: now, 4m, 2h, 3d. */
export const ago = (t: number, now = Date.now()) => { const m = Math.max(0, Math.floor((now - t) / 60_000)); return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`; };
/** A market's own past signals in one line, never dressed up. */
export const recordText = (r: TrackRecord | null) => (!r || r.trades < 1 ? 'Not measured yet' : r.reliable ? `${Math.round(r.winRate * 100)}% of ${r.trades} won, ${r.avgR >= 0 ? '+' : '−'}${Math.abs(r.avgR).toFixed(2)}R each` : `Only ${r.trades} past trades`);
/** Live signals, best measured record first; unmeasured ones last. */
export const liveCalls = (rows: MarketRow[] | null) => (rows ?? []).filter((r) => r.signal && r.open).sort((a, b) => score(b) - score(a) || b.signal!.time - a.signal!.time);
const score = (r: MarketRow) => (r.record?.reliable ? r.record.avgR : -9);

/** True while this browser runs the same rules as the server's board: the standard ones, on its timeframe. Account size, risk and looks do not change a signal. */
export const sameRules = (s: Settings) => { const rules = (x: Settings) => JSON.stringify(Object.entries({ ...DEFAULT_SETTINGS, ...x, accountSize: 0, riskPercent: 0, showEma: false, spread: 0 }).sort(([a], [b]) => a.localeCompare(b))); return rules(s) === rules(DEFAULT_SETTINGS); };
/** The chart and the markets list never disagree: the server's live signal is always on the chart, and with the same rules it is the only live one (this browser sees less history and no news). */
export function oneTruth(log: LoggedSignal[], called: Signal | null, same: boolean): LoggedSignal[] {
  const kept = same ? log.filter((l) => !isActive(l.signal) || l.signal.id === called?.id) : log;
  return called && !kept.some((l) => l.signal.id === called.id) ? [...kept, { signal: called, seenAt: called.time, source: 'live' }] : kept;
}

/** One shared poll per route, only while something shows it and the tab is visible. */
function poller<T>(url: string, everyMs: number) {
  let data: T | null = null, timer: ReturnType<typeof setInterval> | undefined, off = false; const subs = new Set<() => void>();
  const load = async () => { if (off || document.hidden) return; try { const r = await fetch(url); if (r.status === 404 || r.status === 503) { off = true; clearInterval(timer); return; } if (!r.ok) return; data = await r.json() as T; subs.forEach((f) => f()); } catch { /* keep the last answer */ } };
  const wake = () => { if (!document.hidden) void load(); };
  const subscribe = (f: () => void) => { subs.add(f); if (subs.size === 1) { off = false; void load(); timer = setInterval(() => void load(), everyMs); document.addEventListener('visibilitychange', wake); } return () => { subs.delete(f); if (!subs.size) { clearInterval(timer); document.removeEventListener('visibilitychange', wake); } }; };
  return { subscribe, get: () => data };
}
const none = () => () => {}, nil = () => null;
const board = poller<{ markets?: MarketRow[] }>('/api/markets', 5_000), wire = poller<News>('/api/news', 15_000);
export const useMarkets = (on: boolean): MarketRow[] | null => { const d = useSyncExternalStore(on ? board.subscribe : none, on ? board.get : nil); return Array.isArray(d?.markets) ? d.markets : null; };
export const useNews = (on: boolean): News | null => { const d = useSyncExternalStore(on ? wire.subscribe : none, on ? wire.get : nil); return Array.isArray(d?.items) ? { ...d, events: d.events ?? [] } : null; };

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
