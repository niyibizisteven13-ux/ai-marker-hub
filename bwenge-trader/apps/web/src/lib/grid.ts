import { useCallback, useEffect, useMemo, useState } from 'react';
import { TF_MS, type Timeframe } from '@bwenge/engine';
import { isSymbolId, SYMBOL_IDS, type SymbolId } from '@bwenge/data';

export type GridId = '1' | '2v' | '2h' | '3l' | '3v' | '4' | '6' | '8';
export const GRIDS: Array<[GridId, number, string, string]> = [['1', 1, 'One chart', 'M4 5h16v14H4z'], ['2v', 2, 'Two, side by side', 'M4 5h16v14H4zM12 5v14'], ['2h', 2, 'Two, stacked', 'M4 5h16v14H4zM4 12h16'], ['3l', 3, 'One large, two small', 'M4 5h16v14H4zM13 5v14M13 12h7'], ['3v', 3, 'Three, side by side', 'M4 5h16v14H4zM9.3 5v14M14.7 5v14'], ['4', 4, 'Four', 'M4 5h16v14H4zM12 5v14M4 12h16'], ['6', 6, 'Six', 'M4 5h16v14H4zM9.3 5v14M14.7 5v14M4 12h16'], ['8', 8, 'Eight', 'M4 5h16v14H4zM8 5v14M12 5v14M16 5v14M4 12h16']];
export interface Pane { symbol: SymbolId; tf: Timeframe }
export interface GridState { id: GridId; active: number; panes: Pane[]; sameSymbol: boolean; sameTf: boolean }
const START: SymbolId[] = ['XAUUSD', 'BTCUSD', 'EURUSD', 'US500', 'ETHUSD', 'GBPUSD', 'USOIL', 'NAS100'].filter(isSymbolId); for (const id of SYMBOL_IDS) if (START.length < 8 && !START.includes(id)) START.push(id);
export function parseGrid(raw: string | null): GridState {
  const base: GridState = { id: '1', active: 0, panes: START.map((symbol) => ({ symbol, tf: 'H1' as Timeframe })), sameSymbol: false, sameTf: false };
  try { const o = JSON.parse(raw ?? 'null') as Partial<GridState> | null; if (!o) return base; const g = GRIDS.find((x) => x[0] === o.id) ?? GRIDS[0]!; const ok = Array.isArray(o.panes) ? o.panes.filter((p) => p && isSymbolId(p.symbol) && Object.hasOwn(TF_MS, p.tf)) : []; return { id: g[0], active: Number.isInteger(o.active) && o.active! >= 0 && o.active! < g[1] ? o.active! : 0, panes: base.panes.map((p, i) => ok[i] ?? p), sameSymbol: o.sameSymbol === true, sameTf: o.sameTf === true }; } catch { return base; }
}
const KEY = 'bwenge.grid.v1';
/** Several charts at once. The one in use is the real chart, with every tool; choosing another moves the tools there, and each chart keeps its place. */
export function useGrid(symbol: SymbolId, tf: Timeframe, go: (p: Pane) => void) {
  const [g, set] = useState<GridState>(() => { try { return parseGrid(localStorage.getItem(KEY)); } catch { return parseGrid(null); } });
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(g)); } catch { /* ignore */ } }, [g]);
  const n = GRIDS.find((x) => x[0] === g.id)![1], at = (i: number): Pane => (i === g.active ? { symbol, tf } : { symbol: g.sameSymbol ? symbol : g.panes[i]!.symbol, tf: g.sameTf ? tf : g.panes[i]!.tf });
  const activate = useCallback((i: number) => { const p = at(i); set((s) => ({ ...s, active: i, panes: s.panes.map((x, j) => (j === s.active ? { symbol, tf } : x)) })); go(p); }, [g, symbol, tf, go]); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = useCallback((id: GridId) => set((s) => { const k = GRIDS.find((x) => x[0] === id)![1]; const used = new Set<SymbolId>([symbol]), free = [...START, ...SYMBOL_IDS]; const panes = s.panes.map((p, i) => { if (i === 0 || !used.has(p.symbol)) { used.add(p.symbol); return p; } const next = free.find((x) => !used.has(x)) ?? p.symbol; used.add(next); return { ...p, symbol: next }; }); return { ...s, id, active: 0, panes: k > 1 ? panes : s.panes }; }), [symbol]);
  return useMemo(() => ({ ...g, n, at, activate, choose, put: (p: Partial<GridState>) => set((s) => ({ ...s, ...p })), setPane: (i: number, p: Partial<Pane>) => set((s) => ({ ...s, panes: s.panes.map((x, j) => (j === i ? { ...x, ...p } : x)) })) }), [g, n, activate, choose]); // eslint-disable-line react-hooks/exhaustive-deps
}
export type GridCtl = ReturnType<typeof useGrid>;
