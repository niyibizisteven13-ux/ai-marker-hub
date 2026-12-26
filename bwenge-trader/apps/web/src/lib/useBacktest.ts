import { TF_MS, type Timeframe } from '@bwenge/engine';
import { useCallback, useEffect, useRef, useState } from 'react';

export interface Group { trades: number; wins: number; winRate: number; avgR: number; totalR: number; reliable: boolean }
export interface BtReport {
  replay: import('./replay.js').ReplayTrade[];
  params: { days: number; strategies: string; exit: string; tf?: BtTf }; from: number; to: number; candles: number;
  metrics: { trades: number; wins: number; winRate: number; ci: [number, number]; avgR: number; avgWinR: number; avgLossR: number; profitFactor: number | null; maxDrawdownR: number; maxDrawdownPct: number; returnPct: number; maxLosingStreak: number; reliable: boolean; warning: string | null };
  byStrategy: { zones: Group; swift: Group }; bySession: Record<string, Group>; byDirection: Record<string, Group>; equity: number[];
  split: { before: Group; after: Group; verdict: 'too_few' | 'holds' | 'fails' | 'mixed'; text: string };
  trades: Array<{ time: number; dir: 'buy' | 'sell'; entry: number; exit: number; outcome: string; r: number; strategy: 'swift' | 'zones' }>; notes: string[];
}
export interface BtStatus { state: 'off' | 'downloading' | 'ready' | 'error'; candles: number; days: number; error?: string }
export interface BtSettings { days: 30 | 90 | 180 | 365 | 730 | 1825; strategies: 'both' | 'smc' | 'swift'; exit: 'tp1' | 'tp2' | 'managed'; /** The candles it trades on. */ tf: BtTf }
export type BtTf = 'M5' | 'M15' | 'H1' | 'H4';
/** The test that fits a chart: its own timeframe, or the nearest one that can be tested. */
export const btTf = (tf: Timeframe): BtTf => { const m = TF_MS[tf] / 60_000; return m <= 10 ? 'M5' : m <= 45 ? 'M15' : m < 240 ? 'H1' : 'H4'; };
/** The longest test each candle size has the history for: crypto has years, the other markets what their feed still gives. */
export const btDays = (tf: BtTf, crypto: boolean) => (crypto ? { M5: 90, M15: 365, H1: 1825, H4: 1825 } : { M5: 30, M15: 365, H1: 365, H4: 365 })[tf];
export const DEFAULT_BT: BtSettings = { days: 90, strategies: 'both', exit: 'managed', tf: 'M15' };

/** Backtests on the server's real gold history. The page only shows what the server computed. */
export function useBacktest(symbol = 'XAUUSD') {
  const [status, setStatus] = useState<BtStatus | null>(null); const [report, setReport] = useState<BtReport | null>(null); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  useEffect(() => { setReport(null); setStatus(null); }, [symbol]); // a gold report is never shown as bitcoin's
  const alive = useRef(true); useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const load = useCallback(() => { fetch(`/api/backtest/status?symbol=${symbol}`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (alive.current && j) setStatus(j); }).catch(() => {}); }, [symbol]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (status?.state !== 'downloading') return; const t = setInterval(load, 5000); return () => clearInterval(t); }, [status?.state, load]);
  const run = useCallback(async (s: BtSettings) => {
    setBusy(true); setError(null);
    try { const r = await fetch('/api/backtest', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'bwenge' }, body: JSON.stringify({ ...s, symbol }) }); const j = await r.json().catch(() => ({})); if (r.ok) setReport(j as BtReport); else setError(j.error || 'The backtest failed.'); }
    catch { setError('Could not reach the server.'); } finally { setBusy(false); load(); }
  }, [load, symbol]);
  return { status, report, busy, error, run };
}
