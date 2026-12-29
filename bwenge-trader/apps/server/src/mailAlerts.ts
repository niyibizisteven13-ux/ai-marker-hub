import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isSymbolId, specOf, type SymbolId } from '@bwenge/data';
import type { BoardRow } from './board.js';
import { readWhole, writeWhole } from './file.js';
import { topicName, type BigMove } from './newsMind.js';

/** What a person asked to be emailed about. Nobody gets any of it until they switch it on. */
export interface MailPrefs { signals: boolean; moves: boolean; /** Their own plans and trades: the entry is reached, the plan changed, how it ended. */ plans: boolean; /** Only these markets. Empty: all of them. */ markets: SymbolId[] }
interface Person extends MailPrefs { email: string }
interface Saved { secret: string; people: Record<string, Person>; /** Signals already dealt with. */ seen: string[] | null; sent: { day: string; n: Record<string, number> } }
export type Note = { kind: 'signal'; row: BoardRow; /** They may see its side and prices. */ open: boolean; news: string | null } | { kind: 'move'; move: BigMove } | { kind: 'plan'; /** The finished email. */ card: unknown };
export interface MailAlertsOptions {
  file: string; rows: () => BoardRow[]; sees: (user: string, signalId: string) => boolean; closed?: (user: string) => boolean; /** Someone else already sends this one. */ skip?: (email: string, symbol: SymbolId) => boolean;
  /** The last big news on a market. */ news?: (symbol: SymbolId) => string | null; send: (email: string, note: Note, stop: string) => Promise<boolean>; baseUrl: string; perDay?: number; now?: () => number; log?: (m: string) => void;
}
const MIN = 60_000;
/** Emails people switched on for themselves: a new signal, or why a market moved far. A few a day, each with a link that ends them. */
export function createMailAlerts(o: MailAlertsOptions) {
  const now = o.now ?? Date.now, log = o.log ?? (() => {}), had = readWhole<Saved>(o.file, log), s: Saved = { secret: had?.secret ?? randomBytes(24).toString('hex'), people: had?.people ?? {}, seen: had?.seen ?? null, sent: had?.sent ?? { day: '', n: {} } }, told = new Set<string>(), perDay = o.perDay ?? 10; let busy = false;
  const save = () => { try { writeWhole(o.file, JSON.stringify(s)); } catch (e) { log(`mail alerts: could not save, ${(e as Error).message}`); } }; if (!had) save();
  const seal = (user: string) => createHmac('sha256', s.secret).update(`stop|${user}`).digest('base64url').slice(0, 32), stopUrl = (user: string) => `${o.baseUrl}/stop-emails?u=${Buffer.from(user).toString('base64url')}&k=${seal(user)}`;
  const send = async (user: string, p: Person, note: Note, symbol: SymbolId) => {
    const day = new Date(now()).toISOString().slice(0, 10); if (s.sent.day !== day) s.sent = { day, n: {} }; if ((s.sent.n[user] ?? 0) >= perDay || o.closed?.(user) || o.skip?.(p.email, symbol)) return; s.sent.n[user] = (s.sent.n[user] ?? 0) + 1; if (!await o.send(p.email, note, stopUrl(user))) log('mail alerts: one email was not sent');
  };
  const wants = (k: 'signals' | 'moves', symbol: SymbolId) => Object.entries(s.people).filter(([, p]) => p[k] && (!p.markets.length || p.markets.includes(symbol)));
  return {
    get: (user: string): MailPrefs => { const p = s.people[user]; return { signals: !!p?.signals, moves: !!p?.moves, plans: !!p?.plans, markets: p?.markets ?? [] }; },
    set(user: string, email: string, x: unknown): MailPrefs | null {
      const j = x as Partial<Record<keyof MailPrefs, unknown>> | null; if (!j || typeof j.signals !== 'boolean' || typeof j.moves !== 'boolean' || !Array.isArray(j.markets) || j.markets.length > 60 || !j.markets.every((m) => isSymbolId(m as string)) || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) return null;
      const plans = typeof j.plans === 'boolean' ? j.plans : !!s.people[user]?.plans; if (j.signals || j.moves || plans) s.people[user] = { email: email.toLowerCase(), signals: j.signals, moves: j.moves, plans, markets: [...new Set(j.markets as SymbolId[])] }; else delete s.people[user]; save(); return this.get(user);
    },
    /** Whose link is this? Null when it was changed. */
    who(u: string, k: string): string | null { let user = ''; try { user = Buffer.from(u, 'base64url').toString('utf8'); } catch { return null; } const want = Buffer.from(seal(user)), got = Buffer.from(k); return user && want.length === got.length && timingSafeEqual(want, got) ? user : null; },
    /** Sent at once about their own plan or trade. It has its own count, so signals never take its place. */
    async plan(user: string, symbol: SymbolId, card: () => unknown): Promise<boolean> {
      const p = s.people[user]; if (!p?.plans || o.closed?.(user) || (p.markets.length && !p.markets.includes(symbol))) return false; const day = new Date(now()).toISOString().slice(0, 10), key = `plan|${user}`; if (s.sent.day !== day) s.sent = { day, n: {} }; if ((s.sent.n[key] ?? 0) >= 20) return false; s.sent.n[key] = (s.sent.n[key] ?? 0) + 1; save();
      const ok = await o.send(p.email, { kind: 'plan', card: card() }, stopUrl(user)).catch(() => false); if (!ok) log('mail alerts: one email was not sent'); return ok;
    },
    stop(user: string) { delete s.people[user]; save(); },
    count: () => Object.keys(s.people).length,
    /** New signals since the last look. The very first look only learns what is there. */
    async tick() {
      if (busy) return; busy = true;
      try {
        const live = o.rows().filter((r) => r.signal && (r.signal.status === 'pending' || r.signal.status === 'triggered')), first = s.seen === null, seen = new Set(s.seen ?? []), fresh = live.filter((r) => !seen.has(r.signal!.id)); if (!fresh.length && !first) return;
        s.seen = [...(s.seen ?? []), ...fresh.map((r) => r.signal!.id)].slice(-500); if (!first) for (const r of fresh) if (now() - r.signal!.time < 60 * MIN) for (const [user, p] of wants('signals', r.id)) await send(user, p, { kind: 'signal', row: r, open: o.sees(user, r.signal!.id), news: o.news?.(r.id) ?? null }, r.id); save();
      } catch (e) { log(`mail alerts: ${(e as Error).message}`); } finally { busy = false; }
    },
    /** A market moved far. Sent once, as soon as there is a reason, or after a second look without one. */
    async moved(m: BigMove) { if (m.with || told.has(m.id) || (!m.cause && m.tries < 2) || now() - m.at > 90 * MIN) return; told.add(m.id); for (const [user, p] of wants('moves', m.symbol as SymbolId)) await send(user, p, { kind: 'move', move: m }, m.symbol as SymbolId); save(); },
  };
}
export type MailAlerts = ReturnType<typeof createMailAlerts>;
/** One move in a line. */
export const moveTitle = (m: Pick<BigMove, 'symbol' | 'pct'>) => `${specOf(m.symbol).name} ${m.pct > 0 ? 'rose' : 'fell'} ${Math.abs(m.pct).toFixed(1)}%`;
export const causeRows = (m: BigMove) => (m.cause ? [...(m.cause.topic ? [{ label: 'About', value: topicName(m.cause.topic) }] : []), { label: 'Source', value: m.cause.source || 'News' }, { label: 'How sure', value: m.cause.sure === 'likely' ? 'Likely' : 'Possible' }] : []);
