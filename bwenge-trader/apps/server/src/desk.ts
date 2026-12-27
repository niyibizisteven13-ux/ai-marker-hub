import type { Access } from './access.js';
import type { Accounts } from './accounts.js';
import type { Ads } from './ads.js';
import type { Order, Pay } from './pay.js';

export interface DeskOptions { accounts?: Accounts; access?: Access; pay?: Pay; ads?: Ads; /** What is switched on, and what still needs a setting. */ health: () => Array<{ name: string; state: 'on' | 'off' | 'warn'; note: string }>; /** Plan changes and closings are told to the person. */ }
export type Desk = ReturnType<typeof createDesk>;
/** The owner's desk: people, money, ads and what is switched on. Only the owner's requests ever reach it. */
export function createDesk(o: DeskOptions, now: () => number = Date.now) {
  const order = (x: Order) => ({ id: x.id, ref: x.ref, email: x.email, name: x.name, usd: x.usd, by: x.by, at: x.paidAt ?? x.at, state: x.state, note: x.note ?? null });
  const view = () => {
    const pay = o.pay?.desk(), ads = o.ads?.desk(), people = (o.accounts?.list() ?? []).map((a) => { const f = o.access?.facts(a.id), m = pay?.members[a.id]; return { id: a.id, email: a.email, name: a.name ?? null, via: a.via, at: a.at, seen: a.seen, off: !!a.off, plan: m ? m.name : f?.bwenge ?? null, until: m?.until ?? null, gift: !!m?.gift, bought: !!m && !m.gift, keys: f?.keys ?? [], asked: f?.asked ?? 0 }; }), t = now(), since = (ms: number, k: 'at' | 'seen') => people.filter((p) => t - p[k] < ms).length;
    const months = (pay?.months ?? []).map((m) => ({ ...m, ads: ads?.months[m.month] ?? 0 }));
    return { at: t, count: { people: people.length, today: since(86_400_000, 'seen'), week: since(7 * 86_400_000, 'seen'), fresh: since(7 * 86_400_000, 'at'), paying: people.filter((p) => p.bought).length }, people: people.slice(0, 500), months, all: (pay?.all ?? 0) + (ads?.earned.all ?? 0), waiting: (pay?.waiting ?? []).map(order), paid: (pay?.paid ?? []).map(order), plans: pay?.plans ?? [], rwf: pay?.rwf ?? null, hand: pay?.hand ?? '', ads: ads ?? null, health: o.health() };
  };
  return {
    view,
    /** Does one thing the owner asked. Returns what is wrong, or null. */
    act(what: string, b: any): string | null {
      const id = String(b?.id ?? '').slice(0, 80);
      if (what === 'setup') return o.pay ? o.pay.setup(b) : 'Payments are not set up.';
      if (what === 'confirm') return o.pay?.confirm(id) ? null : 'That payment is gone.';
      if (what === 'void') return o.pay?.void(id) ? null : 'That payment is gone.';
      if (what === 'give') return !o.accounts?.get(id) ? 'That person is gone.' : o.pay?.give(id, b?.plan, Number(b?.months)) ? null : 'Pick a plan and from 1 to 24 months.';
      if (what === 'end') { o.pay?.end(id); return null; }
      if (what === 'close' || what === 'reopen') return o.accounts?.close(id, what === 'close') ? null : 'That person is gone.';
      return 'Not found.';
    },
  };
}
