import { useSyncExternalStore } from 'react';
import type { Study } from './studies.js';
import { NEW_INDICATOR } from './pineExamples.js';

/** The panel under the chart, and the script open in it. Any part of the page can open it. */
export type DockTab = 'pine' | 'tester';
export interface Draft { /** The copy of it on the chart. */ uid: string | null; code: string; /** The code when it was last saved. */ saved: string | null; /** Changes when another script is opened, so the editor starts afresh. */ id: number }
export interface DockState { tab: DockTab | null; h: number; draft: Draft; /** Which strategy the tester shows. */ test: string | null }
const KEY = 'bwenge.dock.v1', CODE = 'bwenge.pine.draft.v1';
export const clampDock = (h: number, room: number) => Math.round(Math.min(Math.max(200, room * 0.75), Math.max(180, Number.isFinite(h) ? h : 340)));
export const titleOf = (code: string) => /^\s*(?:indicator|strategy|study)\(\s*(?:title\s*=\s*)?(["'])(.*?)\1/m.exec(code)?.[2]?.trim().slice(0, 40) || 'Untitled';
const read = (k: string): Record<string, unknown> => { try { const j = JSON.parse(localStorage.getItem(k) ?? 'null') as unknown; return j && typeof j === 'object' ? (j as Record<string, unknown>) : {}; } catch { return {}; } };
const first = (): DockState => { const d = read(KEY), c = read(CODE), code = typeof c.code === 'string' && c.code.trim() ? c.code.slice(0, 60_000) : NEW_INDICATOR; return { tab: d.tab === 'pine' || d.tab === 'tester' ? d.tab : null, h: typeof d.h === 'number' ? d.h : 340, draft: { uid: typeof c.uid === 'string' ? c.uid : null, code, saved: typeof c.saved === 'string' ? c.saved : null, id: 1 }, test: null }; };

let s: DockState | null = null; const subs = new Set<() => void>(), get = () => (s ??= first());
function set(n: Partial<DockState>) { s = { ...get(), ...n }; try { if ('tab' in n || 'h' in n) localStorage.setItem(KEY, JSON.stringify({ tab: s.tab, h: s.h })); if (n.draft) localStorage.setItem(CODE, JSON.stringify({ uid: s.draft.uid, code: s.draft.code, saved: s.draft.saved })); } catch { /* kept for this visit */ } subs.forEach((f) => f()); }
export const useDock = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, get, get);

/** Unsaved work is never thrown away without asking. */
const mayLeave = () => { const d = get().draft; return d.code === d.saved || d.code === NEW_INDICATOR || !d.code.trim() || window.confirm(`“${titleOf(d.code)}” has changes that are not saved. Leave them?`); };
export const dock = {
  get, open: (tab: DockTab) => set({ tab }), close: () => set({ tab: null }), flip: (tab: DockTab) => set({ tab: get().tab === tab ? null : tab }), size: (h: number) => set({ h }), test: (uid: string) => set({ test: uid }),
  /** Typing. */ edit: (code: string) => set({ draft: { ...get().draft, code } }),
  /** What was just kept, and where it is on the chart. */ kept: (uid?: string) => { const d = get().draft; set({ draft: { ...d, saved: d.code, uid: uid ?? d.uid } }); },
  /** Opens another script. */ load(code: string, uid: string | null = null, saved: string | null = null): boolean { const d = get().draft; if (uid && uid === d.uid) { set({ tab: 'pine' }); return true; } if (!mayLeave()) return false; set({ tab: 'pine', draft: { uid, code, saved, id: d.id + 1 } }); return true; },
  /** Opens the script behind something on the chart. */ show: (x: Study) => dock.load(x.code ?? '', x.uid, x.code ?? ''),
};
