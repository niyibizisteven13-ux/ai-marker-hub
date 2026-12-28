import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { readWhole, writeWhole } from './file.js';

export type Via = 'email' | 'google' | 'bwenge';
/** One person. The id never changes; a person who came from Bwenge first keeps their Bwenge id. */
export interface Account { id: string; email: string; name?: string; via: Via[]; /** Their Bwenge id, once linked. */ bwenge?: string; /** The email was proved, by a code, Google or Bwenge. Only a proved email joins two ways of signing in. */ proved: boolean; at: number; seen: number; /** The owner closed it. */ off?: boolean }
export type Accounts = ReturnType<typeof createAccounts>;
export const cleanEmail = (v: unknown): string | null => { const e = String(v ?? '').trim().toLowerCase(); return e.length <= 120 && /^[^\s@<>",;:()]+@[^\s@<>",;:()]+\.[a-z0-9-]{2,}$/.test(e) ? e : null; };
const CODE_MS = 10 * 60_000, TRIES = 5, HOUR = 3_600_000;

export function createAccounts(o: { file: string; now?: () => number; log?: (m: string) => void }) {
  const now = o.now ?? Date.now, log = o.log ?? (() => {}), all = new Map<string, Account>(), pepper = randomBytes(32); let late: ReturnType<typeof setTimeout> | null = null;
  for (const a of readWhole<{ accounts?: Account[] }>(o.file, log)?.accounts ?? []) if (a && typeof a.id === 'string' && typeof a.email === 'string') all.set(a.id, { ...a, via: Array.isArray(a.via) ? a.via : [] });
  const save = () => { if (late) clearTimeout(late); late = null; try { writeWhole(o.file, JSON.stringify({ accounts: [...all.values()] })); } catch (e) { log(`accounts not saved: ${(e as Error).message}`); } }, soon = () => { late ??= setTimeout(save, 20_000); late.unref?.(); };
  const byEmail = (email: string) => [...all.values()].find((a) => a.proved && a.email === email);
  const join = (a: Account, via: Via, name?: string) => { a.seen = now(); if (!a.via.includes(via)) a.via.push(via); if (name && !a.name) a.name = name.slice(0, 60); save(); return a; };
  const make = (x: Omit<Account, 'at' | 'seen'>): Account => { const a = { ...x, at: now(), seen: now() }; all.set(a.id, a); save(); return a; };

  // Codes live in memory only, never written down, and are kept as a keyed hash.
  const codes = new Map<string, { hash: Buffer; until: number; tries: number }>(), sent = new Map<string, number[]>(); const hash = (email: string, code: string) => createHmac('sha256', pepper).update(`${email}|${code}`).digest();
  return {
    /** Someone who proved this email with a code or with Google. */
    enter(email: string, via: 'email' | 'google', name?: string): { account: Account; fresh: boolean } { const a = byEmail(email); return a ? { account: join(a, via, name), fresh: false } : { account: make({ id: `fx_${randomBytes(10).toString('hex')}`, email, ...(name ? { name: name.slice(0, 60) } : {}), via: [via], proved: true }), fresh: true }; },
    /** Someone sent by the main Bwenge site. */
    bwenge(userId: string, email: string, proved: boolean): { account: Account; fresh: boolean } {
      const linked = [...all.values()].find((a) => a.bwenge === userId) ?? all.get(userId);
      if (linked) { linked.bwenge = userId; if (linked.id === userId && email && !byEmail(email)) { linked.email = email; linked.proved = proved; } else if (proved && linked.email === email) linked.proved = true; return { account: join(linked, 'bwenge'), fresh: false }; }
      const same = proved ? byEmail(email) : undefined; if (same && !same.bwenge) { same.bwenge = userId; return { account: join(same, 'bwenge'), fresh: false }; }
      return { account: make({ id: userId, email, via: ['bwenge'], bwenge: userId, proved: proved && !same }), fresh: true };
    },
    /** A new code for this address, or why not. The caller sends it; nothing else ever sees it. */
    code(email: string): { code: string } | { error: string } {
      const t = now(), mine = (sent.get(email) ?? []).filter((x) => t - x < HOUR); if (mine.length && t - mine.at(-1)! < 45_000) return { error: 'We just sent a code. Wait a minute before asking again.' }; if (mine.length >= 5) return { error: 'Too many codes for this address. Try again in an hour.' };
      if (sent.size > 5000) for (const [k, v] of sent) if (t - (v.at(-1) ?? 0) > HOUR) sent.delete(k); for (const [k, c] of codes) if (c.until < t) codes.delete(k);
      sent.set(email, [...mine, t]); const code = String(randomInt(0, 1_000_000)).padStart(6, '0'); codes.set(email, { hash: hash(email, code), until: t + CODE_MS, tries: 0 }); return { code };
    },
    /** The email could not be sent: the person may ask again at once. */
    unsent(email: string) { codes.delete(email); const s = sent.get(email); s?.pop(); },
    check(email: string, code: string): 'ok' | 'wrong' | 'over' {
      const c = codes.get(email); if (!c || c.until < now()) { codes.delete(email); return 'over'; } if (++c.tries > TRIES) { codes.delete(email); return 'over'; }
      if (!timingSafeEqual(c.hash, hash(email, code.replace(/\D/g, '').slice(0, 6)))) return c.tries >= TRIES ? (codes.delete(email), 'over') : 'wrong'; codes.delete(email); return 'ok';
    },
    /** A person with a session, perhaps from before accounts were kept. */
    seen(id: string, email: string) { const a = all.get(id); if (!a) { if (id !== 'owner' && id !== 'local') make({ id, email, via: ['bwenge'], bwenge: id, proved: false }); } else if (now() - a.seen > 10 * 60_000) { a.seen = now(); soon(); } },
    /** Has this person been here before? */
    knows: (email: string, bwengeId?: string): boolean => (!!email && !!byEmail(email)) || (!!bwengeId && (all.has(bwengeId) || [...all.values()].some((a) => a.bwenge === bwengeId))),
    closed: (id: string) => !!all.get(id)?.off,
    close(id: string, off: boolean): boolean { const a = all.get(id); if (!a) return false; if (off) a.off = true; else delete a.off; save(); return true; },
    bwengeOf: (id: string): string | null => all.get(id)?.bwenge ?? null, get: (id: string) => all.get(id) ?? null, list: () => [...all.values()].sort((a, b) => b.seen - a.seen),
  };
}
