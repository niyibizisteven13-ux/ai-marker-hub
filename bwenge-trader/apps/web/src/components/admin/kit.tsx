import { useEffect, useState, type ReactNode } from 'react';
import { usd } from '../../lib/access.js';
import { Dialog } from '../pro/Dialog.js';
import '../../pro.css';

export type Place = 'app' | 'email' | 'broker';
export type Way = 'card' | 'momo' | 'binance' | 'hand';
export type SwitchId = 'site' | 'join' | 'ai' | 'ads' | 'orders' | 'tests';
export interface Ad { id: string; place: Place; state: 'asked' | 'agreed' | 'on'; by: string; line: string; url: string; until: number | null; shown: number; clicks: number; on: boolean; held?: boolean; contact?: string; weeks?: number; price?: number; pic?: number }
export interface Bill { id: string; ref: string; email: string; name: string; usd: number; by: Way; at: number; state: string; note: string | null }
export interface Person { id: string; email: string; name: string | null; via: string[]; at: number; seen: number; off: boolean; plan: string | null; until: number | null; gift: boolean; bought: boolean; keys: string[]; asked: number; spent: number }
export interface Cost { id: string; name: string; usd: number; at: number; monthly?: boolean; ended?: number }
export interface Month { month: string; usd: number; ads: number; out: number }
export interface Desk {
  at: number; watching: number; count: { people: number; today: number; week: number; fresh: number; paying: number }; people: Person[]; months: Month[]; by: Partial<Record<Way, number>>; ways: Array<{ id: Way; ready: boolean; open: boolean }>; all: number; waiting: Bill[]; paid: Bill[];
  plans: Array<{ id: string; name: string; usd: number; ai: number }>; rwf: number | null; hand: string; ads: { ads: Ad[]; rates: Record<Place, number> } | null; health: Array<{ name: string; state: 'on' | 'off' | 'warn'; note: string }>; ai: { answers: number; failed: number; last: string | null };
  control: { switches: Record<SwitchId, boolean>; notice: { text: string; until: number | null } | null; free: { ai: number; signals: number }; costs: Cost[]; log: Array<{ at: number; who: string; what: string }> } | null;
}
export type Send = (path: string, body: object) => Promise<Desk | null>;
export type AdSend = (path: string, body: object) => Promise<{ added?: string } | null>;
export const PLACE: Record<Place, string> = { app: 'In the app', email: 'In alert emails', broker: 'For new traders' }, PLACES = Object.keys(PLACE) as Place[], BY: Record<Way, string> = { card: 'Card', momo: 'Mobile money', binance: 'Binance Pay', hand: 'Transfer' };
export const date = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }), clock = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
export const monthName = (m: string, long?: boolean) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: long ? 'long' : 'short', ...(long ? { year: 'numeric' } : {}), timeZone: 'UTC' });
export const many = (n: number, one: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : one === 'person' ? 'people' : one === 'story' ? 'stories' : `${one}s`}`, money = (n: number) => (n < 0 ? `−${usd(-n)}` : usd(n)), digits = (s: string) => s.replace(/[^\d.]/g, '').slice(0, 9);

export const Head = ({ title, children }: { title: string; children?: ReactNode }) => <div className="ad-title"><h1>{title}</h1>{children}</div>;
export const Toggle = ({ on, label, off, onChange }: { on: boolean; label: string; off?: boolean; onChange: (on: boolean) => void }) => <button type="button" role="switch" aria-checked={on} aria-label={label} className="ad-sw" disabled={off} onClick={() => onChange(!on)}><i /></button>;

interface Asked { title: string; text: string; yes: string; red?: boolean; answer: (yes: boolean) => void }
let show: ((a: Asked | null) => void) | null = null;
/** Asks before something that people feel. */
export const ask = (title: string, text: string, yes: string, red?: boolean) => new Promise<boolean>((ok) => (show ? show({ title, text, yes, red, answer: ok }) : ok(false)));
export function AskHost() {
  const [a, setA] = useState<Asked | null>(null); useEffect(() => { show = setA; return () => { show = null; }; }, []); if (!a) return null; const end = (yes: boolean) => { a.answer(yes); setA(null); };
  return <Dialog title={a.title} onClose={() => end(false)} foot={<><button className="ax-alt" data-first onClick={() => end(false)}>Cancel</button><button className={`ax-go${a.red ? ' bad' : ''}`} onClick={() => end(true)}>{a.yes}</button></>}><p className="ad-ask">{a.text}</p></Dialog>;
}
/** True for a moment after something was saved. */
export function useSaved(): [string | null, (k: string) => void] { const [s, set] = useState<string | null>(null); useEffect(() => { if (!s) return; const t = setTimeout(() => set(null), 1800); return () => clearTimeout(t); }, [s]); return [s, set]; }
