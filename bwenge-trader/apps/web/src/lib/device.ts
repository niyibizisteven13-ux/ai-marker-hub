import { TF_MS, type Candle, type Timeframe } from '@bwenge/engine';
import type { SymbolId } from '@bwenge/data';
import { tidy } from './useOlder.js';
export { readSaved, writeSaved } from './saved.js';

/**
 * What this device keeps so that the app opens at once: the last candles of the markets a person looked at, and the last answer of the shared
 * lists. Market data only, nothing personal. Whatever comes from here is shown as saved, never as live, and never makes a signal.
 */
export type Kept = Partial<Record<Timeframe, Candle[]>>;
interface Row { k: string; at: number; c: Candle[] }
const MAX_AGE = 30 * 86_400_000, MAX_ROWS = 240, mem = new Map<string, Row>(), queue = new Map<string, Row>();
/** Lists that came from the device. */
const marks = new WeakSet<Candle[]>(); export const isSaved = (c: Candle[] | undefined) => !!c && marks.has(c);
let opening: Promise<IDBDatabase | null> | null = null, timer: ReturnType<typeof setTimeout> | null = null;

const db = () => (opening ??= new Promise((ok) => {
  if (typeof indexedDB === 'undefined') return ok(null);
  try { const r = indexedDB.open('fidxtrade', 1); r.onupgradeneeded = () => { r.result.createObjectStore('candles', { keyPath: 'k' }); }; r.onsuccess = () => ok(r.result); r.onerror = r.onblocked = () => ok(null); } catch { ok(null); }
}));
const KEEP: Timeframe[] = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1'];

/** Writes what is waiting. Called shortly after new candles, and at once when the app is put away. */
export function flush() {
  if (timer) clearTimeout(timer); timer = null; const rows = [...queue.values()]; queue.clear(); if (!rows.length) return;
  void db().then((d) => { try { const s = d?.transaction('candles', 'readwrite').objectStore('candles'); for (const r of rows) s?.put(r); } catch { /* storage full or off */ } });
}
export function remember(symbol: SymbolId, tf: Timeframe, c: Candle[], now = Date.now()) {
  if (!KEEP.includes(tf) || !c.length) return; const row: Row = { k: `${symbol}|${tf}`, at: now, c: c.slice(-500) }; mem.set(row.k, row); queue.set(row.k, row); timer ??= setTimeout(flush, 1500);
}
const good = (r: Row | undefined, now: number) => (r && now - r.at < MAX_AGE ? r : undefined);
/** What is already in memory for a market: no waiting at all. */
export function recallNow(symbol: SymbolId, now = Date.now()): Kept { const out: Kept = {}; for (const tf of KEEP) { const r = good(mem.get(`${symbol}|${tf}`), now); if (r) { const c = r.c.slice(); marks.add(c); out[tf] = c; } } return out; }
/** The same, from the device's storage when memory has nothing yet. */
export async function recall(symbol: SymbolId, now = Date.now()): Promise<Kept> {
  const need = KEEP.filter((tf) => !mem.has(`${symbol}|${tf}`)); const d = need.length ? await db() : null;
  if (d) await new Promise<void>((ok) => { try { const t = d.transaction('candles'), s = t.objectStore('candles'); for (const tf of need) { const k = `${symbol}|${tf}`, q = s.get(k); q.onsuccess = () => { const r = q.result as Row | undefined, c = tidy(r?.c, Infinity); if (r && c.length && !mem.has(k)) mem.set(k, { k, at: Number(r.at) || 0, c }); }; } t.oncomplete = t.onerror = t.onabort = () => ok(); } catch { ok(); } });
  return recallNow(symbol, now);
}
/** Drops the oldest rows, so the device never fills up. */
export async function prune() {
  const d = await db(); if (!d) return; try { const s = d.transaction('candles', 'readwrite').objectStore('candles'), all: Array<[string, number]> = []; const q = s.openCursor(); q.onsuccess = () => { const cur = q.result; if (cur) { all.push([String(cur.key), Number((cur.value as Row).at) || 0]); cur.continue(); return; } for (const [k] of all.sort((a, b) => b[1] - a[1]).slice(MAX_ROWS)) s.delete(k); }; } catch { /* next time */ }
}
