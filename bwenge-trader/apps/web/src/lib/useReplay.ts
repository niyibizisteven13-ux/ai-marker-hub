import { useEffect, useMemo, useState } from 'react';
import type { Candle } from '@bwenge/engine';

export interface Practice { side: 1 | -1 | 0; at: number; done: number[] }
/** Practice trades while replaying: percent of price, before costs. */
export const trade = (p: Practice, side: 1 | -1 | 0, price: number): Practice => { const done = p.side ? [...p.done, (p.side * (price - p.at) * 100) / p.at] : p.done; return { side, at: price, done }; };

/** Walks through the candles on the chart one by one, as if they were happening now. Cut by time, so the timeframe can change on the way. */
export function useReplay(candles: Candle[], symbol: string) {
  const [cut, setCut] = useState<number | null>(null), [playing, setPlaying] = useState(false), [speed, setSpeed] = useState(2), [practice, setPractice] = useState<Practice>({ side: 0, at: 0, done: [] });
  const stop = () => { setCut(null); setPlaying(false); setPractice({ side: 0, at: 0, done: [] }); }; useEffect(stop, [symbol]); // another market, another story
  const n = useMemo(() => { if (cut === null) return candles.length; let lo = 0, hi = candles.length; while (lo < hi) { const m = (lo + hi) >> 1; if (candles[m]!.time <= cut) lo = m + 1; else hi = m; } return lo; }, [candles, cut]), shown = useMemo(() => (cut === null ? candles : candles.slice(0, Math.max(2, n))), [candles, cut, n]);
  const seek = (i: number) => { const c = candles[Math.max(1, Math.min(candles.length - 1, i))]; if (c) setCut(c.time); }, step = (by: number) => { if (n + by >= candles.length) setPlaying(false); seek(n - 1 + by); };
  useEffect(() => { if (!playing || cut === null) return; const t = setTimeout(() => step(1), 1000 / speed); return () => clearTimeout(t); }); // each step schedules the next
  const price = shown[shown.length - 1]?.close ?? 0;
  return { on: cut !== null, shown, n, total: candles.length, playing, speed, setSpeed, seek, step, play: setPlaying, start: () => { if (candles.length > 20) { seek(Math.floor(candles.length * 0.7)); setPlaying(false); } }, stop, practice, price, act: (s: 1 | -1 | 0) => setPractice((p) => (p.side === s ? p : trade(p, s, price))) };
}
export type ReplayCtl = ReturnType<typeof useReplay>;
