import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Billing } from './app.js';
import type { Claude } from './claude.js';
import { createOwnAi, modelsFor, PROVIDERS, providerOf, type ProviderId } from './providers.js';

/** What a person without a plan gets, once, to see what the app does. */
export const FREE = { ai: 1, signals: 1 } as const;
export interface PlanPrice { name: string; rwf: number }
interface OwnKey { provider: ProviderId; model: string; models: string[]; last4: string; /** The key itself, sealed. */ box: string; /** The company stopped accepting it. */ bad?: boolean }
interface Person { /** Has had the first letter. */ met?: boolean; /** One of the owner's own addresses. */ owner?: boolean; ai: number; opened: string[]; paid?: boolean; plan?: string; planAt?: number; key?: OwnKey }
export interface AccessView {
  /** True when free uses are counted for this person. */ limited: boolean; plan: string | null; ads: boolean;
  aiLeft: number | null; signalsLeft: number | null; opened: string[]; upgradeUrl: string; plans: PlanPrice[];
  key: { provider: ProviderId; name: string; model: string; models: string[]; last4: string; bad: boolean } | null;
  providers: Array<{ id: ProviderId; name: string; keys: string }>;
}
export type Access = ReturnType<typeof createAccess>;

/** Who may see what. Kept on the server: the page is only told, so changing the page unlocks nothing. */
export function createAccess(o: { file: string; billing?: Pick<Billing, 'me'>; upgradeUrl: string; fetcher?: typeof fetch; now?: () => number; log?: (m: string) => void }) {
  const now = o.now ?? Date.now, log = o.log ?? (() => {}), people = new Map<string, Person>(), busy = new Set<string>(), asking = new Map<string, Promise<void>>(); let plans: PlanPrice[] = [];
  const write = (file: string, s: string) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(`${file}.tmp`, s, { mode: 0o600 }); renameSync(`${file}.tmp`, file); };
  try { const j = JSON.parse(readFileSync(o.file, 'utf8')) as { people?: Record<string, Person>; plans?: PlanPrice[] }; for (const [u, p] of Object.entries(j.people ?? {})) people.set(u, { ...p, ai: Number(p.ai) || 0, opened: Array.isArray(p.opened) ? p.opened : [] }); plans = Array.isArray(j.plans) ? j.plans : []; } catch { if (existsSync(o.file)) { log('access: the saved file could not be read; it was kept as .broken'); try { renameSync(o.file, `${o.file}.broken`); } catch { /* read only */ } } }
  /** True the first time only. */
  const greet = (u: string) => { const p = of(u); if (p.met) return false; p.met = true; save(); return true; };
  const save = () => { try { write(o.file, JSON.stringify({ people: Object.fromEntries(people), plans })); } catch (e) { log(`access not saved: ${(e as Error).message}`); } };
  // The seal for people's keys lives in its own file, so a copy of the data file alone opens nothing.
  const sealFile = o.file.replace(/\.json$/, '') + '.seal'; let seal: Buffer | null = null;
  const sealKey = (): Buffer => { if (seal) return seal; try { const b = Buffer.from(readFileSync(sealFile, 'utf8').trim(), 'hex'); if (b.length === 32) return (seal = b); } catch { /* first use */ } seal = randomBytes(32); write(sealFile, seal.toString('hex')); return seal; };
  const lock = (text: string, u: string) => { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', sealKey(), iv).setAAD(Buffer.from(u)), body = Buffer.concat([c.update(text, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64'); };
  const open = (box: string, u: string): string | null => { try { const b = Buffer.from(box, 'base64'), d = createDecipheriv('aes-256-gcm', sealKey(), b.subarray(0, 12)).setAAD(Buffer.from(u)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); } catch { return null; } };
  const of = (u: string): Person => { let p = people.get(u); if (!p) people.set(u, (p = { ai: 0, opened: [] })); return p; };
  /** The owner and people on a server without billing are never counted. */
  const counted = (u: string) => !!o.billing && u !== 'owner' && u !== 'local' && u !== 'bot' && u !== 'system' && !people.get(u)?.owner;
  const hasKey = (u: string) => { const k = people.get(u)?.key; return !!k && !k.bad; };
  const limited = (u: string) => counted(u) && !people.get(u)?.paid && !hasKey(u);

  /** Learns the person's plan from the main site. A known answer is used at once and renewed behind it; if the site is down, the last answer stands. */
  const learn = async (u: string, maxAge = 60_000): Promise<void> => {
    if (!counted(u)) return; const p = of(u), age = now() - (p.planAt ?? 0); if (p.planAt !== undefined && age >= 0 && age < maxAge) return;
    let job = asking.get(u); if (!job) { job = o.billing!.me(u).then((m) => { if (!m) return; const was = `${p.paid}|${p.plan}|${plans.length}`; p.plan = m.plan; p.paid = m.wallet > 0 || !/^(free|top-up)$/i.test(m.plan); p.planAt = now(); if (m.plans?.length) plans = m.plans; if (was !== `${p.paid}|${p.plan}|${plans.length}`) save(); }).catch(() => {}).finally(() => { asking.delete(u); }); asking.set(u, job); }
    if (p.planAt === undefined || maxAge < 60_000) await job;
  };

  return {
    learn, limited,
    /** The owner's own accounts (BOT_ADMINS) are never counted. */
    trust(u: string) { const p = of(u); if (!p.owner) { p.owner = true; save(); } },
    view(u: string): AccessView {
      const p = people.get(u), k = p?.key, lim = limited(u);
      return { limited: lim, plan: counted(u) ? p?.plan ?? 'Free' : null, ads: counted(u) && !p?.paid, aiLeft: lim ? Math.max(0, FREE.ai - (p?.ai ?? 0)) : null, signalsLeft: lim ? Math.max(0, FREE.signals - (p?.opened.length ?? 0)) : null, opened: p?.opened ?? [], upgradeUrl: o.upgradeUrl, plans, key: k ? { provider: k.provider, name: providerOf(k.provider)?.name ?? k.provider, model: k.model, models: k.models, last4: k.last4, bad: !!k.bad } : null, providers: PROVIDERS.map(({ id, name, keys }) => ({ id, name, keys })) };
    },
    /** May this person see this live signal? */
    sees: (u: string, signalId: string) => !limited(u) || !!people.get(u)?.opened.includes(signalId),
    /** Opens one signal for good. False when the free one is used. */
    greet,
    openSignal(u: string, signalId: string): boolean {
      if (!limited(u)) return true; const p = of(u); if (p.opened.includes(signalId)) return true; if (p.opened.length >= FREE.signals) return false;
      p.opened.push(signalId); save(); return true;
    },
    /** Holds the free answer while it is being written, so two requests at once cannot both have it. It counts only when `done(true)`. */
    holdAi(u: string): ((used: boolean) => void) | null {
      const p = of(u); if (busy.has(u) || p.ai >= FREE.ai) return null; busy.add(u); let over = false;
      return (used) => { if (over) return; over = true; busy.delete(u); if (used) { p.ai++; save(); } };
    },
    /** The person's own AI, or null. */
    ownAi(u: string): Claude | null { const k = people.get(u)?.key; if (!k || k.bad) return null; const key = open(k.box, u); if (!key) { k.bad = true; save(); return null; } return createOwnAi(k.provider, key, k.model, { ...(o.fetcher ? { fetcher: o.fetcher } : {}), log }); },
    async setKey(u: string, provider: ProviderId, key: string): Promise<void> { const m = await modelsFor(provider, key, o.fetcher); of(u).key = { provider, model: m.model, models: m.models, last4: key.slice(-4), box: lock(key, u) }; save(); },
    setModel(u: string, model: string): boolean { const k = people.get(u)?.key; if (!k || !k.models.includes(model)) return false; k.model = model; save(); return true; },
    dropKey(u: string) { const p = people.get(u); if (p?.key) { delete p.key; save(); } },
    keyRefused(u: string) { const k = people.get(u)?.key; if (k && !k.bad) { k.bad = true; save(); } },
  };
}
