import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { atr as atrOf, ENTRY_KINDS, ENTRY_RULES, findEntries, TF_MS, type Candle, type Entry } from '@bwenge/engine';
import { specOf } from '@bwenge/data';
import { pack } from './stopLab.js';

/**
 * Years of real 15-minute prices, and how every kind of entry did on them.
 *   node dist/entry-lab.mjs get data/history                Downloads, or tops up. Free, no key. Stop it whenever you like and run it again.
 *   node dist/entry-lab.mjs test data/history [XAUUSD ...]  Plays every entry of every kind, with costs, before 2025 and after.
 * Gold, the euro and the pound come from tokens that follow them, so they are close to the real market and not the same. They also trade at weekends; those candles are left out.
 */
export const SOURCES: Record<string, string> = { XAUUSD: 'PAXGUSDT', EURUSD: 'EURUSDT', GBPUSD: 'GBPUSDT', BTCUSD: 'BTCUSDT', ETHUSD: 'ETHUSDT', SOLUSD: 'SOLUSDT', XRPUSD: 'XRPUSDT', BNBUSD: 'BNBUSDT' };
const BASE = 'https://data-api.binance.vision/api/v3/klines', STEP = TF_MS.M15, PAGE = 1000, WEEK = 7 * 86_400_000; export const CUT = Date.UTC(2025, 0, 1);
type Row = [number, number, number, number, number, number];
/** Coins used only to check a rule on prices it was not made on. */
export const MORE: Record<string, string> = Object.fromEntries(['DOGE', 'ADA', 'LINK', 'LTC', 'AVAX', 'NEAR', 'AAVE', 'SUI', 'ZEC'].map((c) => [`${c}USD`, `${c}USDT`]));
export const fileOf = (dir: string, id: string) => join(dir, `${id}-M15.json.gz`);
export const readRows = (file: string): Row[] => (existsSync(file) ? (JSON.parse(gunzipSync(readFileSync(file)).toString()) as Row[]) : []);
const save = (file: string, rows: Row[]) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, gzipSync(JSON.stringify(rows))); };

export async function getHistory(id: string, file: string, o: { fetcher?: typeof fetch; now?: number; sleep?: (ms: number) => Promise<void> } = {}): Promise<{ rows: number; added: number }> {
  const ask = o.fetcher ?? fetch, now = o.now ?? Date.now(), sleep = o.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms))), rows = readRows(file), had = rows.length; let from = had ? rows.at(-1)![0] + STEP : 0, pages = 0;
  const page = async (start: number): Promise<Row[]> => {
    for (let go = 0; ; go++) {
      const r = await ask(`${BASE}?symbol=${(SOURCES[id] ?? MORE[id])}&interval=15m&startTime=${start}&limit=${PAGE}`).catch(() => null);
      if (r?.ok) return ((await r.json()) as unknown[][]).map((x) => x.slice(0, 6).map(Number) as Row).filter((x) => x.every(Number.isFinite) && x[4] > 0 && x[0] + STEP <= now);
      if (go === 4) throw new Error(`${id}: the price history answered ${r?.status ?? 'nothing'}.`); await sleep(r?.status === 429 || r?.status === 418 ? 65_000 : 2000 * (go + 1));
    }
  };
  if (!had) { const first = await page(0); rows.push(...first); if (!first.length) return { rows: 0, added: 0 }; from = first.at(-1)![0] + STEP; }
  // Four pages at a time. A page can be short where the exchange was down, so the end is known by the clock and not by a short page.
  while (from + STEP <= now) {
    const parts = await Promise.all([0, 1, 2, 3].map((k) => from + k * PAGE * STEP).filter((s) => s + STEP <= now).map(page)); let last = rows.at(-1)![0], got = 0;
    for (const x of parts.flat()) if (x[0] > last) { rows.push(x); last = x[0]; got++; }
    if (!got) break; from = Math.max(from + 4 * PAGE * STEP, last + STEP); if (++pages % 25 === 0) save(file, rows);
  }
  save(file, rows); return { rows: rows.length, added: rows.length - had };
}

export const candlesOf = (id: string, rows: Row[]): Candle[] => { const always = specOf(id).hours === 'always'; return rows.filter((x) => always || ![0, 6].includes(new Date(x[0]).getUTCDay())).map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume })); };

export interface Played { t: number; r: number; /** The same trade with no costs. */ raw: number; end: 'target' | 'stop' | 'time'; /** When it was over. */ out: number }
/** Plays one entry on the 15-minute candles after it. `cost` is one way, in price. If one candle holds both the stop and the target, the stop counts. Null when a waiting order never filled, or the prices end first. */
export function play(m: Candle[], e: Entry, ms: number, cost: number, hold = 48): Played | null {
  const t = e.time + ms, long = e.side === 'long', s = long ? 1 : -1, risk = Math.abs(e.price - e.stop); let lo = 0, hi = m.length; while (lo < hi) { const k = (lo + hi) >> 1; if (m[k]!.time < t) lo = k + 1; else hi = k; }
  let n = lo; if (n >= m.length) return null; let at = m[n]!.open;
  if (e.how === 'stop') {
    const until = t + (e.wait ?? 1) * ms; for (; ; n++) { const b = m[n]; if (!b || b.time >= until) return null; const filled = long ? b.high >= e.price : b.low <= e.price, off = e.cancel !== undefined && (long ? b.low <= e.cancel : b.high >= e.cancel); if (off) { if (filled) break; return null; } if (filled) break; }
    at = long ? Math.max(e.price, m[n]!.open) : Math.min(e.price, m[n]!.open);
  } else if ((at - e.stop) * s <= 0) return null;
  const done = (price: number, end: Played['end']): Played => { const raw = ((price - at) * s) / risk; return { t, raw, r: raw - (2 * cost) / risk, end, out: m[n]!.time + STEP }; }, first = n, limit = m[n]!.time + hold * ms;
  for (; n < m.length; n++) {
    const b = m[n]!; if (long ? b.low <= e.stop : b.high >= e.stop) return done(n > first && (long ? b.open < e.stop : b.open > e.stop) ? b.open : e.stop, 'stop');
    if ((n > first || e.how === 'now') && (long ? b.high >= e.target : b.low <= e.target)) return done(e.target, 'target'); if (b.time >= limit) return done(b.close, 'time');
  } return null;
}

/** The average and how sure it is. Trades of one week move together, so whole weeks are compared and not single trades. */
export function sum(x: Array<{ t: number; r: number }>): { n: number; mean: number; error: number } {
  const n = x.length; if (!n) return { n, mean: 0, error: Infinity }; const mean = x.reduce((a, v) => a + v.r, 0) / n, by = new Map<number, number>(); for (const v of x) { const w = Math.floor(v.t / WEEK); by.set(w, (by.get(w) ?? 0) + v.r - mean); }
  const g = by.size; return { n, mean, error: g > 1 ? Math.sqrt(([...by.values()].reduce((a, v) => a + v * v, 0) * g) / (g - 1)) / n : Infinity };
}

/** What one way in or out costs, in price. A coin was worth far less years ago, so its cost goes with its price. */
export const costOf = (id: string, lastPrice: number) => { const s = specOf(id), way = s.spread / 2 + s.slippage; return (p: number) => (s.group === 'crypto' ? (way / lastPrice) * p : way); };

export interface Tried extends Played { id: string; tf: string; kind: string; side: string }
/** `luck` is the yardstick: a trade every seven candles, both ways, chosen by nothing. */
export function tryAll(id: string, m: Candle[], tf: 'M15' | 'H1' | 'H4'): { tried: Tried[]; found: number } {
  const ms = TF_MS[tf], c = tf === 'M15' ? m : pack(m, ms), a = atrOf(c, 14), cost = costOf(id, m.at(-1)!.close), entries = findEntries(c), tried: Tried[] = [];
  const go = (e: Entry, kind: string) => { const p = play(m, e, ms, cost(e.price)); if (p) tried.push({ ...p, id, tf, kind, side: e.side }); };
  for (const e of entries) go(e, e.kind);
  for (let i = ENTRY_RULES.warmUp; i < c.length; i += 7) for (const s of [1, -1]) { const x = c[i]!, risk = 1.5 * a[i]!; go({ i, time: x.time, kind: 'pullback', side: s > 0 ? 'long' : 'short', how: 'now', price: x.close, stop: x.close - s * risk, target: x.close + s * 2 * risk, atr: a[i]! }, 'luck'); }
  return { tried, found: entries.length };
}

if (process.argv[1]?.endsWith('entry-lab.mjs')) {
  const [what, dir = 'data/history', ...only] = process.argv.slice(2), ids = only.length ? only : Object.keys(SOURCES), day = (t: number) => new Date(t).toISOString().slice(0, 10);
  if (what === 'get') for (const id of ids) { const g = await getHistory(id, fileOf(dir, id)), r = readRows(fileOf(dir, id)); console.log(`${id}: ${g.rows} candles, ${g.added} new, ${r.length ? `${day(r[0]![0])} to ${day(r.at(-1)![0])}` : 'none'}`); }
  else {
    const all: Tried[] = [], show = (x: Tried[]) => { const s = sum(x); return x.length < 30 ? `${x.length} trades`.padEnd(38) : `${String(s.n).padStart(6)}  won ${(100 * x.filter((v) => v.r > 0).length / s.n).toFixed(0)}%  ${s.mean >= 0 ? '+' : ''}${s.mean.toFixed(3)} (±${(2 * s.error).toFixed(3)})`.padEnd(38); };
    for (const id of ids) { const rows = readRows(fileOf(dir, id)); if (!rows.length) { console.log(`${id}: no prices yet. Run "get" first.`); continue; } const m = candlesOf(id, rows); for (const tf of ['M15', 'H1', 'H4'] as const) { const t = tryAll(id, m, tf); for (const v of t.tried) all.push(v); console.log(`${id} ${tf}: ${t.found} entries found`); } }
    if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(all));
    for (const tf of ['M15', 'H1', 'H4']) { console.log(`\n${tf}, average result per trade in units of its risk, after costs\n${''.padEnd(12)}${'before 2025'.padEnd(40)}2025 and later`); for (const k of [...Object.keys(ENTRY_KINDS), 'luck']) { const x = all.filter((v) => v.tf === tf && v.kind === k); console.log(`${k.padEnd(12)}${show(x.filter((v) => v.t < CUT))}  ${show(x.filter((v) => v.t >= CUT))}`); } }
  }
}
