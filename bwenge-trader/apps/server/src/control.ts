import { randomBytes } from 'node:crypto';
import { readWhole, writeWhole } from './file.js';

/** What the admin can switch off while the site runs. site: people get in. join: new accounts. ai: answers paid with the server's own key. ads: sponsors are shown. orders: people open trades at their broker. tests: backtests. */
export const SWITCHES = ['site', 'join', 'ai', 'ads', 'orders', 'tests'] as const;
export type Switch = (typeof SWITCHES)[number];
const NAME: Record<Switch, string> = { site: 'the site', join: 'new accounts', ai: 'AI answers', ads: 'ads', orders: 'broker orders', tests: 'backtests' };
/** Money going out. A monthly one counts in every month from its start until it is ended. */
export interface Cost { id: string; name: string; usd: number; at: number; monthly?: boolean; ended?: number }
export interface Entry { at: number; who: string; what: string }
interface Kept { off: Switch[]; notice: { text: string; until: number | null } | null; free: { ai: number; signals: number }; costs: Cost[]; log: Entry[] }
export type Control = ReturnType<typeof createControl>;
const clean = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max), monthOf = (t: number) => new Date(t).toISOString().slice(0, 7), list = <T>(v: T[] | undefined): T[] => (Array.isArray(v) ? v : []);
const uses = (v: unknown, or: number) => (Number.isInteger(v) && Number(v) >= 0 && Number(v) <= 100 ? Number(v) : or);

/** The admin's switches, the line everybody sees, the free uses, the costs and a log of what was done. Kept in one small file, so a restart changes nothing. */
export function createControl(o: { file: string; now?: () => number; log?: (m: string) => void }) {
  const now = o.now ?? Date.now, log = o.log ?? (() => {}), old = readWhole<Partial<Kept>>(o.file, log) ?? {};
  const k: Kept = { off: list(old.off).filter((s) => SWITCHES.includes(s)), notice: old.notice?.text ? { text: String(old.notice.text), until: old.notice.until ?? null } : null, free: { ai: uses(old.free?.ai, 1), signals: uses(old.free?.signals, 1) }, costs: list(old.costs).filter((c) => c && c.usd > 0), log: list(old.log) };
  const save = () => { try { writeWhole(o.file, JSON.stringify(k, null, 1)); } catch (e) { log(`control not saved: ${(e as Error).message}`); } };
  const counts = (c: Cost, month: string) => { const from = monthOf(c.at); return c.monthly ? from <= month && (c.ended === undefined || month < monthOf(c.ended)) : from === month; };
  const spent = (month: string) => k.costs.filter((c) => counts(c, month)).reduce((n, c) => n + c.usd, 0);
  /** Every payment out so far, a monthly one once for each month. */
  const paidOut = (): Array<{ month: string; name: string; usd: number }> => { const last = monthOf(now()), out: Array<{ month: string; name: string; usd: number }> = []; for (const c of k.costs) for (const d = new Date(`${monthOf(c.at)}-01T00:00:00Z`); monthOf(d.getTime()) <= last; d.setUTCMonth(d.getUTCMonth() + 1)) { const m = monthOf(d.getTime()); if (counts(c, m)) out.push({ month: m, name: c.name, usd: c.usd }); } return out; };
  return {
    spent, paidOut,
    on: (s: Switch) => !k.off.includes(s),
    /** What everybody sees at the top of the app, while it runs. */
    notice: (): string | null => (k.notice && (k.notice.until === null || k.notice.until > now()) ? k.notice.text : null),
    free: () => ({ ...k.free }),
    /** Writes down who did what. The last 400 are kept. */
    wrote(who: string, what: string) { k.log = [{ at: now(), who: who.slice(0, 120), what: what.slice(0, 240) }, ...k.log].slice(0, 400); save(); },
    view: () => ({ switches: Object.fromEntries(SWITCHES.map((s) => [s, !k.off.includes(s)])) as Record<Switch, boolean>, notice: k.notice && (k.notice.until === null || k.notice.until > now()) ? k.notice : null, free: { ...k.free }, costs: [...k.costs].sort((a, b) => b.at - a.at), log: k.log.slice(0, 200) }),
    /** Does one thing. Says what is wrong, or what was done, for the log. Null when it is not one of these. */
    act(what: string, b: any): { error: string } | { done: string } | null {
      if (what === 'switch') { const s = b?.name as Switch; if (!SWITCHES.includes(s) || typeof b?.on !== 'boolean') return { error: 'That switch does not exist.' }; k.off = [...k.off.filter((x) => x !== s), ...(b.on ? [] : [s])]; save(); return { done: `${b.on ? 'Switched on' : 'Switched off'} ${NAME[s]}` }; }
      if (what === 'notice') { const text = clean(b?.text, 140), hours = Number(b?.hours) || 0; if (hours < 0 || hours > 24 * 90) return { error: 'Pick how long it stays.' }; k.notice = text ? { text, until: hours ? now() + hours * 3_600_000 : null } : null; save(); return { done: text ? `Notice: ${text}` : 'Took the notice down' }; }
      if (what === 'free') { const ai = Number(b?.ai), signals = Number(b?.signals); if (uses(ai, -1) < 0 || uses(signals, -1) < 0) return { error: 'Free uses go from 0 to 100.' }; k.free = { ai, signals }; save(); return { done: `Free uses: ${ai} AI, ${signals} signals` }; }
      if (what === 'cost') { const name = clean(b?.name, 40), usd = Math.round(Number(b?.usd) * 100) / 100, monthly = b?.monthly === true; if (name.length < 2) return { error: 'Say what it was for.' }; if (!(usd > 0 && usd <= 1_000_000)) return { error: 'Give the amount in dollars.' }; if (k.costs.length >= 1000) return { error: 'Too many costs. Remove some old ones.' }; k.costs.push({ id: randomBytes(6).toString('hex'), name, usd, at: now(), ...(monthly ? { monthly } : {}) }); save(); return { done: `Cost: ${name}, $${usd}${monthly ? ' a month' : ''}` }; }
      if (what === 'uncost') {
        const c = k.costs.find((x) => x.id === b?.id); if (!c) return { error: 'That cost is gone.' };
        // A monthly cost that already counted in earlier months ends now; those months keep it.
        if (c.monthly && monthOf(c.at) !== monthOf(now())) { if (c.ended) return { error: 'That cost has already ended.' }; c.ended = now(); save(); return { done: `Ended the cost ${c.name}` }; }
        k.costs = k.costs.filter((x) => x !== c); save(); return { done: `Took out the cost ${c.name}` };
      }
      return null;
    },
  };
}
