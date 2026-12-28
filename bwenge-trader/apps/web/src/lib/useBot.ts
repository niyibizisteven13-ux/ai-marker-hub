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
export interface StopSettings {
  pace?: 'slow' | 'calm' | 'fast';  sides: 'both' | 'buy' | 'sell'; tf: string; candle: 'ai' | 'last' | 'inside' | 'range'; bars: number; buffer: 'atr' | 'fixed'; bufferAtr: number; stop: 'range' | 'atr' | 'fixed'; stopAtr: number; target: 'r' | 'atr' | 'fixed'; targetR: number; targetAtr: number;
  fixed: Record<string, { buffer: number; stop: number; target: number }>; size: 'risk' | 'lots'; lots: Record<string, number>; minutes: number; maxSpread: Record<string, number>; maxPending: number; sessions: { asia: boolean; london: boolean; newyork: boolean }; news: boolean; oco: boolean;
}
export interface BotLeg { side: 'buy' | 'sell'; entry: number; stop: number; target: number; lots: number; risk: number; state: string; note: string; ticket?: string; fill?: number; pnl?: number; now: number | null }
export interface BotSetup { id: string; mode: 'paper' | 'real'; symbol: string; ref: { kind: 'last' | 'inside' | 'range'; tf: string; bars: number; high: number; low: number }; oco: boolean; at: number; expires: number; why: string; legs: BotLeg[]; account?: string; demo?: boolean }
export interface BotReal { account: string; label: string; demo: boolean; live: boolean; can: boolean; why: string; balance?: number; equity?: number; free?: number; score: { trades: number; wins: number; net: number; today: number; currency: string }; todayR: number }
export interface TrendCoin { symbol: string; vote: number; /** Usual move of the next week, as a part of the price. */ week: number | null; value?: number | null; pnl?: number | null; entry?: number; stop?: number }
export interface TrendStatus { on: boolean; start: number; since: number; equity: number | null; hold: number | null; fees: number; days: number; curve: Array<{ day: number; equity: number; hold: number }>; trades: number; won: number; coins: TrendCoin[]; model: { score: number; plain: number; samples: number; trainedAt: number; tried?: number; better?: number } }
export interface BotStatus {
  off?: boolean; canControl: boolean; config: { on: boolean; riskPercent: number; dailyLossR: number; brains: { model: boolean; engine: boolean; trend?: boolean }; entry: 'market' | 'stops'; mode: 'paper' | 'real'; stops: StopSettings }; stops?: { setups: BotSetup[]; other: { waiting: number; open: number } | null; ai: boolean }; real?: BotReal; markets: string[];
  account: Omit<PaperSnap, 'open' | 'closed'> & { open: PaperOrder[]; closed: PaperOrder[] }; verdict: string; todayR: number;
  byBrain: { model: PaperStats; engine: PaperStats; stops?: PaperStats }; byMarket: Record<string, PaperStats>; learning?: LearningStatus; /** Only for the owner. */ models?: Record<string, ModelInfo>; trend?: TrendStatus; activity: Array<{ at: number; symbol: string; text: string }>;
}
const H = { 'Content-Type': 'application/json', 'X-Requested-With': 'bwenge' };

/** The AI bot: its settings, its orders and its account. `act` switches, funds or retrains it (owner only). */
export function useBot() {
  const [status, setStatus] = useState<BotStatus | null>(null); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null); const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const load = useCallback(() => { fetch('/api/bot').then((r) => (r.ok ? r.json() : null)).then((j) => { if (alive.current && j) setStatus(j); }).catch(() => {}); }, []);
  // Orders that wait can fill at any moment, so they are asked for more often.
  const every = status?.stops?.setups.some((x) => x.legs.some((l) => l.state !== 'closed' && l.state !== 'cancelled' && l.state !== 'expired' && l.state !== 'refused')) ? 4_000 : 15_000;
  useEffect(() => { load(); }, [load]); useEffect(() => { const t = setInterval(load, every); return () => clearInterval(t); }, [load, every]);
  const act = useCallback(async (path: 'control' | 'fund' | 'train' | 'drop', body: object = {}): Promise<string | null> => {
    setBusy(true); setMsg(null); let problem: string | null = null;
    try { const r = await fetch(`/api/bot/${path}`, { method: 'POST', headers: H, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({})); if (!r.ok) problem = (j.error as string) || 'That did not work.'; }
    catch { problem = 'Could not reach the server.'; } finally { setBusy(false); load(); }
    setMsg(problem); return problem;
  }, [load]);
  return { status, busy, msg, act, reload: load };
}
