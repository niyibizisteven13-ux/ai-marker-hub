import { useCallback, useEffect, useState } from 'react';
import type { CheckedPlan } from '@bwenge/core';
import type { Drawing } from '@bwenge/engine';

/** A pattern our own brain would draw, with its numbered points. */
export interface Idea { id: string; at: number; shape: string; side: 'long' | 'short'; stage: 'forming' | 'broke'; points: Array<{ t: number; price: number }>; /** Points 1 and 3 make one edge, 2 and 4 the other. */ edged: boolean; level: number; chance: number; base: number; proven: boolean; plan: { entry: number; stop: number; target: number } | null }
const KEY = 'bwenge.ifa.seen', seen = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]; } catch { return []; } };
/** One answer for each shape, and one more when it breaks. */
const mark = (i: Idea) => `${i.id}:${i.stage}`;

/** The shape as a trader draws it: two edges, or a line from point to point with the line price has to cross. The points carry their numbers. */
export function ideaDrawings(i: Idea): Drawing[] {
  const id = (k: string) => `ai-ifa-${i.id}-${k}`, last = i.points[i.points.length - 1]!;
  const name = i.shape[0]!.toUpperCase() + i.shape.slice(1), numbers = i.points.map((p, n): Drawing => ({ type: 'note', id: id(`n${n}`), timeframe: 'M15', time: p.t, price: p.price, text: String(n + 1) }));
  if (i.edged && i.points.length === 4) { const edge = (a: number, b: number, label: string): Drawing => { const p = i.points[a]!, q = i.points[b]!, end = Math.max(i.points[3]!.t, Math.min(i.at, q.t + (q.t - p.t))); return { type: 'trend', id: id(`e${a}`), timeframe: 'M15', t1: p.t, p1: p.price, t2: end, p2: p.price + ((q.price - p.price) * (end - p.t)) / (q.t - p.t), extend: false, label }; }; return [edge(0, 2, name), edge(1, 3, ''), ...numbers]; }
  return [...i.points.slice(1).map((p, n): Drawing => ({ type: 'trend', id: id(`l${n}`), timeframe: 'M15', t1: i.points[n]!.t, p1: i.points[n]!.price, t2: p.t, p2: p.price, extend: false, label: '' })),
    ...numbers,
    { type: 'line', id: id('b'), kind: i.side === 'long' ? 'resistance' : 'support', timeframe: 'M15', price: i.level, from: last.t, to: null, label: name }];
}
export function ideaPlan(i: Idea): CheckedPlan | null {
  if (!i.plan) return null; const { entry, stop, target } = i.plan, risk = Math.abs(entry - stop); if (!(risk > 0)) return null;
  return { direction: i.side, entry, stop, targets: [target], reason: i.shape, rr: Math.round((Math.abs(target - entry) / risk) * 100) / 100, rr2: null, risk };
}
/** What the brain proposes on this market. Asked for only while the fifteen-minute chart is live. */
export function useIfa(symbol: string, on: boolean) {
  const [idea, setIdea] = useState<(Idea & { of: string }) | null>(null), [done, setDone] = useState<string[]>(seen);
  useEffect(() => { if (!on) return; let live = true; const load = () => { if (document.hidden) return; fetch(`/api/ifa?symbol=${symbol}`).then((r) => (r.ok ? r.json() : null)).then((j: { idea: Idea | null } | null) => { if (live && j) setIdea(j.idea && { ...j.idea, of: symbol }); }).catch(() => {}); }; const first = setTimeout(load, 2500), t = setInterval(load, 120_000); return () => { live = false; clearTimeout(first); clearInterval(t); }; }, [symbol, on]);
  const answer = useCallback((i: Idea) => setDone((d) => { const n = [...d, mark(i)].slice(-60); try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* private window */ } return n; }), []);
  return { idea: on && idea && idea.of === symbol && !done.includes(mark(idea)) ? idea : null, answer };
}
