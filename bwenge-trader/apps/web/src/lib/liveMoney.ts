import { useMemo, useCallback, useSyncExternalStore } from 'react';
import { specOf } from '@bwenge/data';
import { livePrices } from './markets.js';
import type { PaperOrder, PaperSnap } from './usePaper.js';

const cents = (n: number) => Math.round(n * 100) / 100;
/** An open trade at this price: what closing it now would give, costs included. A waiting order only learns the price. */
export function orderAt(o: PaperOrder, price: number | null): PaperOrder {
  const m = o.mark; if (!m || price === null || !(price > 0)) return o; if (o.status !== 'open' || m.each === undefined) return { ...o, mark: { ...m, price } };
  const pnl = (price - o.signal.entryPrice) * (o.signal.direction === 'long' ? 1 : -1) * m.each - (m.cost ?? 0);
  return { ...o, mark: { ...m, price }, floatingPnl: cents(pnl), floatingR: o.riskAmount > 0 ? cents(pnl / o.riskAmount) : o.floatingR ?? null };
}
/** How a finished order reads: where it ended, and in a word how. One that never opened made nothing, so it shows no money. */
export function ended(o: PaperOrder): { opened: boolean; exit: number | null; word: string } {
  const how = o.outcome; if (how === 'cancelled' || how === 'expired' || o.status === 'cancelled') return { opened: false, exit: null, word: how === 'expired' ? 'Not opened, time ran out' : 'Not opened, cancelled' };
  const told = Number(/ at ([\d.]+\d)$/.exec(o.note ?? '')?.[1]); return { opened: true, exit: o.stop?.exit ?? o.exit ?? (how === 'tp' ? o.signal.takeProfits[0]! : how === 'sl' ? o.signal.stopLoss : told > 0 ? told : null), word: how === 'tp' ? 'Target' : how === 'sl' ? 'Stop' : how === 'manual' ? 'Closed by you' : 'Closed on time' };
}
/** The account at the prices of this moment. A market without a live price keeps what the server said. */
export function snapAt<T extends Pick<PaperSnap, 'balance' | 'equity' | 'floating' | 'open'>>(s: T, priceOf: (symbol: string) => number | null): T {
  if (!s.open.length) return s; const open = s.open.map((o) => orderAt(o, priceOf(specOf(o.signal.symbol).id))), floating = cents(open.reduce((n, o) => n + (o.floatingPnl ?? 0), 0));
  return { ...s, open, floating, equity: cents(s.balance + floating) };
}
/** The account, moving with the market: every price that arrives moves the profit, the way a trading terminal does. */
export function useLiveSnap<T extends Pick<PaperSnap, 'balance' | 'equity' | 'floating' | 'open'>>(s: T | null): T | null {
  const ids = [...new Set((s?.open ?? []).map((o) => specOf(o.signal.symbol).id))].sort().join(' '), list = useMemo(() => (ids ? ids.split(' ') : []), [ids]);
  const sub = useCallback((f: () => void) => { const off = list.map((id) => livePrices.subscribe(id, f)); return () => off.forEach((x) => x()); }, [list]), now = () => list.map((id) => livePrices.get(id) ?? '').join(' '), seen = useSyncExternalStore(sub, now, () => '');
  return useMemo(() => (s ? snapAt(s, livePrices.get) : null), [s, seen]); // eslint-disable-line react-hooks/exhaustive-deps
}
