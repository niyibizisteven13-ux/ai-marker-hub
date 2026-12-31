import { asWall, openWall } from './access.js';
import { useCallback, useEffect, useRef, useState } from 'react';

export interface PaperStats { trades: number; wins: number; winRate: number; ci: [number, number]; avgR: number; totalR: number; profitFactor: number | null; maxDrawdownR: number; reliable: boolean; curve: number[] }
export interface PaperOrder { id: string; source: 'ai' | 'engine' | 'manual' | 'bot'; tag?: string; signal: { id: string; symbol?: string; direction: 'long' | 'short'; entryPrice: number; stopLoss: number; takeProfits: number[]; riskReward: number }; lots: number; riskAmount: number; createdAt: number; status: 'pending' | 'open' | 'closed' | 'cancelled'; outcome?: 'tp' | 'sl' | 'expired' | 'cancelled' | 'manual' | 'timeout'; why?: string; closedAt?: number; rNet?: number; pnl?: number; note?: string; /** Where it was closed, when that was not its stop or target. */ exit?: number; stop?: { exit?: number }; floatingR?: number | null; floatingPnl?: number | null; /** What the profit is made of: the price now, money for one whole step of price, and the costs of closing. */ mark?: { price: number | null; each?: number; cost?: number } }
export interface PaperSnap { balance: number; equity: number; floating: number; start: number; riskPercent: number; autoFollow: { engine: boolean; ai: boolean }; /** AI plans rest until tomorrow after losses in a row. */ resting?: boolean; /** May our AI learn from when this person trades? */ teach?: boolean; open: PaperOrder[]; closed: PaperOrder[]; ideas: { plan: { direction: 'long' | 'short'; entry: number; stop: number; targets: number[]; rr: number } | null; symbol?: string }; score: { ai: PaperStats; engine: PaperStats; manual: PaperStats; all: PaperStats } }
const H = { 'Content-Type': 'application/json', 'X-Requested-With': 'bwenge' };

/** The simulated account from the server, refreshed every 20 seconds (every 5 while a trade is open) and after every action. The profit between two answers comes from useLiveSnap. `bump` makes it reload at once (for example after the agent made a plan). */
export function usePaper(bump: unknown = 0, symbol = 'XAUUSD') {
  const [snap, setSnap] = useState<PaperSnap | null>(null); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null); const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const load = useCallback(() => { fetch('/api/paper').then((r) => (r.ok ? r.json() : null)).then((j) => { if (alive.current && j) setSnap(j); }).catch(() => {}); }, []);
  const some = !!snap?.open.length; useEffect(() => { load(); }, [load]); useEffect(() => { const t = setInterval(() => { if (!document.hidden) load(); }, some ? 5000 : 20_000); return () => clearInterval(t); }, [load, some]);
  useEffect(() => { if (bump) { const t = setTimeout(load, 400); return () => clearTimeout(t); } }, [bump, load]);
  /** Does something on the account. Resolves to null when it worked, or the reason in plain words when it did not. */
  const act = useCallback(async (path: string, body: object = {}): Promise<string | null> => {
    setBusy(true); setMsg(null); let problem: string | null = null;
    try { const r = await fetch(`/api/paper/${path}`, { method: 'POST', headers: H, body: JSON.stringify(path === 'open' ? { symbol, ...body } : body) }); const j = await r.json().catch(() => ({})); if (asWall(j.wall)) openWall(asWall(j.wall)!); if (!r.ok) problem = (j.error as string) || ({ duplicate: 'Already followed.', full: 'Too many open orders.', too_big: 'That size risks more than 5% of the account.', nodata: 'No data yet.', closed: 'That signal has ended.', changed: 'The plan has changed. Look again.', busy: 'The AI already has a trade there. One at a time.' } as Record<string, string>)[j.result as string] || 'Could not do that.'; }
    catch { problem = 'Could not reach the server.'; } finally { setBusy(false); load(); }
    setMsg(problem); return problem;
  }, [load, symbol]);
  return { snap, busy, msg, act };
}
