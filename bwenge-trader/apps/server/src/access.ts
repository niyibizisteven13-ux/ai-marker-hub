import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Billing } from './app.js';
import type { Claude } from './claude.js';
import { createOwnAi, modelsFor, PROVIDERS, providerOf, type ProviderId } from './providers.js';

/** What a person without a plan gets, once, to see what the app does. */
export const FREE = { ai: 1, signals: 1 } as const;
interface OwnKey { provider: ProviderId; model: string; models: string[]; last4: string; /** The key itself, sealed. */ box: string; /** The company stopped accepting it. */ bad?: boolean }
interface Person { /** Has had the first letter. */ met?: boolean; /** One of the owner's own addresses. */ owner?: boolean; ai: number; opened: string[]; paid?: boolean; plan?: string; planAt?: number; /** One key for each company, each on its own. */ keys?: Partial<Record<ProviderId, OwnKey>>; /** The key in use. None means our own AI. */ use?: ProviderId; /** Chose Lite, whatever else they have. */ lite?: boolean; /** Answers of our own AI this month, on a plan. */ month?: { of: string; n: number } }
export interface KeyView { provider: ProviderId; name: string; model: string; models: string[]; last4: string; bad: boolean; on: boolean }
/** Who pays for an answer: their own key, their Fidxtrade plan, their Bwenge plan, the free try, or nobody (the owner). */
export type Source = 'open' | 'key' | 'plan' | 'bwenge' | 'free';
export interface AccessView {
  /** True when free uses are counted for this person. */ limited: boolean; plan: string | null; ads: boolean;
  aiLeft: number | null; /** Of how many a month, on a plan. */ aiOf: number | null; /** When a plan bought here ends. */ until: number | null; signalsLeft: number | null; opened: string[]; /** Set for someone whose plan is a Bwenge one. */ upgradeUrl: string | null;
  /** The key in use. */ key: KeyView | null; keys: KeyView[]; /** Chose Lite. */ lite: boolean;
  providers: Array<{ id: ProviderId; name: string; keys: string }>;
}
export type Access = ReturnType<typeof createAccess>;

/** Who may see what. Kept on the server: the page is only told, so changing the page unlocks nothing. */
export function createAccess(o: { file: string; billing?: Pick<Billing, 'me'>; /** A plan bought here, while it runs. */ member?: (u: string) => { name: string; ai: number; until: number } | null; /** This person has a Bwenge account behind them. */ linked?: (u: string) => boolean; upgradeUrl: string; /** How many free uses there are now. */ free?: () => { ai: number; signals: number }; fetcher?: typeof fetch; now?: () => number; log?: (m: string) => void }) {
  const now = o.now ?? Date.now, log = o.log ?? (() => {}), free = () => o.free?.() ?? FREE, people = new Map<string, Person>(), busy = new Set<string>(), asking = new Map<string, Promise<void>>(), held = new Map<string, number>(), linked = (u: string) => !!o.billing && (o.linked ? o.linked(u) : true);
  const write = (file: string, s: string) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(`${file}.tmp`, s, { mode: 0o600 }); renameSync(`${file}.tmp`, file); };
  try { const j = JSON.parse(readFileSync(o.file, 'utf8')) as { people?: Record<string, Person & { key?: OwnKey }> }; for (const [u, { key, ...p }] of Object.entries(j.people ?? {})) people.set(u, { ...p, ai: Number(p.ai) || 0, opened: Array.isArray(p.opened) ? p.opened : [], ...(key && !p.keys ? { keys: { [key.provider]: key }, use: key.provider } : {}) }); } catch { if (existsSync(o.file)) { log('access: the saved file could not be read; it was kept as .broken'); try { renameSync(o.file, `${o.file}.broken`); } catch { /* read only */ } } }
  /** True the first time only. */
  const greet = (u: string) => { const p = of(u); if (p.met) return false; p.met = true; save(); return true; };
  const save = () => { try { write(o.file, JSON.stringify({ people: Object.fromEntries(people) })); } catch (e) { log(`access not saved: ${(e as Error).message}`); } };
  // The seal for people's keys lives in its own file, so a copy of the data file alone opens nothing.
  const sealFile = o.file.replace(/\.json$/, '') + '.seal'; let seal: Buffer | null = null;
  const sealKey = (): Buffer => { if (seal) return seal; try { const b = Buffer.from(readFileSync(sealFile, 'utf8').trim(), 'hex'); if (b.length === 32) return (seal = b); } catch { /* first use */ } seal = randomBytes(32); write(sealFile, seal.toString('hex')); return seal; };
  const lock = (text: string, u: string) => { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', sealKey(), iv).setAAD(Buffer.from(u)), body = Buffer.concat([c.update(text, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64'); };
  const open = (box: string, u: string): string | null => { try { const b = Buffer.from(box, 'base64'), d = createDecipheriv('aes-256-gcm', sealKey(), b.subarray(0, 12)).setAAD(Buffer.from(u)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); } catch { return null; } };
  const of = (u: string): Person => { let p = people.get(u); if (!p) people.set(u, (p = { ai: 0, opened: [] })); return p; };
  /** The owner and people on a server without billing are never counted. */
  const counted = (u: string) => !!(o.billing || o.member) && u !== 'owner' && u !== 'local' && u !== 'bot' && u !== 'system' && !people.get(u)?.owner;
  const inUse = (u: string): OwnKey | undefined => { const p = people.get(u); return p?.use ? p.keys?.[p.use] : undefined; }, hasKey = (u: string) => Object.values(people.get(u)?.keys ?? {}).some((k) => k && !k.bad);
  const plan = (u: string) => (counted(u) ? o.member?.(u) ?? null : null), limited = (u: string) => counted(u) && !plan(u) && !people.get(u)?.paid && !hasKey(u);
  const month = () => new Date(now()).toISOString().slice(0, 7), spent = (u: string) => { const m = people.get(u)?.month; return m?.of === month() ? m.n : 0; }, left = (u: string) => { const m = plan(u); return m ? Math.max(0, m.ai - spent(u) - (held.get(u) ?? 0)) : 0; };
  const sourceOf = (u: string): Source => { const k = inUse(u); if (k && !k.bad) return 'key'; if (!counted(u)) return u !== 'owner' && u !== 'local' && linked(u) ? 'bwenge' : 'open'; if (plan(u) && (left(u) > 0 || !people.get(u)?.paid)) return 'plan'; return people.get(u)?.paid ? 'bwenge' : 'free'; };

  /** Learns the person's plan from the main site. A known answer is used at once and renewed behind it; if the site is down, the last answer stands. */
  const learn = async (u: string, maxAge = 60_000): Promise<void> => {
    if (!counted(u) || !linked(u)) return; const p = of(u), age = now() - (p.planAt ?? 0); if (p.planAt !== undefined && age >= 0 && age < maxAge) return;
    let job = asking.get(u); if (!job) { job = o.billing!.me(u).then((m) => { if (!m) return; const was = `${p.paid}|${p.plan}`; p.plan = m.plan; p.paid = m.wallet > 0 || !/^(free|top-up)$/i.test(m.plan); p.planAt = now(); if (was !== `${p.paid}|${p.plan}`) save(); }).catch(() => {}).finally(() => { asking.delete(u); }); asking.set(u, job); }
    if (p.planAt === undefined || maxAge < 60_000) await job;
  };

  return {
    learn, limited, source: sourceOf, greet,
    /** The owner's own accounts (BOT_ADMINS) are never counted. */
    trust(u: string) { const p = of(u); if (!p.owner) { p.owner = true; save(); } },
    view(u: string): AccessView {
      const p = people.get(u), lim = limited(u), m = plan(u), keys = PROVIDERS.flatMap(({ id, name }) => { const k = p?.keys?.[id]; return k ? [{ provider: id, name, model: k.model, models: k.models, last4: k.last4, bad: !!k.bad, on: p!.use === id && !p!.lite }] : []; });
      return { limited: lim, plan: counted(u) ? m?.name ?? (p?.paid ? p.plan ?? 'Bwenge' : 'Free') : null, ads: counted(u) && !m && !p?.paid, aiLeft: m ? left(u) : lim ? Math.max(0, free().ai - (p?.ai ?? 0)) : null, aiOf: m?.ai ?? null, until: m?.until ?? null, signalsLeft: lim ? Math.max(0, free().signals - (p?.opened.length ?? 0)) : null, opened: p?.opened ?? [], upgradeUrl: counted(u) && !m && p?.paid ? o.upgradeUrl : null, key: keys.find((k) => k.on) ?? null, keys, lite: !!p?.lite, providers: PROVIDERS.map(({ id, name, keys }) => ({ id, name, keys })) };
    },
    /** May this person see this live signal? */
    sees: (u: string, signalId: string) => !limited(u) || !!people.get(u)?.opened.includes(signalId),
    /** Opens one signal for good. False when the free one is used. */
    openSignal(u: string, signalId: string): boolean {
      if (!limited(u)) return true; const p = of(u); if (p.opened.includes(signalId)) return true; if (p.opened.length >= free().signals) return false;
      p.opened.push(signalId); save(); return true;
    },
    /** Holds one answer while it is being written, so two requests at once cannot both have the last one. It counts only when `done(true)`. */
    holdAi(u: string): ((used: boolean) => void) | null {
      const p = of(u); let over = false;
      if (plan(u)) { if (left(u) < 1) return null; held.set(u, (held.get(u) ?? 0) + 1); return (used) => { if (over) return; over = true; held.set(u, held.get(u)! - 1); if (used) { p.month = { of: month(), n: spent(u) + 1 }; save(); } }; }
      if (busy.has(u) || p.ai >= free().ai) return null; busy.add(u); return (used) => { if (over) return; over = true; busy.delete(u); if (used) { p.ai++; save(); } };
    },
    /** The person's own AI, from the key they chose, or null. */
    ownAi(u: string): Claude | null { const k = inUse(u); if (!k || k.bad) return null; const key = open(k.box, u); if (!key) { k.bad = true; save(); return null; } return createOwnAi(k.provider, key, k.model, { ...(o.fetcher ? { fetcher: o.fetcher } : {}), log }); },
    /** Saves a key that works and starts using it. The keys of other companies stay as they are. */
    async setKey(u: string, provider: ProviderId, key: string): Promise<void> { const m = await modelsFor(provider, key, o.fetcher), p = of(u); p.keys = { ...p.keys, [provider]: { provider, model: m.model, models: m.models, last4: key.slice(-4), box: lock(key, u) } }; p.use = provider; delete p.lite; save(); },
    /** Chooses which key answers, or our own AI with null. */
    useKey(u: string, provider: ProviderId | null): boolean { const p = of(u); if (provider && !p.keys?.[provider]) return false; if (provider) p.use = provider; else delete p.use; delete p.lite; save(); return true; },
    /** From now on Lite answers. The keys stay as they are. */
    useLite(u: string) { of(u).lite = true; save(); },
    /** Is there an answer of the main AI left for them? */
    hasAi: (u: string): boolean => (plan(u) ? left(u) > 0 : !limited(u) || (people.get(u)?.ai ?? 0) < free().ai),
    setModel(u: string, provider: ProviderId, model: string): boolean { const k = people.get(u)?.keys?.[provider]; if (!k || !k.models.includes(model)) return false; k.model = model; save(); return true; },
    dropKey(u: string, provider: ProviderId) { const p = people.get(u); if (!p?.keys?.[provider]) return; delete p.keys[provider]; if (p.use === provider) delete p.use; save(); },
    /** The company said no to the key in use. Only that key stops. */
    keyRefused(u: string) { const k = inUse(u); if (k && !k.bad) { k.bad = true; save(); } },
    /** For the owner's desk. */
    facts(u: string): { bwenge: string | null; keys: string[]; asked: number } { const p = people.get(u); return { bwenge: p?.paid ? p.plan ?? 'Bwenge' : null, keys: Object.keys(p?.keys ?? {}), asked: plan(u) ? spent(u) : p?.ai ?? 0 }; },
  };
}
