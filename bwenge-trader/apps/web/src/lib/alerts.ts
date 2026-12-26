import { useCallback, useEffect, useState } from 'react';

export type AlertKind = 'above' | 'below' | 'close_above' | 'close_below' | 'rsi_above' | 'rsi_below' | 'ema_above' | 'ema_below' | 'script';
export interface AlertRow { id: string; symbol: string; kind: AlertKind; price: number; tf: string; text: string; note: string; expiresAt: number }
export interface NewAlert { symbol: string; kind: AlertKind; price: number; tf: string; hours: number; note: string; /** A script's own alert. */ code?: string; inputs?: Record<string, string | number | boolean>; title?: string }
const post = async (path: string, body: unknown) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'bwenge' }, body: JSON.stringify(body) }).catch(() => null); if (!r) return 'No connection.'; if (r.ok) return null; const j = (await r.json().catch(() => null)) as { error?: string } | null; return j?.error ?? 'That did not work.'; };
/** The alerts waiting on the server. They work with the page closed. */
export function useAlerts(on: boolean) {
  const [active, setActive] = useState<AlertRow[]>([]);
  const load = useCallback(async () => { if (!on || document.hidden) return; try { const r = await fetch('/api/watches'); if (!r.ok) return; const j = (await r.json()) as { active?: AlertRow[] }; setActive((old) => (JSON.stringify(old) === JSON.stringify(j.active ?? []) ? old : j.active ?? [])); } catch { /* keep what is shown */ } }, [on]);
  useEffect(() => { void load(); if (!on) return; const t = setInterval(() => void load(), 15_000); return () => clearInterval(t); }, [load, on]);
  return { on, active, add: async (a: NewAlert) => { const e = await post('/api/watches/add', a); void load(); return e; }, cancel: async (id: string) => { const e = await post('/api/watches/cancel', { id }); void load(); return e; } };
}
export type AlertsCtl = ReturnType<typeof useAlerts>;
