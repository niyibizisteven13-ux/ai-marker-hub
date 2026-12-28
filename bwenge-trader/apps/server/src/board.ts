import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { buildAllTimeframes, isOpenFor, marketOf, priceText, specOf, SYMBOL_IDS, type SymbolId } from '@bwenge/data';
import { isActive, setsAt, stepRun, type LoggedSignal, type RunState, type Settings } from '@bwenge/core';
import { TF_MS, type Candle, type CandleSet, type Signal, type Timeframe } from '@bwenge/engine';
import type { BtSummary } from './backtester.js';

/** How a market's own signals ended on its stored history, costs charged. Under 30 trades it proves nothing. */
export interface TrackRecord { trades: number; wins: number; winRate: number; avgR: number; days: number; reliable: boolean; at: number }
export interface BoardSignal { id: string; direction: 'long' | 'short'; status: Signal['status']; time: number; entry: number; stop: number; targets: number[]; rr: number; confidence: number; reason: string; /** The whole signal, so the chart draws exactly what the list says. */ full: Signal }
export interface BoardRow { id: SymbolId; price: number | null; /** Percent since the last trading day's close (24 hours for crypto). */ change: number | null; spark: number[]; bias: 'up' | 'down' | 'range' | null; signal: BoardSignal | null; record: TrackRecord | null; /** When the candles were last checked. */ at: number | null; open: boolean }

interface Slot { /** The full history is in, so the rules can run. */ deep?: boolean; candles: Candle[]; sets: CandleSet; run?: RunState; record?: TrackRecord; at: number; failedAt: number; error?: string }
export interface BoardOptions {
  history: (tf: Timeframe, limit: number, symbol: SymbolId) => Promise<Candle[]>;
  /** True while something more urgent needs the exchange: the long histories wait. */
  wait?: () => boolean;
  settings: Settings; symbols?: SymbolId[];
  /** A market another part of the server already scans (gold). */ external?: (symbol: SymbolId) => { run?: RunState; sets?: CandleSet } | null;
  /** Big scheduled events that keep signals away, for one market. */ events?: (symbol: SymbolId) => Array<{ time: number; title: string }>;
  /** Tests the market's signals on its stored candles, off the main thread. */ measure?: (symbol: SymbolId, candles: Candle[]) => Promise<BtSummary>;
  livePrice?: (symbol: SymbolId) => number | null; onSignal?: (symbol: SymbolId, s: Signal) => void; onCandles?: (symbol: SymbolId, c: Candle[]) => void;
  file?: string; now?: () => number; log?: (m: string) => void;
}
const KEEP = 5000, /** The quick first look: enough for a price, today's change and the small line. */ FIRST = 100, BAR = TF_MS.M15, DAY = 86_400_000;

/** Percent change since the previous trading day's close; crypto has no close, so there it is 24 hours. */
export function dayChange(c: Candle[], price: number, always: boolean): number | null {
  const last = c[c.length - 1]; if (!last) return null; const today = Math.floor(last.time / DAY);
  for (let i = c.length - 1; i >= 0; i--) if (always ? c[i]!.time <= last.time - DAY : Math.floor(c[i]!.time / DAY) < today) return ((price - c[i]!.close) / c[i]!.close) * 100;
  return null;
}
/** The last day of closes, thinned to about 32 points for a small line. */
export function sparkOf(c: Candle[], points = 32): number[] {
  const day = c.slice(-96), step = Math.max(1, Math.floor(day.length / points)); return day.filter((_, i) => (day.length - 1 - i) % step === 0).map((x) => x.close);
}
/** Files from before version 2 can hold an hour or more of flat candles without volume where the server was off. What follows the first such stretch is fetched again. */
export const beforeHole = (c: Candle[]): Candle[] => { let n = 0; for (let i = 0; i < c.length; i++) { n = c[i]!.high === c[i]!.low && !c[i]!.volume ? n + 1 : 0; if (n === 4) return c.slice(0, i - 3); } return c; };
/** A market whose price hardly moves (most recent candles are flat) has nothing to read: it is shown, but never called a buy or a sell. */
export const isThin = (c: Candle[]) => { const d = c.slice(-200); return d.length >= 50 && d.filter((x) => x.high === x.low).length > d.length * 0.3; };
const signalOf = (log: LoggedSignal[], now: number): BoardSignal | null => {
  const s = [...log].reverse().find((l) => isActive(l.signal) && (l.signal.status === 'triggered' || l.signal.expiresAt > now))?.signal; if (!s) return null;
  return { id: s.id, direction: s.direction, status: s.status, time: s.time, entry: s.entryPrice, stop: s.stopLoss, targets: [...s.takeProfits], rr: s.riskReward, confidence: s.confidence, reason: s.reasons[0] ?? '', full: s };
};

/**
 * Watches every market with the same rules engine as the chart. Each market keeps up to 5,000 closed 15-minute candles and the bigger timeframes built
 * from them, so one request refreshes a market. When several candles closed since the last look, they are played one by one: no signal is skipped.
 */
export function createBoard(o: BoardOptions) {
  const now = o.now ?? Date.now, log = o.log ?? (() => {}), ids = o.symbols ?? SYMBOL_IDS, slots = new Map<SymbolId, Slot>();
  try { if (o.file && existsSync(o.file)) { const j = JSON.parse(readFileSync(o.file, 'utf8')) as { runs?: Record<string, { run?: RunState; record?: TrackRecord }> }; for (const [id, v] of Object.entries(j.runs ?? {})) if (ids.includes(id)) slots.set(id, { candles: [], sets: {}, at: 0, failedAt: 0, ...(v.run ? { run: v.run } : {}), ...(v.record ? { record: v.record } : {}) }); } } catch { /* starts empty */ }
  // The candles are kept on disk too, so a restart starts with full charts and asks only for what is new.
  const barsFile = o.file ? `${o.file}.candles` : null; let barsAt = now();
  try { if (barsFile && existsSync(barsFile)) for (const [id, v] of Object.entries(JSON.parse(readFileSync(barsFile, 'utf8')) as Record<string, { at: number; v?: number; c: Array<[number, number, number, number, number, number?]> }>)) if (ids.includes(id) && v.c.length) { const s = slots.get(id) ?? { candles: [], sets: {}, at: 0, failedAt: 0 }; s.candles = v.c.map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, ...(volume ? { volume } : {}) })); if (v.v !== 2) s.candles = beforeHole(s.candles); if (!s.candles.length) continue; s.sets = buildAllTimeframes(s.candles, 'M15'); s.at = v.at; s.deep = true; slots.set(id, s); } } catch { /* loaded again from the feed */ }
  const saveBars = () => { if (!barsFile) return; barsAt = now(); try { mkdirSync(dirname(barsFile), { recursive: true }); const tmp = `${barsFile}.tmp`; writeFileSync(tmp, JSON.stringify(Object.fromEntries([...slots].filter(([, s]) => s.deep).map(([id, s]) => [id, { at: s.at, v: 2, c: s.candles.map((c) => [c.time, c.open, c.high, c.low, c.close, c.volume ?? 0]) }])))); renameSync(tmp, barsFile); } catch { /* kept in memory */ } };
  const save = () => { if (!o.file) return; try { mkdirSync(dirname(o.file), { recursive: true }); const tmp = `${o.file}.tmp`; writeFileSync(tmp, JSON.stringify({ runs: Object.fromEntries([...slots].map(([k, s]) => [k, { run: s.run ? { ...s.run, drawings: [] } : undefined, record: s.record }])) }), { mode: 0o600 }); renameSync(tmp, o.file); } catch { /* kept in memory */ } };
  const slot = (id: SymbolId) => { let s = slots.get(id); if (!s) { s = { candles: [], sets: {}, at: 0, failedAt: 0 }; slots.set(id, s); } return s; };
  const settingsOf = (id: SymbolId): Settings => ({ ...o.settings, spread: specOf(id).spread, news: [...o.settings.news, ...(o.events?.(id) ?? [])] });

  /** Is there a candle worth asking for? A closed market is loaded once, and once more after its last candle. */
  function due(id: SymbolId, t = now()): boolean {
    if (o.external?.(id)) return false; const s = slots.get(id); if (s && t - s.failedAt < 5 * 60_000) return false; if (!s?.candles.length || !s.deep) return true;
    const closed = Math.floor((t - 15_000) / BAR) * BAR, seen = s.candles[s.candles.length - 1]!.time + BAR; if (closed <= seen) return false;
    if (!isOpenFor(id, t)) return s.at < t - 30 * 60_000 && isOpenFor(id, s.at);
    return Math.floor((s.at - 15_000) / BAR) * BAR < closed;
  }
  async function refresh(id: SymbolId): Promise<void> {
    const s = slot(id), t = now(), sp = specOf(id), last = s.candles[s.candles.length - 1];
    try {
      const quick = !last, want = quick ? FIRST : s.deep ? Math.min(KEEP, Math.ceil((t - last.time) / BAR) + 4) : KEEP, got = await o.history('M15', want, id);
      const from = got[0]?.time ?? Infinity; s.candles = [...s.candles.filter((c) => c.time < from), ...got].slice(-KEEP); s.sets = buildAllTimeframes(s.candles, 'M15'); s.at = now(); s.failedAt = 0; s.error = undefined; if (quick) return; s.deep = true;
    } catch (e) { s.failedAt = now(); s.error = (e as Error).message; log(`board: ${id} failed (${s.error})`); return; }
    if (s.candles.length < 80) return; if (now() - barsAt > (ids.every((x) => slots.get(x)?.deep) ? 10 * 60_000 : 60_000)) saveBars();
    const cfg = settingsOf(id), market = marketOf(id), fresh: Signal[] = [], missed = s.run?.processedTo ? s.candles.filter((c) => c.time > s.run!.processedTo) : [];
    if (missed.length > 1 && missed.length <= 100) for (const c of missed.slice(0, -1)) { const r = stepRun(s.run, setsAt(s.sets, c.time + BAR), cfg, c.time + BAR, market); s.run = r.state; fresh.push(...r.fresh); }
    const r = stepRun(s.run, s.sets, cfg, t, market); s.run = r.state; fresh.push(...r.fresh); save(); o.onCandles?.(id, s.candles);
    // Only signals that can still be acted on are announced, however many candles were caught up.
    if (!isThin(s.candles)) for (const f of fresh) { const live = s.run.log.find((l) => l.signal.id === f.id)?.signal; if (live && isActive(live) && t - live.time < 90 * 60_000) { log(`board: ${sp.id} ${live.direction === 'long' ? 'buy' : 'sell'} ${priceText(id, live.entryPrice)}`); try { o.onSignal?.(id, live); } catch { /* an alert never stops the board */ } } }
  }
  const measuring = { busy: false };
  /** Measures one market whose record is missing or a day old. */
  async function measureNext(): Promise<void> {
    if (measuring.busy || !o.measure) return; const id = ids.find((x) => { const s = slots.get(x); return s && s.candles.length >= 700 && now() - (s.record?.at ?? 0) > DAY; }); if (!id) return;
    measuring.busy = true; const s = slot(id);
    try { const r = await o.measure(id, s.candles); s.record = recordOf(r, now()); save(); } catch (e) { s.record = s.record ? { ...s.record, at: now() } : undefined; log(`board: ${id} record failed (${(e as Error).message})`); } finally { measuring.busy = false; }
  }
  let working = false;
  /** Never seen first, then the ones still missing their history, open markets before closed ones, then the oldest. */
  const rank = (id: SymbolId) => { const s = slots.get(id); return (!s?.candles.length ? 0 : !s.deep ? 2 : 4) + (isOpenFor(id, now()) ? 0 : 1); };
  async function work() { if (working) return; working = true; let filled = false; try { for (;;) { const id = ids.filter((x) => due(x) && !(o.wait?.() && slots.get(x)?.candles.length && !slots.get(x)!.deep)).sort((a, b) => rank(a) - rank(b) || (slots.get(a)?.at ?? 0) - (slots.get(b)?.at ?? 0))[0]; if (!id) break; const had = slots.get(id)?.deep; await refresh(id); if (!had && slots.get(id)?.deep) filled = true; } if (filled) saveBars(); } finally { working = false; } }
  const board = {
    /** Refreshes whatever is due. Safe to call often: markets are worked through one at a time. */
    async tick() { await work(); await measureNext(); },
    refresh, due,
    run: (id: SymbolId): RunState | undefined => slots.get(id)?.run,
    sets: (id: SymbolId): CandleSet | undefined => { const s = slots.get(id); return s?.deep ? s.sets : undefined; },
    candles: (id: SymbolId): Candle[] => { const s = slots.get(id); return s?.deep ? s.candles : []; },
    setRecord(id: SymbolId, r: TrackRecord) { slot(id).record = r; save(); },
    hasRecord: (id: SymbolId) => !!slots.get(id)?.record,
    /** The live signal with this id, on any market. */
    find(signalId: string): { symbol: SymbolId; signal: Signal } | null { for (const [symbol, s] of slots) { const l = s.run?.log.find((x) => x.signal.id === signalId); if (l) return { symbol, signal: l.signal }; } return null; },
    rows(): BoardRow[] {
      const t = now();
      return ids.map((id) => {
        const ext = o.external?.(id), s = slots.get(id), run = ext?.run ?? s?.run, c = ext ? ext.sets?.M15 ?? [] : s?.candles ?? [], price = o.livePrice?.(id) ?? c[c.length - 1]?.close ?? null;
        return { id, price, change: price === null ? null : dayChange(c, price, specOf(id).hours === 'always'), spark: sparkOf(c), bias: run?.updatedAt ? run.bias : null, signal: run && !isThin(c) ? signalOf(run.log, t) : null, record: s?.record ?? null, at: ext ? run?.updatedAt ?? null : s?.at || null, open: isOpenFor(id, t) };
      });
    },
    /** Every live signal as text for the AI, strongest measured record first. */
    text(sees?: (signalId: string) => boolean): string {
      const rows = board.rows(), live = rows.filter((r) => r.signal && r.open), known = rows.filter((r) => r.price !== null);
      const rec = (r: BoardRow) => (r.record ? `${r.record.trades} past trades, ${Math.round(r.record.winRate * 100)}% won, average ${r.record.avgR}R after costs${r.record.reliable ? '' : ' (too few to trust)'}` : 'no measured record yet');
      if (!known.length) return 'No market has data on this server yet.';
      return [`LIVE SIGNALS ACROSS ${known.length} MARKETS (from the rules engine): ${live.length ? '' : 'none right now.'}`,
        ...live.sort((a, b) => (b.record?.avgR ?? -9) - (a.record?.avgR ?? -9)).map((r) => { const s = r.signal!, p = (n: number) => priceText(r.id, n); if (sees && !sees(s.id)) return `- ${specOf(r.id).name} (${r.id}): a live signal you have not opened. It is on the Signals list.`; return `- ${specOf(r.id).name} (${r.id}): ${s.direction === 'long' ? 'BUY' : 'SELL'} entry ${p(s.entry)}, stop ${p(s.stop)}, targets ${s.targets.map(p).join(' / ')}, ${s.rr.toFixed(1)}R, ${s.status === 'triggered' ? 'entered' : 'waiting for entry'}, ${Math.round((now() - s.time) / 60_000)} min old, price now ${p(r.price!)}. Record on this market: ${rec(r)}.`; }),
        `Trends: ${known.map((r) => `${r.id} ${r.bias ?? '?'}`).join(', ')}.`].join('\n');
    },
  };
  return board;
}
export type Board = ReturnType<typeof createBoard>;
export const recordOf = (r: BtSummary, at: number): TrackRecord => ({ trades: r.metrics.trades, wins: r.metrics.wins, winRate: Math.round(r.metrics.winRate * 1000) / 1000, avgR: Math.round(r.metrics.avgR * 100) / 100, days: Math.round((r.to - r.from) / DAY), reliable: r.metrics.trades >= 30, at });
