import { useCallback, useEffect, useRef, useState } from 'react';

export interface Group { trades: number; wins: number; winRate: number; avgR: number; totalR: number; reliable: boolean }
export interface BtReport {
  replay: import('./replay.js').ReplayTrade[];
  params: { days: number; strategies: string; exit: string }; from: number; to: number; candles: number;
  metrics: { trades: number; wins: number; winRate: number; ci: [number, number]; avgR: number; avgWinR: number; avgLossR: number; profitFactor: number | null; maxDrawdownR: number; maxDrawdownPct: number; returnPct: number; maxLosingStreak: number; reliable: boolean; warning: string | null };
  byStrategy: { zones: Group; swift: Group }; bySession: Record<string, Group>; byDirection: Record<string, Group>; equity: number[];
  split: { before: Group; after: Group; verdict: 'too_few' | 'holds' | 'fails' | 'mixed'; text: string };
  trades: Array<{ time: number; dir: 'buy' | 'sell'; entry: number; exit: number; outcome: string; r: number; strategy: 'swift' | 'zones' }>; notes: string[];
}
export interface BtStatus { state: 'off' | 'downloading' | 'ready' | 'error'; candles: number; days: number; error?: string }
export interface BtSettings { days: 30 | 90 | 180 | 365; strategies: 'both' | 'smc' | 'swift'; exit: 'tp1' | 'tp2' | 'managed' }
export const DEFAULT_BT: BtSettings = { days: 90, strategies: 'both', exit: 'managed' };

/** Backtests on the server's real gold history. The page only shows what the server computed. */
export function useBacktest() {
  const [status, setStatus] = useState<BtStatus | null>(null); const [report, setReport] = useState<BtReport | null>(null); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const alive = useRef(true); useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const load = useCallback(() => { fetch('/api/backtest/status').then((r) => (r.ok ? r.json() : null)).then((j) => { if (alive.current && j) setStatus(j); }).catch(() => {}); }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (status?.state !== 'downloading') return; const t = setInterval(load, 5000); return () => clearInterval(t); }, [status?.state, load]);
  const run = useCallback(async (s: BtSettings) => {
    setBusy(true); setError(null);
    try { const r = await fetch('/api/backtest', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'bwenge' }, body: JSON.stringify(s) }); const j = await r.json().catch(() => ({})); if (r.ok) setReport(j as BtReport); else setError(j.error || 'The backtest failed.'); }
    catch { setError('Could not reach the server.'); } finally { setBusy(false); load(); }
  }, [load]);
  return { status, report, busy, error, run };
}
