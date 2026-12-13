import { useCallback, useEffect, useRef, useState } from 'react';
import type { PaperOrder, PaperSnap, PaperStats } from './usePaper.js';

export interface Quality { verdict: 'useful' | 'weak' | 'too_few'; auc: number; testSize: number; text: string }
export interface ModelInfo { info: { samples: number; trainedAt: number; quality: { buy: Quality; sell: Quality } } | null; note?: string; outlook: { at: number; outlook: { buy: { chance: number; base: number; expectedR: number }; sell: { chance: number; base: number; expectedR: number }; lean: 'buy' | 'sell' | 'none' } | null } | null; rules: { stopAtr: number; rr: number; maxBars: number } }
export interface BotStatus {
  off?: boolean; canControl: boolean; config: { on: boolean; riskPercent: number; dailyLossR: number; brains: { model: boolean; engine: boolean } }; markets: string[];
  account: Omit<PaperSnap, 'open' | 'closed'> & { open: PaperOrder[]; closed: PaperOrder[] }; verdict: string; todayR: number;
  byBrain: { model: PaperStats; engine: PaperStats }; byMarket: Record<string, PaperStats>; models: Record<string, ModelInfo>; activity: Array<{ at: number; symbol: string; text: string }>;
}
const H = { 'Content-Type': 'application/json', 'X-Requested-With': 'bwenge' };

/** The AI bot's demo account, refreshed every 15 seconds. `act` switches, funds or retrains it (owner only). */
export function useBot() {
  const [status, setStatus] = useState<BotStatus | null>(null); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null); const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const load = useCallback(() => { fetch('/api/bot').then((r) => (r.ok ? r.json() : null)).then((j) => { if (alive.current && j) setStatus(j); }).catch(() => {}); }, []);
  useEffect(() => { load(); const t = setInterval(load, 15_000); return () => clearInterval(t); }, [load]);
  const act = useCallback(async (path: 'control' | 'fund' | 'train', body: object = {}): Promise<string | null> => {
    setBusy(true); setMsg(null); let problem: string | null = null;
    try { const r = await fetch(`/api/bot/${path}`, { method: 'POST', headers: H, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({})); if (!r.ok) problem = (j.error as string) || 'That did not work.'; }
    catch { problem = 'Could not reach the server.'; } finally { setBusy(false); load(); }
    setMsg(problem); return problem;
  }, [load]);
  return { status, busy, msg, act };
}
