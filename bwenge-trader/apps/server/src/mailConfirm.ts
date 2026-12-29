import { createHash, randomBytes } from 'node:crypto';
import { readWhole, writeWhole } from './file.js';

/** A trade offered in an email. Saying yes to it uses the demo account and nothing else: this file knows no broker. */
export interface Offer { user: string; symbol: string; name: string; side: 'long' | 'short'; entry: number; stop: number; target: number; digits: number; at: number; until: number }
export interface ConfirmOptions {
  file: string; baseUrl: string; now?: () => number; log?: (m: string) => void; price: (symbol: string) => number | null; closed?: (user: string) => boolean;
  /** The demo account. */ paper: (user: string, o: { direction: 'long' | 'short'; entry?: number; stop: number; target: number; symbol: string }) => Promise<{ result: string; error?: string }>;
  /** It was taken: the idea is an order now. */ taken?: (offer: Offer) => void;
}
export type Look = { state: 'ok'; offer: Offer; /** Now: at the price. Wait: price ran on, so an order waits at the entry. */ how: 'now' | 'wait' } | { state: 'gone' | 'done' | 'late' | 'over'; offer?: Offer };
const LASTS = 2 * 3_600_000;
/** Links that confirm one demo trade from an email. Each is a secret, works once, and ends by itself. The file holds only a print of it, so nobody can use the file. */
export function createMailConfirm(o: ConfirmOptions) {
  const now = o.now ?? Date.now, log = o.log ?? (() => {}), print = (k: string) => createHash('sha256').update(k).digest('hex'), s = readWhole<{ offers: Record<string, Offer & { done?: true }> }>(o.file, log) ?? { offers: {} }, going = new Set<string>();
  const save = () => { try { writeWhole(o.file, JSON.stringify(s)); } catch (e) { log(`email trades: could not save, ${(e as Error).message}`); } };
  const look = (key: string): Look => {
    const f = /^[\w-]{40,60}$/.test(key) ? s.offers[print(key)] : undefined; if (!f || o.closed?.(f.user)) return { state: 'gone' }; if (f.done) return { state: 'done', offer: f }; if (now() > f.until) return { state: 'late', offer: f };
    const p = o.price(f.symbol), k = f.side === 'long' ? 1 : -1, risk = Math.abs(f.entry - f.stop); if (p === null) return { state: 'ok', offer: f, how: 'wait' }; if (k * (p - f.stop) <= 0 || k * (p - f.target) >= 0) return { state: 'over', offer: f };
    return { state: 'ok', offer: f, how: k * (p - f.entry) <= 0.25 * risk ? 'now' : 'wait' };
  };
  return {
    /** A new link for one trade. */
    link(f: Omit<Offer, 'at' | 'until'>): string { const t = now(), key = randomBytes(32).toString('base64url'); for (const [k, v] of Object.entries(s.offers)) if (t - v.until > 24 * 3_600_000) delete s.offers[k]; s.offers[print(key)] = { ...f, at: t, until: t + LASTS }; save(); return `${o.baseUrl}/trade?k=${key}`; },
    look,
    /** The button was pressed. */
    async take(key: string): Promise<Look & { error?: string }> {
      const l = look(key); if (l.state !== 'ok') return l; const id = print(key), f = l.offer; if (going.has(id)) return { state: 'done', offer: f }; going.add(id);
      try { const r = await o.paper(f.user, { direction: f.side, ...(l.how === 'wait' ? { entry: f.entry } : {}), stop: f.stop, target: f.target, symbol: f.symbol }); if (r.result !== 'ok') return { ...l, error: r.error ?? 'The demo account did not take it.' }; s.offers[id]!.done = true; save(); o.taken?.(f); log(`email trade confirmed on demo: ${f.symbol} ${f.side}`); return l; }
      catch (e) { log(`email trades: ${(e as Error).message}`); return { ...l, error: 'That did not work. Open the app and try there.' }; } finally { going.delete(id); }
    },
  };
}
export type MailConfirm = ReturnType<typeof createMailConfirm>;
