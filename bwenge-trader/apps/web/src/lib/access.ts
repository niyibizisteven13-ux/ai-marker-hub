import { useSyncExternalStore } from 'react';
import { signedOut } from './net.js';

export interface OwnKey { provider: string; name: string; model: string; models: string[]; last4: string; bad: boolean; /** The one that answers now. */ on: boolean }
export interface AccessState {
  limited: boolean; plan: string | null; ads: boolean; aiLeft: number | null; /** Of how many a month, on a plan. */ aiOf: number | null; until: number | null; signalsLeft: number | null; opened: string[]; /** Set when the plan is a Bwenge one. */ upgradeUrl: string | null;
  key: OwnKey | null; keys: OwnKey[]; providers: Array<{ id: string; name: string; keys: string }>; /** The server has an AI of its own. */ aiReady: boolean; /** The small free one is running. */ liteReady?: boolean; /** They chose it. */ lite?: boolean; admin: boolean; /** In the first month of their account. */ fresh?: boolean; /** Something can be paid with. */ pays: boolean; /** One line from the owner, for everybody. */ notice?: string | null;
}
export type PayWay = 'card' | 'momo' | 'binance' | 'hand';
export interface Shop { plans: Array<{ id: string; name: string; usd: number; ai: number }>; ways: PayWay[]; test?: boolean }
export const WAY: Record<PayWay, [string, string]> = { card: ['Card', 'Mastercard or Visa'], momo: ['Mobile money', 'MTN or Airtel'], binance: ['Binance Pay', 'USDT and other coins'], hand: ['Transfer', 'Checked by a person'] };
export const usd = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
/** Why the box opened: what was just used up, what the person came to change, or how a payment ended. */
export type Wall = 'ai' | 'signal' | 'auto' | 'plans' | 'key' | 'yes' | 'no' | 'soon';

let state: AccessState | null = null, wall: Wall | null = null, on = 0, timer: ReturnType<typeof setInterval> | undefined; const subs = new Set<() => void>(), tell = () => subs.forEach((f) => f());
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const take = (j: AccessState | null) => { const next = j && Array.isArray(j.opened) && Array.isArray(j.providers) && Array.isArray(j.keys) ? j : null; if (!same(state, next)) { state = next; tell(); } };
export const loadAccess = async (fresh = false) => { try { const r = await fetch(`/api/access${fresh ? '?fresh=1' : ''}`); signedOut(r); if (r.ok) take(await r.json() as AccessState | null); } catch { /* keep what is known */ } };
// Someone who comes back from paying sees it at once.
const wake = () => { if (!document.hidden) void loadAccess(true); };
const subscribe = (f: () => void) => { subs.add(f); if (on++ === 0) { void loadAccess(); timer = setInterval(() => { if (!document.hidden) void loadAccess(); }, 60_000); document.addEventListener('visibilitychange', wake); } return () => { subs.delete(f); if (--on === 0) { clearInterval(timer); document.removeEventListener('visibilitychange', wake); } }; };
/** The same, for code outside a component. */
export const peekAccess = () => state;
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
export async function change(path: 'key' | 'use' | 'model' | 'forget', body: object = {}): Promise<string | null> { const r = await post<AccessState>(`/api/access/${path}`, body); if (!r.ok) return r.error; take(r.data); return null; }
/** Back from a payment page, or sent here to buy: `/?paid=yes`, `/?plans`. The address is cleaned, so a reload does not repeat it. */
if (typeof window !== 'undefined') { const q = new URLSearchParams(window.location.search), paid = q.get('paid'), to: Wall | null = paid === 'yes' || paid === 'no' || paid === 'soon' ? paid : q.has('plans') ? 'plans' : null; if (to) { wall = to; q.delete('paid'); q.delete('plans'); window.history.replaceState(null, '', `${window.location.pathname}${q.size ? `?${q}` : ''}`); } }
