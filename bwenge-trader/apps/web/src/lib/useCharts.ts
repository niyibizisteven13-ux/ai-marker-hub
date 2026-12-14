import { useCallback, useEffect, useRef, useState } from 'react';
import type { Drawing } from '@bwenge/engine';

export type SnapKind = 'analysis' | 'entry' | 'exit' | 'refused' | 'saved';
export type Show = 'all' | 'failed' | 'wins' | 'trades' | 'analyses' | 'saved';
export interface SnapTrade { orderId: string; time?: number; direction: 'long' | 'short'; entry: number; stop: number; target: number; outcome?: string; r?: number; pnl?: number; source?: string }
export interface SnapPlan { direction: 'long' | 'short'; entry: number; stop: number; targets: number[]; rr: number; reason?: string }
/** One remembered chart, as the list shows it (the candles load when it is opened). */
export interface SnapRow { id: string; at: number; kind: SnapKind; symbol: string; tf: string; price: number | null; title: string; why?: string; note?: string; question?: string; plan?: SnapPlan | null; trade?: SnapTrade; bars: number; marks: number }
export interface ChartSnap extends Omit<SnapRow, 'bars' | 'marks'> { candles: Array<[number, number, number, number, number]>; drawings: Drawing[] }
export interface ChartsList { off?: boolean; charts: SnapRow[]; notes: Array<{ at: number; text: string }>; count: { charts: number; failed: number; wins: number; notes: number; talks: number } }
const H = { 'Content-Type': 'application/json', 'X-Requested-With': 'bwenge' };

export const isFailed = (s: Pick<SnapRow, 'kind' | 'trade'>) => s.kind === 'refused' || (s.kind === 'exit' && ((s.trade?.r ?? 0) < 0 || s.trade?.outcome === 'expired' || s.trade?.outcome === 'sl'));
export const isWin = (s: Pick<SnapRow, 'kind' | 'trade'>) => s.kind === 'exit' && (s.trade?.r ?? 0) > 0;

/** The person's chart memory: every chart kept for them (orders, results, refusals, AI analyses, charts they saved) and their notes. */
export function useCharts(show: Show, symbol: string | null, q: string) {
  const [data, setData] = useState<ChartsList | null>(null); const [msg, setMsg] = useState<string | null>(null); const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const load = useCallback(() => {
    const p = new URLSearchParams({ limit: '60', ...(show === 'saved' ? { kind: 'saved' } : { show }), ...(symbol ? { symbol } : {}), ...(q.trim() ? { q: q.trim() } : {}) });
    fetch(`/api/charts?${p}`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (alive.current && j) setData(j); }).catch(() => {});
  }, [show, symbol, q]);
  useEffect(() => { load(); const t = setInterval(load, 30_000); return () => clearInterval(t); }, [load]);
  const post = useCallback(async (path: 'save' | 'delete' | 'remember' | 'forget', body: object): Promise<{ ok: boolean; json: unknown }> => {
    setMsg(null);
    try { const r = await fetch(`/api/charts/${path}`, { method: 'POST', headers: H, body: JSON.stringify(body) }); const j = (await r.json().catch(() => ({}))) as { error?: string }; if (!r.ok) setMsg(j.error || 'That did not work.'); load(); return { ok: r.ok, json: j }; }
    catch { setMsg('Could not reach the server.'); return { ok: false, json: null }; }
  }, [load]);
  const open = useCallback(async (id: string): Promise<ChartSnap | null> => { try { const r = await fetch(`/api/charts/${encodeURIComponent(id)}`); return r.ok ? ((await r.json()) as ChartSnap) : null; } catch { return null; } }, []);
  return { data, msg, load, post, open };
}

/** Saves the chart on screen (the server adds the candles itself). Returns an error text, or null when it is kept. */
export async function saveChart(x: { symbol: string; drawings: Drawing[]; plan?: SnapPlan | null; note?: string }): Promise<string | null> {
  try { const r = await fetch('/api/charts/save', { method: 'POST', headers: H, body: JSON.stringify({ ...x, drawings: x.drawings.slice(-60) }) }); if (r.ok) return null; const j = (await r.json().catch(() => ({}))) as { error?: string }; return j.error || 'The chart could not be saved.'; }
  catch { return 'Could not reach the server.'; }
}
