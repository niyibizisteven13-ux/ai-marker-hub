import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { readWhole, writeWhole } from './file.js';

export type PlanId = 'plus' | 'pro';
/** A plan's price in US dollars a month, and how many answers of our own AI a month it holds. */
export interface Plan { id: PlanId; name: string; usd: number; ai: number }
/** card and momo go through Flutterwave, binance through Binance Pay, hand means the owner checks the money arrived. */
export type Way = 'card' | 'momo' | 'binance' | 'hand';
export interface Order { id: string; /** Short, for a person to write in a transfer. */ ref: string; user: string; email: string; plan?: PlanId; months?: number; /** An ad's id, when a sponsor pays. */ ad?: string; name: string; usd: number; amount: number; currency: string; by: Way; state: 'open' | 'sent' | 'paid' | 'void' | /** The owner gave the money back. */ 'back'; at: number; paidAt?: number; backAt?: number; asked?: number; /** What the payer wrote, or what is odd about it. */ note?: string }
interface Member { plan: PlanId; until: number; told?: boolean; /** Given by the owner, not bought. */ gift?: boolean }
export type Pay = ReturnType<typeof createPay>;
export const FIRST_PLANS: Plan[] = [{ id: 'plus', name: 'Plus', usd: 9, ai: 60 }, { id: 'pro', name: 'Pro', usd: 19, ai: 200 }];
export const usd = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
/** A year costs ten months. */
export const yearOf = (monthly: number) => Math.round(monthly * 1000) / 100;
const DAY = 86_400_000, cents = (n: number) => Math.round(n * 100), text = (v: unknown, max: number) => String(v ?? '').replace(/[^\S\n]+/g, ' ').trim().slice(0, max);
const later = (from: number, months: number) => { const d = new Date(from), day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + months); d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); return d.getTime(); };
const sameText = (a: string, b: string) => { const h = (s: string) => createHmac('sha256', 'same').update(s).digest(); return timingSafeEqual(h(a), h(b)); };

export interface PayOptions {
  file: string; base: string; now?: () => number; log?: (m: string) => void; fetcher?: typeof fetch;
  flutterwave?: { secret: string; /** The word Flutterwave sends with every notice, set in its dashboard. */ hash?: string }; binance?: { key: string; secret: string };
  /** The money is there. Called once for each order. */ onPaid?: (o: Order) => void;
}
/** Money in. An order counts as paid only after this server itself asked the payment company, or the owner said the money arrived. What a browser says never counts. */
export function createPay(o: PayOptions) {
  const now = o.now ?? Date.now, log = o.log ?? (() => {}), f = o.fetcher ?? fetch, flw = o.flutterwave, bin = o.binance, test = !!flw && /TEST/i.test(flw.secret);
  const old = readWhole<any>(o.file, log) ?? {}; let plans: Plan[] = FIRST_PLANS.map((p) => ({ ...p, ...(old.plans?.find?.((x: Plan) => x.id === p.id) ?? {}) })), hand: string = typeof old.hand === 'string' ? old.hand : '', rwf: number | null = old.rwf > 0 ? old.rwf : null, orders: Order[] = Array.isArray(old.orders) ? old.orders : [], shut: Way[] = Array.isArray(old.shut) ? old.shut : []; const members: Record<string, Member> = old.members && typeof old.members === 'object' ? old.members : {};
  const save = () => { try { writeWhole(o.file, JSON.stringify({ plans, hand, rwf, shut, orders, members }, null, 1)); } catch (e) { log(`payments not saved: ${(e as Error).message}`); } };
  const planOf = (id: unknown) => plans.find((p) => p.id === id), get = (id: string) => orders.find((x) => x.id === id);

  const flutter = async (path: string, body?: object) => { const r = await f(`https://api.flutterwave.com/v3${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${flw!.secret}`, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}), redirect: 'error', signal: AbortSignal.timeout(20_000) }); return { status: r.status, json: (await r.json().catch(() => null)) as any }; };
  const binance = async (path: string, body: object) => {
    const raw = JSON.stringify(body), at = String(Date.now()), nonce = randomBytes(24).toString('base64url').replace(/[^A-Za-z]/g, 'x').padEnd(32, 'x').slice(0, 32), sign = createHmac('sha512', bin!.secret).update(`${at}\n${nonce}\n${raw}\n`).digest('hex').toUpperCase();
    const r = await f(`https://bpay.binanceapi.com/binancepay/openapi${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'BinancePay-Timestamp': at, 'BinancePay-Nonce': nonce, 'BinancePay-Certificate-SN': bin!.key, 'BinancePay-Signature': sign }, body: raw, redirect: 'error', signal: AbortSignal.timeout(20_000) }); return (await r.json().catch(() => null)) as any;
  };
  /** The payment page of the company, for this order. Only an address that is theirs is ever handed on. */
  const page = async (x: Order): Promise<string | null> => {
    const back = `${o.base}/pay/back?ref=${x.id}`; let url: unknown;
    if (x.by === 'binance') { const j = await binance('/v3/order', { env: { terminalType: 'WEB' }, merchantTradeNo: x.id, orderAmount: x.amount, currency: x.currency, description: `Fidxtrade ${x.name}`, goodsDetails: [{ goodsType: '02', goodsCategory: 'Z000', referenceGoodsId: x.plan ?? 'ad', goodsName: x.name }], returnUrl: back, cancelUrl: back, webhookUrl: `${o.base}/pay/hook/binance` }); url = j?.data?.checkoutUrl; if (!url) log(`binance pay refused an order: ${String(j?.code ?? '')} ${String(j?.errorMessage ?? '').slice(0, 160)}`); }
    else { const { json, status } = await flutter('/payments', { tx_ref: x.id, amount: x.amount, currency: x.currency, redirect_url: back, customer: { email: x.email }, customizations: { title: 'Fidxtrade', description: x.name, logo: `${o.base}/icon-192.png` } }); url = json?.data?.link; if (!url) log(`flutterwave refused an order: ${status} ${String(json?.message ?? '').slice(0, 160)}`); }
    try { const u = new URL(String(url)); return u.protocol === 'https:' && /(^|\.)(flutterwave\.com|binance\.com)$/.test(u.hostname) ? u.href : null; } catch { return null; }
  };
  const give = (user: string, plan: PlanId, months: number, gift = false) => {
    const m = members[user], t = now(), p = planOf(plan)!; let from = t;
    if (m && m.until > t) { const was = planOf(m.plan); from = m.plan === plan ? m.until : t + Math.max(0, m.until - t) * (gift || m.gift || !was ? 0 : was.usd / p.usd); } // days left on another plan are carried over at their value
    members[user] = { plan, until: later(from, months), ...(gift ? { gift: true } : {}) };
  };
  const paid = (x: Order) => { if (x.state === 'paid' || x.state === 'back') return; x.state = 'paid'; x.paidAt = now(); if (x.plan) give(x.user, x.plan, x.months ?? 1); save(); log(`paid: ${x.ref} ${usd(x.usd)} by ${x.by}`); o.onPaid?.(x); };
  const busy = new Map<string, Promise<Order>>();
  /** Asks the payment company about an order. */
  const settle = (id: string): Promise<Order | null> => {
    const x = get(id); if (!x) return Promise.resolve(null); if (x.state !== 'open' || x.by === 'hand' || now() - (x.asked ?? 0) < 3000) return Promise.resolve(x);
    let p = busy.get(id); if (!p) {
      x.asked = now(); p = (async () => {
        const right = (amount: unknown, currency: unknown) => { const ok = cents(Number(amount)) >= cents(x.amount) && String(currency) === x.currency; if (!ok) { x.note = `Paid ${Number(amount) || 0} ${String(currency).slice(0, 8)}, not ${x.amount} ${x.currency}`; save(); } return ok; };
        if (x.by === 'binance') { const d = (await binance('/v2/order/query', { merchantTradeNo: x.id }))?.data; if (d?.status === 'PAID' && String(d.merchantTradeNo ?? x.id) === x.id && right(d.orderAmount, d.currency)) paid(x); else if (d?.status === 'EXPIRED' || d?.status === 'CANCELED') { x.state = 'void'; save(); } }
        else { const d = (await flutter(`/transactions/verify_by_reference?tx_ref=${x.id}`)).json?.data; if (d?.status === 'successful' && d.tx_ref === x.id && right(d.amount, d.currency)) paid(x); }
        return x;
      })().catch((e) => { log(`could not check order ${x.ref}: ${(e as Error).message}`); return x; }).finally(() => { busy.delete(id); }); busy.set(id, p);
    }
    return p;
  };
  const ready = (owner = false): Way[] => [...(flw && (!test || owner) ? (['card', ...(rwf ? ['momo'] : [])] as Way[]) : []), ...(bin ? ['binance' as const] : []), ...(hand ? ['hand' as const] : [])], ways = (owner = false): Way[] => ready(owner).filter((w) => !shut.includes(w));
  const start = async (what: { user: string; email: string; name: string; usd: number; plan?: PlanId; months?: number; ad?: string }, by: Way, owner = false): Promise<{ order: Order; url?: string; hand?: string } | string> => {
    if (!ways(owner).includes(by)) return 'That way to pay is not open.'; if (!(what.usd > 0)) return 'There is nothing to pay.';
    const t = now(); orders = orders.filter((x) => x.state !== 'void' && (x.state !== 'open' || t - x.at < 3 * DAY)); const mine = orders.filter((x) => x.user === what.user && x.state === 'open' && t - x.at < 3_600_000), again = by === 'hand' ? orders.find((x) => x.by === 'hand' && (x.state === 'open' || x.state === 'sent') && x.user === what.user && x.usd === what.usd && x.plan === what.plan && x.ad === what.ad && x.months === what.months) : undefined;
    if (again) return { order: again, hand }; if (mine.length >= 8) return 'Too many tries. Wait an hour.';
    const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', x: Order = { id: `fx${randomBytes(12).toString('hex')}`, ref: `FX-${Array.from({ length: 5 }, () => letters[randomInt(letters.length)]).join('')}`, ...what, amount: by === 'momo' ? Math.ceil(what.usd * rwf!) : what.usd, currency: by === 'momo' ? 'RWF' : by === 'binance' ? 'USDT' : 'USD', by, state: 'open', at: t };
    if (by === 'hand') { orders.push(x); save(); return { order: x, hand }; }
    orders.push(x); const url = await page(x).catch((e) => { log(`payment page: ${(e as Error).message}`); return null; }); if (!url) { orders = orders.filter((y) => y !== x); return 'The payment page did not open. Try another way to pay.'; } save(); return { order: x, url };
  };
  return {
    settle, ways, start, plans: () => plans.map((p) => ({ ...p, year: yearOf(p.usd) })), order: (id: string) => get(id) ?? null, test,
    buy(who: { user: string; email: string }, plan: unknown, months: unknown, by: Way, owner = false) { const p = planOf(plan), n = Number(months) === 12 ? 12 : 1; return p ? start({ ...who, plan: p.id, months: n, name: `${p.name}, ${n === 12 ? 'one year' : 'one month'}`, usd: n === 12 ? yearOf(p.usd) : p.usd }, by, owner) : Promise.resolve('Pick a plan.'); },
    /** The payer says a transfer by hand is on its way. */
    sent(id: string, user: string, note: unknown): Order | null { const x = get(id); if (!x || x.user !== user || x.by !== 'hand' || x.state === 'paid' || x.state === 'back') return null; x.state = 'sent'; x.note = text(note, 80).replace(/\n/g, ' '); save(); return x; },
    /** The owner saw the money. */
    confirm(id: string): Order | null { const x = get(id); if (!x || x.state === 'paid' || x.state === 'void' || x.state === 'back') return null; paid(x); return x; },
    void(id: string): boolean { const x = get(id); if (!x || x.state === 'paid' || x.state === 'back') return false; x.state = 'void'; save(); return true; },
    /** Writes down that the owner sent the money back, and takes the months it bought off the plan. The money itself is sent back at the payment company. */
    refund(id: string): Order | null {
      const x = get(id); if (!x || x.state !== 'paid') return null; x.state = 'back'; x.backAt = now(); const m = members[x.user];
      if (x.plan && m && m.plan === x.plan && !m.gift) { m.until = later(m.until, -(x.months ?? 1)); if (m.until <= now()) delete members[x.user]; } save(); return x;
    },
    /** Opens or shuts one way to pay. Payments already on their way still count. */
    way(w: unknown, open: boolean): string | null { if (!['card', 'momo', 'binance', 'hand'].includes(w as string)) return 'That way to pay does not exist.'; shut = [...shut.filter((x) => x !== w), ...(open ? [] : [w as Way])]; save(); return null; },
    /** Every payment that came, for the money file. */
    all: () => orders.filter((x) => x.state === 'paid' || x.state === 'back').map((x) => ({ ...x })),
    /** What Flutterwave or Binance posts. It only makes this server ask them; the notice itself opens nothing. */
    async notice(from: string, word: string, body: any): Promise<boolean> {
      if (from === 'flutterwave') { if (!flw?.hash || !sameText(word, flw.hash)) return false; await settle(String(body?.data?.tx_ref ?? body?.txRef ?? '')); return true; }
      if (from === 'binance' && bin) { let d = body?.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = null; } } await settle(String(d?.merchantTradeNo ?? '')); return true; }
      return false;
    },
    /** Orders whose notice never came: asked again for a day, quickly at first. */
    async sweep() { const t = now(); for (const x of orders.filter((y) => y.state === 'open' && y.by !== 'hand' && t - y.at < DAY && t - (y.asked ?? 0) > Math.min(3_600_000, Math.max(60_000, (t - y.at) / 4))).slice(0, 10)) await settle(x.id); },
    member(user: string): (Plan & { until: number }) | null { const m = members[user], p = m && planOf(m.plan); return m && p && m.until > now() ? { ...p, until: m.until } : null; },
    give(user: string, plan: unknown, months: number): boolean { const p = planOf(plan); if (!p || !(months >= 1 && months <= 24)) return false; give(user, p.id, Math.round(months), true); save(); return true; },
    end(user: string) { delete members[user]; save(); },
    /** Members whose plan ends within three days and who have not been told. */
    ending(): Array<{ user: string; plan: Plan; until: number }> { const t = now(), l = Object.entries(members).filter(([, m]) => !m.told && !m.gift && m.until > t && m.until - t < 3 * DAY).map(([user, m]) => { m.told = true; return { user, plan: planOf(m.plan)!, until: m.until }; }); if (l.length) save(); return l; },
    setup(x: any): string | null {
      const next = plans.map((p) => { const v = x?.plans?.[p.id]; return v ? { ...p, usd: Math.round(Number(v.usd) * 100) / 100, ai: Math.round(Number(v.ai)) } : p; }); if (next.some((p) => !(p.usd >= 1 && p.usd <= 1000))) return 'A plan costs from $1 to $1,000 a month.'; if (next.some((p) => !(p.ai >= 0 && p.ai <= 10_000))) return 'AI answers a month go from 0 to 10,000.';
      const rate = x?.rwf === '' || x?.rwf === null || x?.rwf === undefined ? null : Number(x.rwf); if (rate !== null && !(rate >= 100 && rate <= 10_000)) return 'One dollar in RWF looks wrong.'; plans = next; rwf = rate; hand = text(x?.hand, 400); save(); return null;
    },
    desk() {
      /** What an order moved in one month: in when it was paid, out again when it was given back. */
      const cash = (x: Order, m: string) => (new Date(x.paidAt!).toISOString().startsWith(m) ? x.usd : 0) - (x.state === 'back' && new Date(x.backAt!).toISOString().startsWith(m) ? x.usd : 0);
      const seen = orders.filter((x) => x.state === 'paid' || x.state === 'back').sort((a, b) => b.paidAt! - a.paidAt!), got = seen.filter((x) => x.state === 'paid'), t = now(), month = (n: number) => { const d = new Date(t); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 7); }, months = Array.from({ length: 12 }, (_, i) => month(11 - i));
      const by: Record<string, number> = {}, from: Record<string, number> = {}; for (const x of got) from[x.user] = (from[x.user] ?? 0) + x.usd; for (const x of seen) { const n = cash(x, month(0)); if (n) by[x.by] = (by[x.by] ?? 0) + n; }
      return { plans, rwf, hand, /** This month, by way to pay. */ by, /** In all, by person. */ from, ways: (['card', 'momo', 'binance', 'hand'] as Way[]).map((w) => ({ id: w, ready: ready(true).includes(w), open: !shut.includes(w) })), waiting: orders.filter((x) => x.by === 'hand' ? x.state === 'sent' : x.state === 'open' && !!x.note), paid: seen.slice(0, 200), months: months.map((m) => ({ month: m, usd: seen.filter((x) => x.plan).reduce((n, x) => n + cash(x, m), 0) })), all: got.filter((x) => x.plan).reduce((n, x) => n + x.usd, 0), members: Object.fromEntries(Object.entries(members).filter(([, m]) => m.until > t).map(([u, m]) => [u, { ...m, name: planOf(m.plan)?.name ?? m.plan }])), companies: { flutterwave: !flw ? 'off' : test ? 'test' : flw.hash ? 'on' : 'nohash', binance: bin ? 'on' : 'off' } };
    },
    hand: () => hand,
  };
}
