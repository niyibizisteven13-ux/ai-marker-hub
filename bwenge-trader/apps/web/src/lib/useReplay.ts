import { useEffect, useMemo, useState } from 'react';
import { TF_MS, type Candle, type Timeframe } from '@bwenge/engine';
import type { SymbolId } from '@bwenge/data';
import { closedBy, startAt, useTape } from './tape.js';

export interface Practice { side: 1 | -1 | 0; at: number; done: number[] }
/** Practice trades while replaying: percent of price, before costs. */
export const trade = (p: Practice, side: 1 | -1 | 0, price: number): Practice => { const done = p.side ? [...p.done, (p.side * (price - p.at) * 100) / p.at] : p.done; return { side, at: price, done }; };
const NONE: Candle[] = [];
const FLAT: Practice = { side: 0, at: 0, done: [] };
/** Walks through the candles as if they were happening now. It keeps a moment, not a candle, so the market and the timeframe can change on the way and every other chart on the screen can stand at the same moment. */
export function useReplay(loaded: Candle[], symbol: SymbolId, tf: Timeframe, deep: boolean) {
  const ms = TF_MS[tf];
  const [at, setAt] = useState<number | null>(null), [playing, setPlaying] = useState(false), [speed, setSpeed] = useState(2), [practice, setPractice] = useState<Practice>(FLAT);
  // What the chart already holds is used when it reaches the moment; before that, a tape of the past.
  const held = at === null || !deep || (loaded.length > 0 && loaded[0]!.time + 20 * ms <= at), tape = useTape(symbol, tf, held ? null : at), candles = held ? loaded : tape.c ?? NONE;
  const stop = () => { setAt(null); setPlaying(false); setPractice(FLAT); }; useEffect(() => setPractice(FLAT), [symbol]); // a trade belongs to its market
  const n = useMemo(() => (at === null ? candles.length : closedBy(candles, at, ms)), [candles, at, ms]), shown = useMemo(() => (at === null ? candles : candles.slice(0, n)), [candles, at, n]);
  const seek = (i: number) => { const c = candles[Math.max(1, Math.min(candles.length - 1, i))]; if (c) setAt(c.time + ms); }, step = (by: number) => { if (!n) return; if (n + by >= candles.length && held) setPlaying(false); seek(n - 1 + by); };
  useEffect(() => { if (!playing || at === null) return; const t = setTimeout(() => step(1), 1000 / speed); return () => clearTimeout(t); }); // each step schedules the next
  const price = shown[shown.length - 1]?.close ?? 0;
  /** Straight to a day in the past; the timeframe grows when small candles do not go back that far. Says what it did, or null when there is nothing. */
  const [going, setGoing] = useState(false), go = async (t: number) => { setGoing(true); const r = deep ? await startAt(symbol, tf, t).catch(() => null) : loaded.length > 20 ? { tf, at: Math.max(t, loaded[19]!.time + ms), first: loaded[0]!.time } : null; setGoing(false); if (r) { setAt(r.at); setPlaying(false); setPractice(FLAT); } return r; };
  return { /** The past is on its way. */ loading: going || (!held && tape.c === null), /** This market has nothing at that moment. */ empty: !held && tape.c !== null && n === 0, more: held ? null : tape.more, go, on: at !== null, /** The moment every chart stands at. */ at, shown, n, total: candles.length, playing, speed, setSpeed, seek, step, play: setPlaying, start: () => { if (candles.length > 20) { seek(Math.floor(candles.length * 0.7)); setPlaying(false); } }, stop, practice, price, act: (s: 1 | -1 | 0) => { if (price > 0) setPractice((p) => (p.side === s ? p : trade(p, s, price))); } };
}
export type ReplayCtl = ReturnType<typeof useReplay>;
