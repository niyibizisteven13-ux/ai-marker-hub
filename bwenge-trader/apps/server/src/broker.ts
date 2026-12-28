import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fromBroker, type SymbolId } from '@bwenge/data';
import { ageOrders, botLine, busyOrder, KEEP, makeOrder, makePending, orderLine, QUOTE_MS, TAG, type BotAsk, type Limits, type Order, type OrderAsk, type Quote } from './orders.js';

/** One open trade at the broker. `sl` and `tp` are null when there is none. */
export interface BrokerTrade { id: string; name: string; symbol: SymbolId | null; side: 'long' | 'short'; lots: number; entry: number; price: number; sl: number | null; tp: number | null; profit: number; time: number; /** The bot's own mark on it. */ tag?: string }
/** An order that waits at the broker. `until` is when it ends by itself. */
export interface BrokerWait { id: string; name: string; symbol: SymbolId | null; side: 'long' | 'short'; lots: number; price: number; sl: number | null; tp: number | null; until: number | null; tag?: string }
/** One finished trade, with every fee and swap in `net`. */
export interface BrokerResult { id: string; name: string; symbol: SymbolId | null; side: 'long' | 'short'; lots: number; net: number; time: number; tag?: string }
export interface BrokerNow { broker: string; server: string; /** The last digits only. */ login: string; demo: boolean; currency: string; leverage: number; balance: number; equity: number; margin: number; free: number }
interface Account extends BrokerNow { at: number; /** How we see it. Missing is MetaTrader's add-on. */ via?: 'ctrader'; open: BrokerTrade[]; done: BrokerResult[]; /** Tells this account from any other, without its number. */ mark?: string; /** The person turned trading on in the add-on, and MetaTrader allows it. */ trade?: boolean; /** Why not, in the add-on's words. */ why?: string; limits?: Limits; wait?: BrokerWait[]; /** The bot may place orders by itself: a switch of its own in the add-on. */ bot?: boolean; botWhy?: string; /** The add-on knows about the bot at all. */ knowsBot?: boolean }
/** One account as the bot's order desk sees it. */
export interface BotDesk extends BrokerNow { at: number; live: boolean; can: boolean; why: string; wait: BrokerWait[]; open: BrokerTrade[]; done: BrokerResult[]; agreed: boolean }
interface Link { hash: string; at: number; accounts: Record<string, Account>; /** When they said they know real money can be lost. */ agreed?: number; orders?: Order[] }
/** What the site may do with orders: `real` says whether this person may use a real account here. */
export interface OrderView { quote: Quote | null; orders: Order[] }
export interface BrokerStats { trades: number; wins: number; net: number; profitFactor: number | null; worstDrop: number; avgWin: number; avgLoss: number; reliable: boolean; curve: number[]; bySymbol: Array<{ name: string; trades: number; net: number }> }
export interface BrokerView { linked: boolean; since: number | null; agreed?: boolean; orders?: Order[]; accounts: Array<BrokerNow & { id: string; via?: 'ctrader'; at: number; live: boolean; trade: boolean; why: string; limits: Limits | null; bot?: boolean; wait?: BrokerWait[]; open: BrokerTrade[]; today: number; stats: BrokerStats; recent: BrokerResult[] }> }
/** A live signal as the add-on needs it. `ref` is our own price now: brokers quote a little differently, so the add-on moves the levels by the gap. */
export interface BrokerCall { id: string; symbol: SymbolId; name: string; long: boolean; entry: number; stop: number; target: number; ref: number | null }
export interface BrokerApi { view(user: string): BrokerView; connect(user: string): string; disconnect(user: string): void; /** The answer for the add-on, or null when the key is not known. */ sync(key: string, body: unknown): string | null; /** The same for an account at cTrader, whose connector lives in this server. `uid` is its number there. */ feed(user: string, uid: string, body: unknown): string | null; /** Opens the link for the accounts of a new sign-in at cTrader, in place of the last one's, and leaves a MetaTrader key alone. */ attach(user: string): void; /** Asks the add-on for this market's price at the person's broker, for a few seconds. */ watch(user: string, account: string, symbol: string): OrderView; agree(user: string): void; /** Hands a confirmed order on. A string says why not. */ order(user: string, account: string, ask: OrderAsk, realAllowed: boolean, email?: string): Order | string;
  /** The account for the bot, or null when it is not connected. */ bot(user: string, account: string): BotDesk | null; /** Keeps this market's price at the broker coming, and gives the newest. */ price(user: string, account: string, symbol: string): Quote | null;
  /** The bot's own orders: a buy stop or sell stop, taking one off, or closing its own trade. Never a market order to get in. */ pend(user: string, account: string, ask: BotAsk, realAllowed: boolean): Order | string; found(user: string, id: string): Order | null }

const tagged = (v: unknown) => (typeof v === 'string' && TAG.test(v) ? { tag: v } : {});
const LIVE_MS = 30_000, MAX_ACCOUNTS = 5, MAX_DONE = 2000, DAY = 86_400_000;
const hashOf = (key: string) => createHash('sha256').update(key).digest('hex'), r2 = (n: number) => Math.round(n * 100) / 100;
const text = (v: unknown, max = 64) => (typeof v === 'string' ? v.replace(/[^\p{L}\p{N} .,&()#_/+-]/gu, '').trim().slice(0, max) : ''), num = (v: unknown, min = -1e12, max = 1e12) => { const n = typeof v === 'number' ? v : NaN; return Number.isFinite(n) && n >= min && n <= max ? n : null; };
const level = (v: unknown) => num(v, 1e-9), idOf = (v: unknown) => (typeof v === 'string' && /^\d{1,20}$/.test(v) ? v : null), list = (v: unknown, max: number): Array<Record<string, unknown>> => (Array.isArray(v) ? v.slice(0, max).filter((x) => x && typeof x === 'object') : []);

const tradeOf = (b: Record<string, unknown>): Pick<Account, 'mark' | 'trade' | 'why' | 'limits' | 'bot' | 'botWhy' | 'knowsBot'> => { const l = (b.limits && typeof b.limits === 'object' ? b.limits : {}) as Record<string, unknown>, risk = num(l.risk, 0, 100), day = num(l.day, 0, 100), open = num(l.open, 0, 1000), mark = typeof b.mark === 'string' && /^[0-9a-f]{24}$/.test(b.mark) ? b.mark : undefined; return { ...(mark ? { mark } : {}), bot: b.bot === true && !!mark, knowsBot: typeof b.bot === 'boolean', botWhy: text(b.botwhy, 120), trade: b.trade === true && !!mark && risk !== null && day !== null && open !== null, why: text(b.why, 120), ...(risk !== null && day !== null && open !== null ? { limits: { risk, day, open } } : {}) }; };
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
 * An account at cTrader comes through ctrader.ts, which speaks here exactly as the add-on does, so every rule below holds for both.
 * This server never holds a broker password. An order starts in one of two ways: the person confirms it on the site (`order`), or the AI bot places a buy stop or sell stop
 * (`pend`) after its owner chose real money. Only their own add-on, with trading turned on there, or their own permission at cTrader can carry it out, and the bot needs a second switch of its own there.
 */
export function createBroker(o: { file: string; calls: (user: string) => BrokerCall[]; now?: () => number; /** Told once when an order ended, with the account it was for. */ onOrder?: (user: string, order: Order, account: BrokerNow & { via?: 'ctrader' }) => void }): BrokerApi {
  const now = o.now ?? Date.now; let links: Record<string, Link> = Object.create(null) as Record<string, Link>, savedAt = 0;
  try { if (existsSync(o.file)) { const j = JSON.parse(readFileSync(o.file, 'utf8')) as { links?: Record<string, Link> }; links = Object.assign(Object.create(null), j.links ?? {}) as Record<string, Link>; } } catch { /* starts empty */ }
  const byHash = new Map(Object.entries(links).map(([u, l]) => [l.hash, u]));
  // After a restart nobody can say what became of an order on its way, so it is never sent again.
  for (const l of Object.values(links)) for (const x of l.orders ?? []) { if (x.state === 'waiting') { x.state = 'late'; x.note = 'The site restarted before MetaTrader took it. Nothing was sent.'; } if (x.state === 'sent') { x.state = 'unknown'; x.note = 'The site restarted before the answer came. Look in MetaTrader.'; } }
  const wants = new Map<string, { account: string; symbol: string; until: number }>(), quotes = new Map<string, Quote>();
  const save = () => { savedAt = now(); try { mkdirSync(dirname(o.file), { recursive: true }); const tmp = `${o.file}.tmp`; writeFileSync(tmp, JSON.stringify({ links }), { mode: 0o600 }); renameSync(tmp, o.file); } catch { /* kept in memory */ } };
  /** Markets the bot follows, per account, until when. */ const follow = new Map<string, Map<string, number>>();
  /** The broker's own name of a market, as the add-on last gave it. */ const asked = new Map<string, string>();
  const named = (note: string, a?: Account) => (a?.via === 'ctrader' ? note.replaceAll('MetaTrader', 'cTrader') : note), told = (l: Link) => (l.orders ?? []).slice(-10).reverse().map((x) => ({ ...x, note: named(x.note, l.accounts[x.account]) }));
  const quoteFor = (account: string, symbol: string) => { const n = asked.get(`${account}|${symbol}`), q = n ? quotes.get(`${account}|${n}`) : undefined; return q && now() - q.at < QUOTE_MS ? q : null; };
  return {
    watch(user, account, symbol) { const l = links[user]; if (!l?.accounts[account]) return { quote: null, orders: [] }; const t = now(); wants.set(user, { account, symbol, until: t + 12_000 }); if (ageOrders(l.orders ?? [], t)) save(); return { quote: quoteFor(account, symbol), orders: told(l) }; },
    agree(user) { const l = links[user]; if (l) { l.agreed = now(); save(); } },
    order(user, account, ask, realAllowed, email) {
      const l = links[user], a = l?.accounts[account]; if (!l || !a) return 'This account is not connected.'; const t = now(), orders = (l.orders ??= []); ageOrders(orders, t);
      if (t - a.at > LIVE_MS) return a.via ? 'Not connected to cTrader right now.' : 'MetaTrader is not running.'; if (!a.trade || !a.mark || !a.limits) return a.why || (a.via ? 'This connection can only watch.' : 'Trading is off in the add-on.');
      if (!a.demo && !realAllowed) return 'Real accounts are not open on this site yet. A demo account works.'; if (!a.demo && !l.agreed && ask.do === 'open') return 'Read and accept the risk first.';
      if (busyOrder(orders, account)) return 'The last order is still on its way.';
      const x = makeOrder(ask, { account, mark: a.mark, real: !a.demo, equity: a.equity, limits: a.limits, open: a.open, quote: ask.name ? quotes.get(`${account}|${ask.name}`) ?? null : null, now: t }); if (typeof x === 'string') return x;
      if (email) x.to = email; orders.push(x); l.orders = orders.slice(-KEEP); save(); return x;
    },
    bot(user, account) {
      const l = links[user], a = l?.accounts[account]; if (!l || !a) return null; const t = now(); if (ageOrders(l.orders ?? [], t)) save(); const live = t - a.at < LIVE_MS;
      return { broker: a.broker, server: a.server, login: a.login, demo: a.demo, currency: a.currency, leverage: a.leverage, balance: a.balance, equity: a.equity, margin: a.margin, free: a.free, at: a.at, live, can: live && !a.via && a.trade === true && a.bot === true, agreed: !!l.agreed, wait: a.wait ?? [], open: a.open, done: a.done,
        why: a.via ? 'The bot works with MetaTrader 5 only for now.' : !live ? 'MetaTrader is not running.' : !a.knowsBot ? 'Download the add-on again. Yours cannot place waiting orders yet.' : !a.trade ? a.why || 'Trading is off in the add-on.' : a.bot ? '' : a.botWhy || 'Set AllowBot to true in the add-on.' };
    },
    price(user, account, symbol) { const k = `${user}|${account}`, m = follow.get(k) ?? new Map<string, number>(); m.set(symbol, now() + 60_000); follow.set(k, m); return quoteFor(account, symbol); },
    pend(user, account, ask, realAllowed) {
      const l = links[user], a = l?.accounts[account], desk = this.bot(user, account); if (!l || !a || !desk) return 'This account is not connected.'; if (!desk.live) return desk.why; const t = now(), orders = (l.orders ??= []);
      // Taking an order off or closing is always allowed as long as the add-on can do it; getting in needs every switch.
      if (!a.trade || !a.mark || !a.limits) return a.why || 'Trading is off in the add-on.'; if (ask.do === 'place') { if (!desk.can) return desk.why; if (!a.demo && !realAllowed) return 'Real accounts are not open on this site.'; if (!a.demo && !l.agreed) return 'Read and accept the risk first.'; }
      if (orders.some((x) => x.bot?.tag === ask.tag && x.account === account && (ask.do === 'place' ? x.do === 'place' : x.do === ask.do && (x.state === 'waiting' || x.state === 'sent')))) return 'This order was already sent.';
      const x = makePending(ask, { account, mark: a.mark, real: !a.demo, equity: a.equity, limits: a.limits, open: a.open, quote: ask.do === 'place' ? quotes.get(`${account}|${ask.name}`) ?? null : null, now: t }); if (typeof x === 'string') return x; orders.push(x); l.orders = orders.slice(-KEEP); save(); return x;
    },
    found: (user, id) => links[user]?.orders?.find((x) => x.id === id) ?? null,
    connect(user) { const key = `fdx_${randomBytes(24).toString('hex')}`, old = links[user]; if (old) byHash.delete(old.hash); links[user] = { hash: hashOf(key), at: now(), accounts: old?.accounts ?? {}, ...(old?.agreed ? { agreed: old.agreed } : {}), orders: old?.orders ?? [] }; byHash.set(links[user]!.hash, user); save(); return key; },
    disconnect(user) { const l = links[user]; if (!l) return; wants.delete(user); byHash.delete(l.hash); delete links[user]; save(); },
    view(user) {
      const l = links[user]; if (!l) return { linked: false, since: null, accounts: [] }; const t = now(); if (ageOrders(l.orders ?? [], t)) save(); const day = Math.floor(t / DAY) * DAY;
      return { linked: true, since: l.at, agreed: !!l.agreed, orders: told(l), accounts: Object.entries(l.accounts).sort(([, a], [, b]) => b.at - a.at).map(([id, { done, mark: _mark, ...a }]) => ({ id, ...a, live: t - a.at < LIVE_MS, trade: a.trade === true && t - a.at < LIVE_MS, why: a.why ?? '', limits: a.limits ?? null, today: r2(done.filter((x) => x.time >= day).reduce((s, x) => s + x.net, 0)), stats: brokerStats(done), recent: [...done].sort((x, y) => y.time - x.time).slice(0, 20) })) };
    },
    sync(key, body) { const user = /^fdx_[0-9a-f]{48}$/.test(key) ? byHash.get(hashOf(key)) : undefined; return user === undefined ? null : hear(user, body); },
    feed: (user, uid, body) => hear(user, body, uid),
    attach(user) { const l = links[user]; if (l) { l.at = now(); for (const [id, x] of Object.entries(l.accounts)) if (x.via) delete l.accounts[id]; } else { links[user] = { hash: hashOf(randomBytes(24).toString('hex')), at: now(), accounts: {}, orders: [] }; byHash.set(links[user]!.hash, user); } save(); },
  };

  /** What the add-on, or the cTrader connector, sees now. The answer is what it should do. */
  function hear(user: string, body: unknown, uid?: string): string | null {
      const l = links[user]; if (!l) return null;
      const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>, a = (b.account && typeof b.account === 'object' ? b.account : {}) as Record<string, unknown>, balance = num(a.balance), equity = num(a.equity), server = text(a.server), login = text(a.login, 6); const t = now();
      if (balance === null || equity === null || !server || !login) return 'ERR|Account not ready\n';
      const id = hashOf(uid ? `ctrader|${uid}` : `${server}|${login}`).slice(0, 12), had = l.accounts[id], done = new Map((had?.done ?? []).map((x) => [x.id, x]));
      for (const d of list(b.done, 1000)) { const did = idOf(d.id), net = num(d.net), time = num(d.time, 1e12, t + DAY), lots = num(d.lots, 0), name = text(d.symbol, 32); if (did && net !== null && time && lots !== null && name) done.set(did, { id: did, name, symbol: fromBroker(name), side: d.side === 'short' ? 'short' : 'long', lots, net: r2(net), time, ...tagged(d.tag) }); }
      const open = list(b.open, 200).flatMap((p): BrokerTrade[] => { const pid = idOf(p.id), entry = level(p.entry), price = level(p.price), lots = num(p.lots, 0), name = text(p.symbol, 32); return pid && entry && price && lots !== null && name ? [{ id: pid, name, symbol: fromBroker(name), side: p.side === 'short' ? 'short' : 'long', lots, entry, price, sl: level(p.sl), tp: level(p.tp), profit: r2(num(p.profit) ?? 0), time: num(p.time, 1e12, t + DAY) ?? 0, ...tagged(p.tag) }] : []; });
      const wait = list(b.wait, 100).flatMap((p): BrokerWait[] => { const pid = idOf(p.id), price = level(p.price), lots = num(p.lots, 0), name = text(p.symbol, 32); return pid && price && lots !== null && name ? [{ id: pid, name, symbol: fromBroker(name), side: p.side === 'short' ? 'short' : 'long', lots, price, sl: level(p.sl), tp: level(p.tp), until: num(p.until, 1e12, 1e14), ...tagged(p.tag) }] : []; });
      const changed = !had || had.done.length !== done.size || had.open.length !== open.length || (had.wait ?? []).length !== wait.length;
      l.accounts[id] = { ...(uid ? { via: 'ctrader' as const } : {}), broker: text(a.broker), server, login, demo: a.demo !== false, currency: text(a.currency, 8) || 'USD', leverage: num(a.leverage, 0) ?? 0, balance: r2(balance), equity: r2(equity), margin: r2(num(a.margin) ?? 0), free: r2(num(a.free) ?? 0), at: t, open, wait, ...tradeOf(b), done: [...done.values()].sort((x, y) => x.time - y.time).slice(-MAX_DONE) };
      for (const [old] of Object.entries(l.accounts).sort(([, x], [, y]) => y.at - x.at).slice(MAX_ACCOUNTS)) delete l.accounts[old];
      const account = l.accounts[id]!, orders = (l.orders ??= []); let moved = false;
      for (const d of list(b.did, 20)) {
        const x = orders.find((y) => y.id === d.id && y.account === id); if (!x || !['sent', 'unknown'].includes(x.state) || x.mark !== account.mark) continue;
        x.state = d.ok === true ? 'done' : d.sure === false ? 'unknown' : 'refused'; x.note = text(d.text, 160); x.filled = num(d.price, 1e-9); if (typeof d.lots === 'number' && d.lots > 0) x.lots = d.lots; const got = idOf(d.ticket); if (got && got !== '0') x.got = got; moved = true; if (x.state !== 'unknown') { try { o.onOrder?.(user, { ...x }, account); } catch { /* a letter never stops an order */ } }
      }
      const q = quoteOf(b.quote, t); if (q) quotes.set(`${id}|${q.name}`, q); if (quotes.size > 2000) quotes.clear();
      if (ageOrders(orders, t)) moved = true;
      // Handed over once: it is marked as sent, and saved, before the answer leaves.
      const go = account.trade ? orders.filter((x) => x.state === 'waiting' && x.account === id && x.mark === account.mark) : []; for (const x of go) { x.state = 'sent'; x.sentAt = t; moved = true; }
      if (changed || moved || t - savedAt > 60_000) save();
      // Plain lines, so the add-on needs no JSON reader: C | id | the broker's own name | B or S | entry | stop | target | our price now | plain name
      const names = new Map<SymbolId, string>(); for (const n of Array.isArray(b.names) ? b.names.slice(0, 400) : []) { const nm = typeof n === 'string' && !/[|\r\n]/.test(n) ? n.slice(0, 32) : '', s = nm ? fromBroker(nm) : null; if (s && !names.has(s)) names.set(s, nm); }
      const w = wants.get(user), ask = w && w.account === id && w.until > t ? names.get(w.symbol as SymbolId) ?? '' : ''; if (ask) asked.set(`${id}|${w!.symbol}`, ask);
      const eye: string[] = []; for (const [sym, until] of follow.get(`${user}|${id}`) ?? []) { const n = names.get(sym as SymbolId); if (until > t && n) { asked.set(`${id}|${sym}`, n); eye.push(n); } }
      for (const x of list(b.quotes, 8)) { const y = quoteOf(x, t); if (y) quotes.set(`${id}|${y.name}`, y); }
      return `OK|${done.size}\n${ask ? `Q|${ask}\n` : ''}${eye.map((n) => `W|${n}\n`).join('')}${go.map((x) => (x.bot ? botLine(x) : orderLine(x))).join('')}${o.calls(user).flatMap((c) => { const n = names.get(c.symbol); return n ? [`C|${c.id.replace(/[|\r\n]/g, '')}|${n}|${c.long ? 'B' : 'S'}|${c.entry}|${c.stop}|${c.target}|${c.ref ?? 0}|${c.name}\n`] : []; }).join('')}`;
  }
}
