import { useEffect, useRef } from 'react';
import { post } from './access.js';
import { positionStats, type UserDrawing } from './tools.js';
import type { DrawCtl } from './useUserDrawings.js';

export interface Ended { id: string; side: 'long' | 'short'; how: 'target' | 'stop' | 'removed'; r: number }
const KEY = (s: string) => `bwenge.drawn.v1.${s}`, known = (s: string): string[] => { try { const j = JSON.parse(localStorage.getItem(KEY(s)) ?? '[]'); return Array.isArray(j) ? j.filter((x) => typeof x === 'string') : []; } catch { return []; } }, keep = (s: string, ids: string[]) => { try { localStorage.setItem(KEY(s), JSON.stringify(ids.slice(-80))); } catch { /* storage full */ } };
/** The longs and shorts among the drawings, as the server follows them. */
export const positionsIn = (items: UserDrawing[]) => items.flatMap((d) => { if (d.tool !== 'long' && d.tool !== 'short') return []; const s = positionStats(d); return s.valid ? [{ id: d.id, side: d.tool, entry: s.entry, stop: s.stop, target: s.target, at: d.pts[0]!.t }] : []; });
export const endText = (e: Ended, name: string) => `${e.side === 'long' ? 'Long' : 'Short'} on ${name} ${e.how === 'target' ? 'reached the target' : 'hit the stop'}, ${e.r > 0 ? '+' : ''}${e.r}R. Kept in Memory.`;
/** Tells the server which positions are drawn, and takes off the ones that reached their stop or target. */
export function useDrawn(draw: DrawCtl, name: string, on: boolean, say: (m: string) => void) {
  const now = useRef({ draw, name, say }); now.current = { draw, name, say }; const list = positionsIn(draw.items), sign = JSON.stringify(list.map(({ at: _, ...x }) => x));
  useEffect(() => {
    if (!on) return; let live = true; const symbol = draw.symbol;
    const sync = async () => {
      const mine = positionsIn(now.current.draw.items), was = known(symbol), gone = was.filter((id) => !mine.some((m) => m.id === id)); if (now.current.draw.symbol !== symbol || (!mine.length && !gone.length)) return;
      const r = await post<{ ended: Ended[] }>('/api/charts/drawn', { symbol, list: mine, gone }); if (!r.ok || !live) return; const ended = r.data.ended; keep(symbol, mine.map((m) => m.id).filter((id) => !ended.some((e) => e.id === id)));
      for (const e of ended) now.current.draw.remove(e.id); if (ended.length) now.current.say(endText(ended.at(-1)!, now.current.name));
    };
    const first = setTimeout(() => void sync(), 1200), t = setInterval(() => { if (!document.hidden) void sync(); }, 20_000), back = () => { if (!document.hidden) void sync(); }; document.addEventListener('visibilitychange', back);
    return () => { live = false; clearTimeout(first); clearInterval(t); document.removeEventListener('visibilitychange', back); };
  }, [draw.symbol, on, sign]);
}
