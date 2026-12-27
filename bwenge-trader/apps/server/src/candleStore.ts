import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { isOpenFor, openCandles, resample, sameClose, specOf, type SymbolId } from '@bwenge/data';
import { TF_MS, type Candle, type Timeframe } from '@bwenge/engine';

type Base = 'M1' | 'M5' | 'M15' | 'H4' | 'D1';
interface Held { bars: Partial<Record<Base, Candle[]>>; /** The minute that is forming, as the exchange sends it. */ form: Candle | null; /** Candles may be missing (just started, or the line dropped): top up before serving. */ gap: boolean; /** The minutes reach up to the stream since the line came up. Until then a new minute may not be joined on: what lies between is missing, not quiet. */ joined: boolean; failedAt: number; /** When someone last opened it before it was ready: it is loaded next. */ wanted: number }
export interface CandleStoreOptions {
  ids: SymbolId[]; history: (tf: Timeframe, limit: number, id: SymbolId) => Promise<Candle[]>;
  /** The markets board already holds deep 15-minute history: it is used, never loaded twice. */ deep15?: (id: SymbolId) => Candle[];
  file?: string; now?: () => number; log?: (m: string) => void;
}
const KEEP: Record<Base, number> = { M1: 1500, M5: 1500, M15: 5000, H4: 600, D1: 1000 }, FIRST: Record<Base, number> = { M1: 500, M5: 500, M15: 5000, H4: 500, D1: 500 }, MIN = TF_MS.M1;

/**
 * Every market's closed candles, in memory and always up to date, so a chart opens on any timeframe without waiting for a download.
 * Each size is loaded once; after that the exchange's 1-minute candle stream extends it. When the line drops, only the missing minutes are asked for.
 */
export function createCandleStore(o: CandleStoreOptions) {
  const now = o.now ?? Date.now, log = o.log ?? (() => {}), held = new Map<SymbolId, Held>(o.ids.map((id) => [id, { bars: {}, form: null, gap: true, joined: false, failedAt: 0, wanted: 0 }])); let connected = false, savedAt = now(), busy = false;
  // Files from before version 2 can hold flat candles over a time the server was off: of those only the days are kept, the rest is loaded again.
  try { if (o.file && existsSync(o.file)) { const { v, ...saved } = JSON.parse(readFileSync(o.file, 'utf8')) as Record<string, Partial<Record<Base, number[][]>>> & { v?: unknown }; for (const [id, b] of Object.entries(saved) as Array<[string, Partial<Record<Base, number[][]>>]>) { const h = held.get(id); if (h) for (const tf of Object.keys(KEEP) as Base[]) if ((v === 2 || tf === 'D1') && Array.isArray(b[tf]) && b[tf]!.length) h.bars[tf] = b[tf]!.map(([time, open, high, low, close, volume]) => ({ time: time!, open: open!, high: high!, low: low!, close: close!, volume: volume! })); } } } catch { /* loaded again */ }
  const save = () => { if (!o.file) return; savedAt = now(); try { mkdirSync(dirname(o.file), { recursive: true }); const tmp = `${o.file}.tmp`; writeFileSync(tmp, JSON.stringify({ v: 2, ...Object.fromEntries([...held].map(([id, h]) => [id, Object.fromEntries(Object.entries(h.bars).map(([tf, c]) => [tf, c!.map((x) => [x.time, x.open, x.high, x.low, x.close, x.volume ?? 0])]))])) })); renameSync(tmp, o.file); } catch { /* kept in memory */ } };

  /** The minutes that are over. A minute without a trade is a flat candle at the last price, as the exchange's own history has it. */
  function minutes(id: SymbolId, h: Held, edge = Math.floor(now() / MIN) * MIN): Candle[] {
    const out = h.bars.M1 ?? [], add: Candle[] = []; let last = out[out.length - 1]; if (!last) return out;
    const flat = (until: number) => { for (let t = last!.time + MIN; t < until && add.length < KEEP.M1; t += MIN) if (isOpenFor(id, t)) { last = { time: t, open: last!.close, high: last!.close, low: last!.close, close: last!.close, volume: 0 }; add.push(last); } };
    if (h.form && h.form.time > last.time) { flat(Math.min(h.form.time, edge)); if (h.form.time < edge) { last = h.form; add.push(last); } } flat(edge);
    return add.length ? [...out, ...add] : out;
  }
  const extend = (base: Candle[], from: Timeframe, small: Candle[], to: Timeframe) => { const last = base[base.length - 1]; if (!last) return base; const next = small.filter((c) => c.time >= last.time + TF_MS[to]); if (!next.length) return base; const more = resample([{ ...next[0]!, time: last.time }, ...next], from, to, true).filter((c) => c.time > last.time && c.time + TF_MS[to] <= now()); return more.length ? [...base, ...more] : base; };

  /** Closed candles of any size, or null when this market is not ready (the caller then asks the feed). */
  function get(id: SymbolId, tf: Timeframe, limit: number): Candle[] | null {
    const h = held.get(id); if (!h) return null; if (!connected || h.gap || !h.bars.M1?.length) { h.wanted = now(); return null; } const m1 = minutes(id, h), cut = (c: Candle[] | null | undefined) => (c?.length ? c.slice(-limit) : null);
    if (tf === 'M1') return cut(m1); if (tf === 'M2' || tf === 'M3') return cut(resample(m1, 'M1', tf));
    const m5 = h.bars.M5?.length ? extend(h.bars.M5, 'M1', m1, 'M5') : null; if (!m5) return null; if (tf === 'M5') return cut(m5); if (tf === 'M10') return cut(resample(m5, 'M5', tf));
    const own = o.deep15?.(id), b15 = own?.length ? own : h.bars.M15; if (!b15?.length || b15[b15.length - 1]!.time + TF_MS.M15 < m5[0]!.time) return null; const m15 = extend(b15, 'M5', m5, 'M15'); if (tf === 'M15') return cut(m15);
    if (tf === 'D1' || tf === 'W1') { if (!h.bars.D1?.length) return null; const d1 = sameClose(id, h.bars.D1, m15, 'D1', now()); return cut(tf === 'D1' ? d1 : resample(d1, 'D1', 'W1')); }
    if (tf === 'H4' || tf === 'H12') { const h4 = specOf(id).hours === 'us' ? resample(m15, 'M15', 'H4') : h.bars.H4?.length ? sameClose(id, extend(h.bars.H4, 'M15', m15, 'H4'), m15, 'H4', now()) : null; return cut(h4 && (tf === 'H4' ? h4 : resample(h4, 'H4', 'H12'))); }
    return cut(resample(m15, 'M15', tf));
  }

  /** What a market still needs: everything at first, later only what the stream could not see. */
  async function fill(id: SymbolId): Promise<void> {
    const h = held.get(id)!, t = now(), wanted: Base[] = ['M1', 'M5', ...(!o.deep15?.(id).length && (id === 'XAUUSD' || !h.bars.M15?.length) ? ['M15' as const] : []), 'D1', ...(specOf(id).hours === 'us' ? [] : ['H4' as const])], first = (tf: Base) => (tf === 'M15' && id !== 'XAUUSD' ? 500 : FIRST[tf]); // the board brings the long 15-minute history later
    try {
      for (const tf of wanted) {
        if (tf !== 'M1') h.joined = true; // the minutes come first
        if (tf !== 'M1' && h.bars.M1) grow(id, h, h.bars.M1); // what the minutes already cover is not asked for again
        const c = h.bars[tf] ?? [], last = c[c.length - 1], ms = TF_MS[tf], missing = last ? Math.ceil((t - last.time) / ms) : Infinity; if (last && missing <= 1 + Number(tf !== 'M1')) continue;
        // A shut market whose candles reach its last open hour has nothing new.
        if (last && !isOpenFor(id, t) && !openCandles(id, tf, Array.from({ length: Math.min(missing, 2000) }, (_, i) => ({ ...last, time: last.time + (i + 1) * ms })).filter((x) => x.time + ms <= t)).length) continue;
        const got = await o.history(tf, Math.min(first(tf), missing + 2), id), from = got[0]?.time ?? Infinity; const kept = last && from <= last.time + ms * 1.5 ? c.filter((x) => x.time < from) : last && got.length < Math.min(first(tf), missing) ? c.filter((x) => x.time < from) : []; h.bars[tf] = [...kept, ...got].slice(-KEEP[tf]);
      }
      const deep = o.deep15?.(id); if (deep?.length && !h.bars.M15?.length) h.bars.M15 = deep.slice(-2000);
      h.gap = false; h.failedAt = 0; h.wanted = 0;
    } catch (e) { h.failedAt = now(); log(`candles: ${id} failed (${(e as Error).message})`); }
  }
  function grow(id: SymbolId, h: Held, m1: Candle[]) { const from = m1[0]?.time ?? Infinity, joins = (c: Candle[] | undefined, tf: Timeframe) => !!c?.length && from <= c[c.length - 1]!.time + TF_MS[tf]; if (joins(h.bars.M5, 'M5')) h.bars.M5 = extend(h.bars.M5!, 'M1', m1, 'M5').slice(-KEEP.M5); if (joins(h.bars.M15, 'M15')) h.bars.M15 = extend(h.bars.M15!, 'M1', m1, 'M15').slice(-KEEP.M15); if (joins(h.bars.H4, 'H4')) h.bars.H4 = extend(h.bars.H4!, 'M1', m1, 'H4').slice(-KEEP.H4); }
  /** Folds what the stream brought into the stored sizes, so they never grow old. */
  function settle() { for (const [id, h] of held) { const deep = o.deep15?.(id); if (deep?.length && id !== 'XAUUSD') h.bars.M15 = deep.slice(-2000); /* so a restart has them too */ if (h.gap || !connected || !h.bars.M1?.length) continue; const m1 = minutes(id, h); if (h.bars.M5?.length) h.bars.M5 = extend(h.bars.M5, 'M1', m1, 'M5').slice(-KEEP.M5); if (h.bars.M15?.length && h.bars.M5) h.bars.M15 = extend(h.bars.M15, 'M5', h.bars.M5, 'M15').slice(-KEEP.M15); const m15 = get(id, 'M15', 400); if (h.bars.H4?.length && m15) h.bars.H4 = extend(h.bars.H4, 'M15', m15, 'H4').slice(-KEEP.H4); h.bars.M1 = m1.slice(-KEEP.M1); } }
  const dayDue = (id: SymbolId, h: Held) => { const last = h.bars.D1?.at(-1); if (h.gap || !last) return false; const today = Math.floor(now() / TF_MS.D1) * TF_MS.D1; return now() - today > 20_000 && last.time < today - TF_MS.D1 && openCandles(id, 'D1', [{ ...last, time: today - TF_MS.D1 }]).length > 0; };
  return {
    get, size: held.size, ready: () => [...held.values()].filter((h) => !h.gap).length,
    /** The exchange's own candle for a minute, sent while it forms. */
    onMinute(id: SymbolId, c: Candle) { const h = held.get(id); if (!h || !isOpenFor(id, c.time)) return; if (h.joined && h.form && c.time > h.form.time && h.bars.M1?.length) { const last = h.bars.M1[h.bars.M1.length - 1]!; if (h.form.time > last.time) h.bars.M1 = minutes(id, h, c.time).slice(-KEEP.M1); } if (!h.form || c.time >= h.form.time) h.form = c; },
    /** The line is up: whatever happened while it was down is asked for once. */
    onLine(up: boolean) { connected = up; if (up) for (const h of held.values()) { h.gap = true; h.joined = false; } },
    /** Loads what is missing, one market at a time: open markets first. Safe to call often. */
    async tick() {
      if (busy || !connected) return; busy = true; let filled = 0;
      try { for (;;) { const t = now(), next = [...held].filter(([id, h]) => (h.gap || dayDue(id, h)) && t - h.failedAt > 60_000).sort(([a, x], [b, y]) => y.wanted - x.wanted || Number(isOpenFor(b, t)) - Number(isOpenFor(a, t)) || x.failedAt - y.failedAt)[0]; if (!next || !connected) break; await fill(next[0]); if (next[1].failedAt) continue; filled++; if (now() - savedAt > 45_000) { settle(); save(); } if (dayDue(...next)) next[1].failedAt = now(); } if (filled > 3) log(`candles: ${[...held.values()].filter((h) => !h.gap).length} of ${held.size} markets open instantly on every timeframe`); if (filled > 3 || now() - savedAt > 10 * 60_000) { settle(); save(); } } finally { busy = false; }
    },
  };
}
export type CandleStore = ReturnType<typeof createCandleStore>;
