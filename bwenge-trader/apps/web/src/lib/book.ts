import { useEffect, useState } from 'react';
import type { SymbolId } from '@bwenge/data';
export interface Book { at: number; bids: Array<[number, number]>; asks: Array<[number, number]>; trades: Array<[number, number, number, 1 | -1]> }
/** Joins neighbouring prices so that the ladder shows a useful stretch of the market. Bids round down and asks up, so no size looks better than it is. */
export function joinLevels(side: Array<[number, number]>, step: number, up: boolean): Array<[number, number]> { if (!(step > 0)) return side; const m = new Map<number, number>(); for (const [p, s] of side) { const k = (up ? Math.ceil(p / step - 1e-9) : Math.floor(p / step + 1e-9)) * step; m.set(Number(k.toFixed(10)), (m.get(Number(k.toFixed(10))) ?? 0) + s); } return [...m]; }
/** The exchange's own order book and last trades, as they change. */
export function useBook(symbol: SymbolId) {
  const [book, setBook] = useState<Book | null>(null), [lost, setLost] = useState(false);
  useEffect(() => { setBook(null); setLost(false); const es = new EventSource(`/api/book/stream?symbol=${symbol}`); let next: Book | null = null, raf = 0; es.onmessage = (e) => { try { next = JSON.parse(e.data as string) as Book; } catch { return; } if (!raf) raf = requestAnimationFrame(() => { raf = 0; setBook(next); setLost(false); }); }; es.onerror = () => setLost(true); return () => { es.close(); cancelAnimationFrame(raf); }; }, [symbol]);
  return { book, lost };
}
