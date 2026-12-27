import type { Access } from './access.js';
import type { Accounts } from './accounts.js';
import type { Ads } from './ads.js';
import type { Control } from './control.js';
import type { Order, Pay } from './pay.js';
import type { RunRecord } from './runlog.js';

export interface DeskOptions { accounts?: Accounts; access?: Access; pay?: Pay; ads?: Ads; control?: Control; /** What is switched on, and what still needs a setting. */ health: () => Array<{ name: string; state: 'on' | 'off' | 'warn'; note: string }>; /** People with live prices open now. */ watching?: () => number; /** The latest AI answers. */ runs?: () => RunRecord[] }
export type Desk = ReturnType<typeof createDesk>;
type Done = { error: string } | { done: string };
const DAY = 86_400_000, WAYS = { card: 'Card', momo: 'Mobile money', binance: 'Binance Pay', hand: 'Transfer' };
/** One cell of a spreadsheet file. A cell that a spreadsheet would run as a formula is made plain text. */
const cell = (v: string | number) => { const s = typeof v === 'number' ? String(v) : /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/** The admin's desk: people, money, ads, the switches and what is set up. Only an admin's requests ever reach it. */
export function createDesk(o: DeskOptions, now: () => number = Date.now) {
  const order = (x: Order) => ({ id: x.id, ref: x.ref, email: x.email, name: x.name, usd: x.usd, by: x.by, at: x.paidAt ?? x.at, state: x.state, note: x.note ?? null });
  /** `find` narrows the people, on a site with more of them than one answer carries. */
  const view = (find = '') => {
    const pay = o.pay?.desk(), ads = o.ads?.desk(), t = now(), word = find.trim().toLowerCase().slice(0, 80);
    const people = (o.accounts?.list() ?? []).map((a) => { const f = o.access?.facts(a.id), m = pay?.members[a.id]; return { id: a.id, email: a.email, name: a.name ?? null, via: a.via, at: a.at, seen: a.seen, off: !!a.off, plan: m ? m.name : f?.bwenge ?? null, until: m?.until ?? null, gift: !!m?.gift, bought: !!m && !m.gift, keys: f?.keys ?? [], asked: f?.asked ?? 0, spent: pay?.from[a.id] ?? 0 }; }), since = (ms: number, k: 'at' | 'seen') => people.filter((p) => t - p[k] < ms).length;
    const months = (pay?.months ?? []).map((m) => ({ ...m, ads: ads?.months[m.month] ?? 0, out: o.control?.spent(m.month) ?? 0 })), runs = (o.runs?.() ?? []).filter((r) => t - r.at < DAY);
    return {
      at: t, watching: o.watching?.() ?? 0, count: { people: people.length, today: since(DAY, 'seen'), week: since(7 * DAY, 'seen'), fresh: since(7 * DAY, 'at'), paying: people.filter((p) => p.bought).length }, people: people.filter((p) => !word || `${p.email} ${p.name ?? ''}`.toLowerCase().includes(word)).slice(0, 500),
      months, by: pay?.by ?? {}, ways: pay?.ways ?? [], all: (pay?.all ?? 0) + (ads?.earned.all ?? 0), waiting: (pay?.waiting ?? []).map(order), paid: (pay?.paid ?? []).map(order), plans: pay?.plans ?? [], rwf: pay?.rwf ?? null, hand: pay?.hand ?? '', ads: ads ?? null, health: o.health(),
      ai: { answers: runs.filter((r) => !r.error).length, failed: runs.filter((r) => r.error).length, last: runs.filter((r) => r.error).at(-1)?.error ?? null }, control: o.control?.view() ?? null,
    };
  };
  /** Does one thing the admin asked. Says what is wrong, or what was done, for the log. */
  const act = (what: string, b: any): Done => {
    const id = String(b?.id ?? '').slice(0, 80), who = o.accounts?.get(id)?.email || 'someone', ok = (good: unknown, done: string, error: string): Done => (good ? { done } : { error });
    if (what === 'setup') { const e = o.pay ? o.pay.setup(b) : 'Payments are not set up.'; return e ? { error: e } : { done: 'Changed the prices' }; }
    if (what === 'confirm') { const x = o.pay?.confirm(id); return x ? { done: `Confirmed $${x.usd} from ${x.email}` } : { error: 'That payment is gone.' }; }
    if (what === 'void') return ok(o.pay?.void(id), 'Turned down a payment', 'That payment is gone.');
    if (what === 'refund') { const x = o.pay?.refund(id); if (!x) return { error: 'That payment is gone, or was already given back.' }; if (x.ad) o.ads?.refund(x.ad, x.usd, x.email); return { done: `Gave back $${x.usd} to ${x.email}` }; }
    if (what === 'way') { const e = o.pay ? o.pay.way(b?.way, b?.on === true) : 'Payments are not set up.'; return e ? { error: e } : { done: `${b.on === true ? 'Opened' : 'Shut'} ${WAYS[b.way as keyof typeof WAYS]}` }; }
    if (what === 'give') return !o.accounts?.get(id) ? { error: 'That person is gone.' } : ok(o.pay?.give(id, b?.plan, Number(b?.months)), `Gave ${who} a plan for ${Number(b?.months)} months`, 'Pick a plan and from 1 to 24 months.');
    if (what === 'end') { o.pay?.end(id); return { done: `Ended the plan of ${who}` }; }
    if (what === 'close' || what === 'reopen') return ok(o.accounts?.close(id, what === 'close'), `${what === 'close' ? 'Closed' : 'Opened'} the account of ${who}`, 'That person is gone.');
    return o.control?.act(what, b) ?? { error: 'Not found.' };
  };
  /** All money in and out, one line each, for a spreadsheet. The totals match the desk: plans, ads, money given back, costs. */
  const csv = (): string => {
    const day = (t: number) => new Date(t).toISOString().slice(0, 10), rows: Array<[string, string, string, string, string, number]> = [];
    for (const x of o.pay?.all() ?? []) if (x.plan) { rows.push([day(x.paidAt ?? x.at), 'Plan', x.name, x.email, `${WAYS[x.by]} ${x.ref}`, x.usd]); if (x.state === 'back') rows.push([day(x.backAt ?? x.at), 'Given back', x.name, x.email, x.ref, -x.usd]); }
    for (const i of o.ads?.income() ?? []) rows.push([day(i.at), i.usd < 0 ? 'Given back' : 'Ad', 'Ad', i.by, '', i.usd]); for (const c of o.control?.paidOut() ?? []) rows.push([`${c.month}-01`, 'Cost', c.name, '', '', -c.usd]);
    return [['Date', 'Kind', 'What', 'Who', 'Reference', 'US dollars'], ...rows.sort((a, b) => b[0].localeCompare(a[0]))].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
  };
  return { view, act, csv };
}
