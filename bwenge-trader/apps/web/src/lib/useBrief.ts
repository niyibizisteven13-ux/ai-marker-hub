import { useEffect, useState } from 'react';

export interface BriefData {
  brief?: { symbol?: string; weekStart: number; builtAt: number; price: number | null; weekOpen: number | null; gap: number | null; priorWeek: { open: number; high: number; low: number; close: number } | null; rangeSoFar: { high: number; low: number } | null; dailyAtr: number | null; levels: Array<{ label: string; price: number }>; events: Array<{ time: number; title: string; forecast?: string; previous?: string }> };
  edge?: { builtAt: number; days: number; trades: number; items: Array<{ key: string; label: string; trades: number; winRate: number; avgR: number; reliable: boolean; verdict: 'good' | 'weak' | 'neutral' | 'unproven' }> };
  review?: { day: string; at: number; text: string };
  autopilot?: { enabled: boolean; runsToday: number; cap: number; notes: Array<{ at: number; question: string; answer: string; plan: { direction: 'long' | 'short'; entry: number; stop: number; targets: number[]; rr: number } | null; steps: string[]; error?: string }>; score: { trades: number; winRate: number; avgR: number; totalR: number; reliable: boolean } };
  radar?: { heat: 'calm' | 'active' | 'hot'; heatScore: number; tilt: 'up' | 'down' | 'mixed' | 'none'; themes: Array<{ id: string; label: string; count: number; dir: number }>; top: Array<{ title: string; source: string; time: number; label: string; dir: number }>; headlines: number };
  news: { state: string; upcoming: Array<{ time: number; title: string; forecast?: string; previous?: string }>; headlines: Array<{ title: string; source: string; time: number }> };
}
/** The week, the news and what has worked, from the server. Refreshed every few minutes. */
export function useBrief(symbol = 'XAUUSD') {
  const [data, setData] = useState<BriefData | null>(null); const [error, setError] = useState(false); const [again, setAgain] = useState(0);
  useEffect(() => { let alive = true; setData(null); const load = () => fetch(`/api/brief?symbol=${symbol}`).then((r) => (r.ok ? r.json() : Promise.reject())).then((j) => { if (alive) { setData(j); setError(false); } }).catch(() => { if (alive) setError(true); }); load(); const t = setInterval(load, 5 * 60_000); return () => { alive = false; clearInterval(t); }; }, [symbol, again]);
  return { data, error, retry: () => { setError(false); setAgain((n) => n + 1); } };
}

export interface MemoryBook { size: number; wins: number; builtAt: number; building: boolean; bySource?: Record<string, number>; check: { verdict: 'helps' | 'no_edge' | 'too_few'; text: string; testSize: number } | null }
export interface MemoryData extends MemoryBook { moves?: MemoryBook | null }
/** The signal memory: how many past setups the agent can compare with, and whether comparing them has helped. */
export function useMemory(symbol = 'XAUUSD') {
  const [data, setData] = useState<MemoryData | null>(null);
  useEffect(() => { let alive = true; setData(null); const load = () => fetch(`/api/memory?symbol=${symbol}`).then((r) => (r.ok ? r.json() : Promise.reject())).then((j) => { if (alive) setData(j); }).catch(() => {}); load(); const t = setInterval(load, 10 * 60_000); return () => { alive = false; clearInterval(t); }; }, [symbol]);
  return data;
}
