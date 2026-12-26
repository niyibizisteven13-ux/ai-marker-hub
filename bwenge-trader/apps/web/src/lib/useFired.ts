import { useCallback, useEffect, useState } from 'react';

export interface FiredAlert { id: string; symbol: string; text: string; firedAt: number; firedPrice?: number }
interface WatchRow { id: string; symbol: string; text: string; status: string; firedAt?: number; firedPrice?: number }
const KEY = 'bwenge.alerts.seen';

/** The alerts that fired after `seen` (newest first). Pure, so it is easy to test. */
export function newlyFired(recent: WatchRow[], seen: number): FiredAlert[] {
  return recent.filter((w) => w.status === 'fired' && typeof w.firedAt === 'number' && w.firedAt > seen).map((w) => ({ id: w.id, symbol: w.symbol, text: w.text, firedAt: w.firedAt!, firedPrice: w.firedPrice })).sort((a, b) => b.firedAt - a.firedAt);
}
const readSeen = (): number | null => { try { const v = localStorage.getItem(KEY); return v === null ? null : Number(v); } catch { return null; } };
const writeSeen = (t: number) => { try { localStorage.setItem(KEY, String(t)); } catch { /* storage off */ } };

/**
 * Tells the person, on the page, when an alert they set has fired: a banner, and a system notification if they allowed it. It works whether or not email is set
 * up on the server (the server marks the alert fired either way). Checks every 15 seconds. The first visit starts from now, so old alerts do not flood the screen.
 */
export function useFired(enabled: boolean) {
  const [fired, setFired] = useState<FiredAlert[]>([]);
  useEffect(() => {
    if (!enabled) return; let alive = true; if (readSeen() === null) writeSeen(Date.now());
    const load = () => fetch('/api/watches').then((r) => (r.ok ? r.json() : Promise.reject())).then((j: { recent?: WatchRow[] }) => {
      if (!alive) return; const seen = readSeen() ?? Date.now(), fresh = newlyFired(j.recent ?? [], seen); if (!fresh.length) return;
      writeSeen(Math.max(...fresh.map((f) => f.firedAt))); setFired((cur) => [...fresh, ...cur].slice(0, 5));
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') for (const f of fresh) { try { new Notification(`Fidxtrade alert · ${f.symbol}`, { body: `${f.text}${f.firedPrice ? `. Price now ${f.firedPrice}.` : ''}`, tag: `watch-${f.id}` }); } catch { /* not allowed here */ } }
    }).catch(() => {});
    load(); const t = setInterval(load, 15_000); return () => { alive = false; clearInterval(t); };
  }, [enabled]);
  const dismiss = useCallback((id?: string) => setFired((cur) => (id ? cur.filter((f) => f.id !== id) : [])), []);
  return { fired, dismiss };
}
