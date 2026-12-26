import { useEffect, useRef, useSyncExternalStore } from 'react';
import { bucketOf, TF_MS, type Candle, type PineOut, type Timeframe } from '@bwenge/engine';
import { isSymbolId, specOf, type SymbolId } from '@bwenge/data';
import type { PineJob } from './pine.worker.js';
import type { Study } from './studies.js';

export interface PineFault { line: number; col: number; text: string }
export interface PineResult { out?: PineOut; error?: PineFault; ms: number }
/** The last run of a script on the chart. */
export interface PineRun extends PineResult { uid: string; /** Which chart it was for. */ key: string; candles: Candle[] }
export const PINE_MAX = 60_000, SLOW = 'The script took more than 8 seconds and was stopped.';

// ---- one worker, one script at a time ----
let worker: Worker | null = null, seq = 0, busy: { id: number; done: (r: PineResult) => void; timer: ReturnType<typeof setTimeout> } | null = null; const line: Array<{ job: PineJob; done: (r: PineResult) => void }> = [];
const start = () => { const w = new Worker(new URL('./pine.worker.ts', import.meta.url), { type: 'module' }); w.onmessage = (e: MessageEvent<PineResult & { id: number }>) => { if (busy?.id !== e.data.id) return; finish(e.data); }; w.onerror = () => { worker = null; finish({ error: { line: 0, col: 0, text: 'This script did not run.' }, ms: 0 }); }; return w; };
function finish(r: PineResult) { const b = busy; busy = null; if (b) { clearTimeout(b.timer); b.done(r); } next(); }
function next() { if (busy) return; const j = line.shift(); if (!j) return; worker ??= start(); busy = { id: j.job.id, done: j.done, timer: setTimeout(() => { worker?.terminate(); worker = null; finish({ error: { line: 0, col: 0, text: SLOW }, ms: 8000 }); }, 8000) }; worker.postMessage(j.job); }
const send = (job: PineJob) => new Promise<PineResult>((done) => { line.push({ job, done }); next(); });

// ---- candles a script asks for with request.security ----
const TF_OF: Record<string, Timeframe> = { '1': 'M1', '2': 'M2', '3': 'M3', '5': 'M5', '15': 'M15', '30': 'M30', '60': 'H1', '120': 'H2', '240': 'H4', '720': 'H12', D: 'D1', '1D': 'D1', W: 'W1', '1W': 'W1' } as Record<string, Timeframe>;
/** "BINANCE:ETHUSDT" is our ETHUSD. */
export function marketOf(s: string, here: SymbolId): SymbolId | null { if (!s) return here; const n = s.split(':').pop()!.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(USDT|USDC)(PERP|P)?$/, 'USD'); return isSymbolId(n) ? n : isSymbolId(`${n}USD`) ? (`${n}USD` as SymbolId) : null; }
/** Timeframes the server keeps ready; the others are asked for as a page of history. */ const BASE = new Set<Timeframe>(['M1', 'M5', 'M15', 'H1', 'H4', 'D1']);
const kept = new Map<string, { at: number; c: Promise<Candle[] | null> }>();
function candlesFor(symbol: SymbolId, tf: Timeframe) { const k = `${symbol}|${tf}`, h = kept.get(k); if (h && Date.now() - h.at < 60_000) return h.c; const c = fetch(`/api/history?symbol=${symbol}&tf=${tf}${BASE.has(tf) ? '&limit=500' : `&before=${bucketOf(Date.now(), TF_MS[tf])}`}`).then(async (r) => (r.ok ? ((await r.json()) as { candles?: Candle[] }).candles ?? null : null)).catch(() => null); kept.set(k, { at: Date.now(), c }); return c; }

export interface RunFor { symbol: SymbolId; tf: Timeframe; live: boolean; inputs?: Study['inputs'] }
/** Runs a script over the chart's candles, fetching the other markets it names. */
export async function runOnChart(code: string, candles: Candle[], f: RunFor): Promise<PineResult> {
  const spec = specOf(f.symbol), ms = TF_MS[f.tf], last = candles[candles.length - 1], opts = { symbol: f.symbol, barMs: ms, mintick: 1 / 10 ** spec.decimals, type: spec.group === 'crypto' ? 'crypto' : spec.group === 'stocks' ? 'stock' : 'forex', forming: f.live && !!last && last.time + ms > Date.now(), now: Date.now(), ...(f.inputs ? { inputs: f.inputs } : {}) }, job = (data: Record<string, Candle[]>): PineJob => ({ id: ++seq, code, candles, opts, data });
  const r = await send(job({})); if (!r.out?.needs.length || !f.live) return r;
  const data: Record<string, Candle[]> = {}; await Promise.all(r.out.needs.slice(0, 12).map(async (n) => { const m = marketOf(n.symbol, f.symbol), tf = TF_OF[n.tf]; const c = m && tf ? await candlesFor(m, tf) : null; if (c?.length) data[`${n.symbol}|${n.tf}`] = c; })); return Object.keys(data).length ? send(job(data)) : r;
}

// ---- results, shared by the chart, the tester and the editor ----
let runs: ReadonlyMap<string, PineRun> = new Map(); const subs = new Set<() => void>(); const put = (f: (m: Map<string, PineRun>) => void) => { const m = new Map(runs); f(m); runs = m; subs.forEach((x) => x()); };
export const usePineRuns = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => runs, () => runs);
export const chartKey = (symbol: string, tf: string) => `${symbol}|${tf}`;

/** Keeps every script on the chart worked out while prices move. A slow script is run less often, so it never holds the others up. */
export function usePine(list: Study[], candles: Candle[], symbol: SymbolId, tf: Timeframe, live: boolean) {
  const want = useRef({ list, candles, symbol, tf, live }); want.current = { list, candles, symbol, tf, live }; const state = useRef(new Map<string, { sig: string; candles: Candle[] | null; busy: boolean; free: number }>()), timer = useRef<ReturnType<typeof setTimeout> | null>(null), alive = useRef(true);
  const pump = useRef(() => {}); pump.current = () => {
    if (timer.current) clearTimeout(timer.current); timer.current = null; const w = want.current, now = Date.now(); let wait = Infinity; if (!w.candles.length || document.hidden) return;
    for (const s of w.list) {
      if (s.code === undefined || s.hidden) continue; const sig = JSON.stringify([s.code, s.inputs, w.symbol, w.tf]), q = state.current.get(s.uid) ?? { sig: '', candles: null, busy: false, free: 0 }; state.current.set(s.uid, q); if (q.busy || (q.sig === sig && q.candles === w.candles)) continue;
      if (q.sig === sig && now < q.free) { wait = Math.min(wait, q.free - now); continue; }
      q.busy = true; q.sig = sig; q.candles = w.candles; const { candles: c, symbol: sy, tf: t } = w; void runOnChart(s.code, c, { symbol: sy, tf: t, live: w.live, inputs: s.inputs }).then((r) => { q.busy = false; q.free = Date.now() + Math.max(500, r.ms * 4); if (!alive.current) return; if (want.current.list.some((x) => x.uid === s.uid)) put((m) => m.set(s.uid, { ...r, uid: s.uid, key: chartKey(sy, t), candles: c })); pump.current(); });
    }
    if (wait < Infinity) timer.current = setTimeout(() => pump.current(), wait);
  };
  useEffect(() => { const ids = new Set(list.map((s) => s.uid)); for (const k of state.current.keys()) if (!ids.has(k)) state.current.delete(k); if ([...runs.keys()].some((k) => !ids.has(k))) put((m) => { for (const k of [...m.keys()]) if (!ids.has(k)) m.delete(k); }); pump.current(); }, [list, candles, symbol, tf, live]);
  useEffect(() => { alive.current = true; const f = () => pump.current(); document.addEventListener('visibilitychange', f); return () => { alive.current = false; document.removeEventListener('visibilitychange', f); if (timer.current) clearTimeout(timer.current); }; }, []);
}
