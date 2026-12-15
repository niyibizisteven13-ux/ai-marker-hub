import { useCallback, useEffect, useRef, useState } from 'react';
import type { PaperOrder, PaperSnap, PaperStats } from './usePaper.js';

export interface Quality { verdict: 'useful' | 'weak' | 'too_few'; auc: number; testSize: number; text: string }
export interface ModelInfo { info: { samples: number; trainedAt: number; quality: { buy: Quality; sell: Quality } } | null; note?: string; outlook: { at: number; outlook: { buy: { chance: number; base: number; expectedR: number }; sell: { chance: number; base: number; expectedR: number }; lean: 'buy' | 'sell' | 'none' } | null } | null; rules: { stopAtr: number; rr: number; maxBars: number } }
export interface LearnStat { n: number; avgR: number; sd: number; winRate: number; lo90: number; hi90: number }
export interface LearnRule extends LearnStat { key: string; kind: 'avoid' | 'favour'; text: string; since: number }
export interface LearnVariant { id: string; label: string; stopAtr: number; rr: number; maxBars: number; control: boolean; stat: LearnStat; open: number }
export interface LearningStatus {
  on: boolean; champion: { stopAtr: number; rr: number; maxBars: number; minEdge: number; requireUseful: boolean }; championStat: LearnStat; variants: LearnVariant[]; rules: LearnRule[]; diary: Array<{ day: string; headline: string; lines: string[] }>; events: Array<{ at: number; kind: string; text: string }>;
  causes: Record<string, number>; lessons: number; taught: number; recent: Array<{ at: number; symbol: string; variant: string; real: boolean; direction: string; r: number; outcome: string; causes: string[] }>;
}
export interface BotStatus {
  off?: boolean; canControl: boolean; config: { on: boolean; riskPercent: number; dailyLossR: number; brains: { model: boolean; engine: boolean } }; markets: string[];
  account: Omit<PaperSnap, 'open' | 'closed'> & { open: PaperOrder[]; closed: PaperOrder[] }; verdict: string; todayR: number;
  byBrain: { model: PaperStats; engine: PaperStats }; byMarket: Record<string, PaperStats>; learning?: LearningStatus; models: Record<string, ModelInfo>; activity: Array<{ at: number; symbol: string; text: string }>;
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
