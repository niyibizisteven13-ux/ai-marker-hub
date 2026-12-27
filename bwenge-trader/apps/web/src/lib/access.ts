import { useSyncExternalStore } from 'react';
import { signedOut } from './net.js';

export interface OwnKey { provider: string; name: string; model: string; models: string[]; last4: string; bad: boolean }
export interface AccessState {
  limited: boolean; plan: string | null; ads: boolean; aiLeft: number | null; signalsLeft: number | null; opened: string[]; upgradeUrl: string; plans: Array<{ name: string; rwf: number }>;
  key: OwnKey | null; providers: Array<{ id: string; name: string; keys: string }>; /** The server has an AI of its own. */ aiReady: boolean; /** May sell the ad space. */ sponsor: boolean;
}
/** Why the box opened: what was just used up, or what the person came to change. */
export type Wall = 'ai' | 'signal' | 'auto' | 'plans' | 'key' | 'ads';

let state: AccessState | null = null, wall: Wall | null = null, on = 0, timer: ReturnType<typeof setInterval> | undefined; const subs = new Set<() => void>(), tell = () => subs.forEach((f) => f());
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const take = (j: AccessState | null) => { const next = j && Array.isArray(j.opened) && Array.isArray(j.providers) ? j : null; if (!same(state, next)) { state = next; tell(); } };
export const loadAccess = async (fresh = false) => { try { const r = await fetch(`/api/access${fresh ? '?fresh=1' : ''}`); signedOut(r); if (r.ok) take(await r.json() as AccessState | null); } catch { /* keep what is known */ } };
// Someone who comes back from paying sees it at once.
const wake = () => { if (!document.hidden) void loadAccess(true); };
const subscribe = (f: () => void) => { subs.add(f); if (on++ === 0) { void loadAccess(); timer = setInterval(() => { if (!document.hidden) void loadAccess(); }, 60_000); document.addEventListener('visibilitychange', wake); } return () => { subs.delete(f); if (--on === 0) { clearInterval(timer); document.removeEventListener('visibilitychange', wake); } }; };
/** What this person may use. Null without a server that counts, which means everything is open. */
export const useAccess = (): AccessState | null => useSyncExternalStore(subscribe, () => state);
const wallSubs = new Set<() => void>();
export const openWall = (w: Wall | null) => { wall = w; wallSubs.forEach((f) => f()); };
export const useWall = (): Wall | null => useSyncExternalStore((f) => { wallSubs.add(f); return () => { wallSubs.delete(f); }; }, () => wall);
export const asWall = (v: unknown): Wall | undefined => (v === 'ai' || v === 'signal' || v === 'key' ? v : undefined);

export async function post<T>(path: string, body: object = {}): Promise<{ ok: true; data: T } | { ok: false; error: string; wall?: Wall }> {
  try { const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'bwenge' }, body: JSON.stringify(body) }), j = await r.json().catch(() => ({})) as any; return r.ok ? { ok: true, data: j as T } : { ok: false, error: j.error ?? 'Could not do that.', wall: asWall(j.wall) }; }
  catch { return { ok: false, error: 'Could not reach the server.' }; }
}
/** Changes that answer with the new state. */
export async function change(path: 'key' | 'model' | 'forget', body: object = {}): Promise<string | null> { const r = await post<AccessState>(`/api/access/${path}`, body); if (!r.ok) return r.error; take(r.data); return null; }
