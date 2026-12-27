import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fromBroker, type SymbolId } from '@bwenge/data';
import { ageOrders, busyOrder, KEEP, makeOrder, orderLine, QUOTE_MS, type Limits, type Order, type OrderAsk, type Quote } from './orders.js';

/** One open trade at the broker. `sl` and `tp` are null when there is none. */
export interface BrokerTrade { id: string; name: string; symbol: SymbolId | null; side: 'long' | 'short'; lots: number; entry: number; price: number; sl: number | null; tp: number | null; profit: number; time: number }
/** One finished trade, with every fee and swap in `net`. */
export interface BrokerResult { id: string; name: string; symbol: SymbolId | null; side: 'long' | 'short'; lots: number; net: number; time: number }
export interface BrokerNow { broker: string; server: string; /** The last digits only. */ login: string; demo: boolean; currency: string; leverage: number; balance: number; equity: number; margin: number; free: number }
interface Account extends BrokerNow { at: number; open: BrokerTrade[]; done: BrokerResult[]; /** Tells this account from any other, without its number. */ mark?: string; /** The person turned trading on in the add-on, and MetaTrader allows it. */ trade?: boolean; /** Why not, in the add-on's words. */ why?: string; limits?: Limits }
interface Link { hash: string; at: number; accounts: Record<string, Account>; /** When they said they know real money can be lost. */ agreed?: number; orders?: Order[] }
/** What the site may do with orders: `real` says whether this person may use a real account here. */
export interface OrderView { quote: Quote | null; orders: Order[] }
export interface BrokerStats { trades: number; wins: number; net: number; profitFactor: number | null; worstDrop: number; avgWin: number; avgLoss: number; reliable: boolean; curve: number[]; bySymbol: Array<{ name: string; trades: number; net: number }> }
export interface BrokerView { linked: boolean; since: number | null; agreed?: boolean; orders?: Order[]; accounts: Array<BrokerNow & { id: string; at: number; live: boolean; trade: boolean; why: string; limits: Limits | null; open: BrokerTrade[]; today: number; stats: BrokerStats; recent: BrokerResult[] }> }
/** A live signal as the add-on needs it. `ref` is our own price now: brokers quote a little differently, so the add-on moves the levels by the gap. */
export interface BrokerCall { id: string; symbol: SymbolId; name: string; long: boolean; entry: number; stop: number; target: number; ref: number | null }
export interface BrokerApi { view(user: string): BrokerView; connect(user: string): string; disconnect(user: string): void; /** The answer for the add-on, or null when the key is not known. */ sync(key: string, body: unknown): string | null; /** Asks the add-on for this market's price at the person's broker, for a few seconds. */ watch(user: string, account: string, symbol: string): OrderView; agree(user: string): void; /** Hands a confirmed order on. A string says why not. */ order(user: string, account: string, ask: OrderAsk, realAllowed: boolean, email?: string): Order | string }

const LIVE_MS = 30_000, MAX_ACCOUNTS = 5, MAX_DONE = 2000, DAY = 86_400_000;
const hashOf = (key: string) => createHash('sha256').update(key).digest('hex'), r2 = (n: number) => Math.round(n * 100) / 100;
const text = (v: unknown, max = 64) => (typeof v === 'string' ? v.replace(/[^\p{L}\p{N} .,&()#_/+-]/gu, '').trim().slice(0, max) : ''), num = (v: unknown, min = -1e12, max = 1e12) => { const n = typeof v === 'number' ? v : NaN; return Number.isFinite(n) && n >= min && n <= max ? n : null; };
const level = (v: unknown) => num(v, 1e-9), idOf = (v: unknown) => (typeof v === 'string' && /^\d{1,20}$/.test(v) ? v : null), list = (v: unknown, max: number): Array<Record<string, unknown>> => (Array.isArray(v) ? v.slice(0, max).filter((x) => x && typeof x === 'object') : []);

const tradeOf = (b: Record<string, unknown>): Pick<Account, 'mark' | 'trade' | 'why' | 'limits'> => { const l = (b.limits && typeof b.limits === 'object' ? b.limits : {}) as Record<string, unknown>, risk = num(l.risk, 0, 100), day = num(l.day, 0, 100), open = num(l.open, 0, 1000), mark = typeof b.mark === 'string' && /^[0-9a-f]{24}$/.test(b.mark) ? b.mark : undefined; return { ...(mark ? { mark } : {}), trade: b.trade === true && !!mark && risk !== null && day !== null && open !== null, why: text(b.why, 120), ...(risk !== null && day !== null && open !== null ? { limits: { risk, day, open } } : {}) }; };
const quoteOf = (v: unknown, at: number): Quote | null => { if (!v || typeof v !== 'object') return null; const q = v as Record<string, unknown>, name = typeof q.name === 'string' && !/[|\r\n]/.test(q.name) ? q.name.slice(0, 32) : '', [bid, ask, tick, worth, step, least, most] = [q.bid, q.ask, q.tick, q.worth, q.step, q.least, q.most].map(level), gap = num(q.gap, 0), digits = num(q.digits, 0, 10); return name && bid && ask && ask >= bid && tick && worth && step && least && most && gap !== null && digits !== null ? { name, bid, ask, tick, worth, step, least, most, gap, digits, at } : null; };

/** The person's own results in money. Under 30 trades they prove nothing yet, and the app says so. */
export function brokerStats(done: BrokerResult[]): BrokerStats {
  const d = [...done].sort((a, b) => a.time - b.time), win = d.filter((x) => x.net > 0), lose = d.filter((x) => x.net < 0), gain = win.reduce((a, x) => a + x.net, 0), loss = -lose.reduce((a, x) => a + x.net, 0);
  let sum = 0, peak = 0, drop = 0; const curve = [0], by = new Map<string, { name: string; trades: number; net: number }>();
  for (const x of d) { sum += x.net; peak = Math.max(peak, sum); drop = Math.max(drop, peak - sum); curve.push(r2(sum)); const k = x.symbol ?? x.name, b = by.get(k) ?? { name: k, trades: 0, net: 0 }; b.trades++; b.net += x.net; by.set(k, b); }
  return { trades: d.length, wins: win.length, net: r2(sum), profitFactor: loss > 0 ? r2(gain / loss) : null, worstDrop: r2(drop), avgWin: win.length ? r2(gain / win.length) : 0, avgLoss: lose.length ? r2(loss / lose.length) : 0, reliable: d.length >= 30, curve: curve.slice(-300), bySymbol: [...by.values()].map((b) => ({ ...b, net: r2(b.net) })).sort((a, b) => b.net - a.net).slice(0, 12) };
}

/**
 * The link to a person's own MetaTrader 5. The add-on runs in their terminal and sends what it sees here; it signs in with a key made for it alone.
 * This server never holds a broker password. An order only ever starts with the person's own confirmation on the site, and only their own add-on, with trading turned on there, can carry it out.
 */
export function createBroker(o: { file: string; calls: (user: string) => BrokerCall[]; now?: () => number; /** Told once when an order ended, with the account it was for. */ onOrder?: (user: string, order: Order, account: BrokerNow) => void }): BrokerApi {
  const now = o.now ?? Date.now; let links: Record<string, Link> = Object.create(null) as Record<string, Link>, savedAt = 0;
  try { if (existsSync(o.file)) { const j = JSON.parse(readFileSync(o.file, 'utf8')) as { links?: Record<string, Link> }; links = Object.assign(Object.create(null), j.links ?? {}) as Record<string, Link>; } } catch { /* starts empty */ }
  const byHash = new Map(Object.entries(links).map(([u, l]) => [l.hash, u]));
  // After a restart nobody can say what became of an order on its way, so it is never sent again.
  for (const l of Object.values(links)) for (const x of l.orders ?? []) { if (x.state === 'waiting') { x.state = 'late'; x.note = 'The site restarted before MetaTrader took it. Nothing was sent.'; } if (x.state === 'sent') { x.state = 'unknown'; x.note = 'The site restarted before the answer came. Look in MetaTrader.'; } }
  const wants = new Map<string, { account: string; symbol: string; until: number }>(), quotes = new Map<string, Quote>();
  const save = () => { savedAt = now(); try { mkdirSync(dirname(o.file), { recursive: true }); const tmp = `${o.file}.tmp`; writeFileSync(tmp, JSON.stringify({ links }), { mode: 0o600 }); renameSync(tmp, o.file); } catch { /* kept in memory */ } };
  /** The broker's own name of a market, as the add-on last gave it. */ const asked = new Map<string, string>();
  const quoteFor = (account: string, symbol: string) => { const n = asked.get(`${account}|${symbol}`), q = n ? quotes.get(`${account}|${n}`) : undefined; return q && now() - q.at < QUOTE_MS ? q : null; };
  return {
    watch(user, account, symbol) { const l = links[user]; if (!l?.accounts[account]) return { quote: null, orders: [] }; const t = now(); wants.set(user, { account, symbol, until: t + 12_000 }); if (ageOrders(l.orders ?? [], t)) save(); return { quote: quoteFor(account, symbol), orders: (l.orders ?? []).slice(-10).reverse() }; },
    agree(user) { const l = links[user]; if (l) { l.agreed = now(); save(); } },
    order(user, account, ask, realAllowed, email) {
      const l = links[user], a = l?.accounts[account]; if (!l || !a) return 'This account is not connected.'; const t = now(), orders = (l.orders ??= []); ageOrders(orders, t);
      if (t - a.at > LIVE_MS) return 'MetaTrader is not running.'; if (!a.trade || !a.mark || !a.limits) return a.why || 'Trading is off in the add-on.';
      if (!a.demo && !realAllowed) return 'Real accounts are not open on this site yet. A demo account works.'; if (!a.demo && !l.agreed && ask.do === 'open') return 'Read and accept the risk first.';
      if (busyOrder(orders, account)) return 'The last order is still on its way.';
      const x = makeOrder(ask, { account, mark: a.mark, real: !a.demo, equity: a.equity, limits: a.limits, open: a.open, quote: ask.name ? quotes.get(`${account}|${ask.name}`) ?? null : null, now: t }); if (typeof x === 'string') return x;
      if (email) x.to = email; orders.push(x); l.orders = orders.slice(-KEEP); save(); return x;
    },
    connect(user) { const key = `fdx_${randomBytes(24).toString('hex')}`, old = links[user]; if (old) byHash.delete(old.hash); links[user] = { hash: hashOf(key), at: now(), accounts: old?.accounts ?? {}, ...(old?.agreed ? { agreed: old.agreed } : {}), orders: old?.orders ?? [] }; byHash.set(links[user]!.hash, user); save(); return key; },
    disconnect(user) { const l = links[user]; if (!l) return; wants.delete(user); byHash.delete(l.hash); delete links[user]; save(); },
    view(user) {
      const l = links[user]; if (!l) return { linked: false, since: null, accounts: [] }; const t = now(); if (ageOrders(l.orders ?? [], t)) save(); const day = Math.floor(t / DAY) * DAY;
      return { linked: true, since: l.at, agreed: !!l.agreed, orders: (l.orders ?? []).slice(-10).reverse(), accounts: Object.entries(l.accounts).sort(([, a], [, b]) => b.at - a.at).map(([id, { done, mark: _mark, ...a }]) => ({ id, ...a, live: t - a.at < LIVE_MS, trade: a.trade === true && t - a.at < LIVE_MS, why: a.why ?? '', limits: a.limits ?? null, today: r2(done.filter((x) => x.time >= day).reduce((s, x) => s + x.net, 0)), stats: brokerStats(done), recent: [...done].sort((x, y) => y.time - x.time).slice(0, 20) })) };
    },
    sync(key, body) {
      const user = /^fdx_[0-9a-f]{48}$/.test(key) ? byHash.get(hashOf(key)) : undefined, l = user !== undefined ? links[user] : undefined; if (!l) return null;
      const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>, a = (b.account && typeof b.account === 'object' ? b.account : {}) as Record<string, unknown>, balance = num(a.balance), equity = num(a.equity), server = text(a.server), login = text(a.login, 6); const t = now();
      if (balance === null || equity === null || !server || !login) return 'ERR|Account not ready\n';
      const id = hashOf(`${server}|${login}`).slice(0, 12), had = l.accounts[id], done = new Map((had?.done ?? []).map((x) => [x.id, x]));
      for (const d of list(b.done, 1000)) { const did = idOf(d.id), net = num(d.net), time = num(d.time, 1e12, t + DAY), lots = num(d.lots, 0), name = text(d.symbol, 32); if (did && net !== null && time && lots !== null && name) done.set(did, { id: did, name, symbol: fromBroker(name), side: d.side === 'short' ? 'short' : 'long', lots, net: r2(net), time }); }
      const open = list(b.open, 200).flatMap((p): BrokerTrade[] => { const pid = idOf(p.id), entry = level(p.entry), price = level(p.price), lots = num(p.lots, 0), name = text(p.symbol, 32); return pid && entry && price && lots !== null && name ? [{ id: pid, name, symbol: fromBroker(name), side: p.side === 'short' ? 'short' : 'long', lots, entry, price, sl: level(p.sl), tp: level(p.tp), profit: r2(num(p.profit) ?? 0), time: num(p.time, 1e12, t + DAY) ?? 0 }] : []; });
      const changed = !had || had.done.length !== done.size || had.open.length !== open.length;
      l.accounts[id] = { broker: text(a.broker), server, login, demo: a.demo !== false, currency: text(a.currency, 8) || 'USD', leverage: num(a.leverage, 0) ?? 0, balance: r2(balance), equity: r2(equity), margin: r2(num(a.margin) ?? 0), free: r2(num(a.free) ?? 0), at: t, open, ...tradeOf(b), done: [...done.values()].sort((x, y) => x.time - y.time).slice(-MAX_DONE) };
      for (const [old] of Object.entries(l.accounts).sort(([, x], [, y]) => y.at - x.at).slice(MAX_ACCOUNTS)) delete l.accounts[old];
      const account = l.accounts[id]!, orders = (l.orders ??= []); let moved = false;
      for (const d of list(b.did, 20)) {
        const x = orders.find((y) => y.id === d.id && y.account === id); if (!x || !['sent', 'unknown'].includes(x.state) || x.mark !== account.mark) continue;
        x.state = d.ok === true ? 'done' : d.sure === false ? 'unknown' : 'refused'; x.note = text(d.text, 160); x.filled = num(d.price, 1e-9); if (typeof d.lots === 'number' && d.lots > 0) x.lots = d.lots; moved = true; if (x.state !== 'unknown') { try { o.onOrder?.(user!, { ...x }, account); } catch { /* a letter never stops an order */ } }
      }
      const q = quoteOf(b.quote, t); if (q) quotes.set(`${id}|${q.name}`, q); if (quotes.size > 2000) quotes.clear();
      if (ageOrders(orders, t)) moved = true;
      // Handed over once: it is marked as sent, and saved, before the answer leaves.
      const go = account.trade ? orders.filter((x) => x.state === 'waiting' && x.account === id && x.mark === account.mark) : []; for (const x of go) { x.state = 'sent'; x.sentAt = t; moved = true; }
      if (changed || moved || t - savedAt > 60_000) save();
      // Plain lines, so the add-on needs no JSON reader: C | id | the broker's own name | B or S | entry | stop | target | our price now | plain name
      const names = new Map<SymbolId, string>(); for (const n of Array.isArray(b.names) ? b.names.slice(0, 400) : []) { const nm = typeof n === 'string' && !/[|\r\n]/.test(n) ? n.slice(0, 32) : '', s = nm ? fromBroker(nm) : null; if (s && !names.has(s)) names.set(s, nm); }
      const w = wants.get(user!), ask = w && w.account === id && w.until > t ? names.get(w.symbol as SymbolId) ?? '' : ''; if (ask) asked.set(`${id}|${w!.symbol}`, ask);
      return `OK|${done.size}\n${ask ? `Q|${ask}\n` : ''}${go.map(orderLine).join('')}${o.calls(user!).flatMap((c) => { const n = names.get(c.symbol); return n ? [`C|${c.id.replace(/[|\r\n]/g, '')}|${n}|${c.long ? 'B' : 'S'}|${c.entry}|${c.stop}|${c.target}|${c.ref ?? 0}|${c.name}\n`] : []; }).join('')}`;
    },
  };
}
