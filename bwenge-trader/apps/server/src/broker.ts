import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fromBroker, type SymbolId } from '@bwenge/data';

/** One open trade at the broker. `sl` and `tp` are null when there is none. */
export interface BrokerTrade { id: string; name: string; symbol: SymbolId | null; side: 'long' | 'short'; lots: number; entry: number; price: number; sl: number | null; tp: number | null; profit: number; time: number }
/** One finished trade, with every fee and swap in `net`. */
export interface BrokerResult { id: string; name: string; symbol: SymbolId | null; side: 'long' | 'short'; lots: number; net: number; time: number }
export interface BrokerNow { broker: string; server: string; /** The last digits only. */ login: string; demo: boolean; currency: string; leverage: number; balance: number; equity: number; margin: number; free: number }
interface Account extends BrokerNow { at: number; open: BrokerTrade[]; done: BrokerResult[] }
interface Link { hash: string; at: number; accounts: Record<string, Account> }
export interface BrokerStats { trades: number; wins: number; net: number; profitFactor: number | null; worstDrop: number; avgWin: number; avgLoss: number; reliable: boolean; curve: number[]; bySymbol: Array<{ name: string; trades: number; net: number }> }
export interface BrokerView { linked: boolean; since: number | null; accounts: Array<BrokerNow & { id: string; at: number; live: boolean; open: BrokerTrade[]; today: number; stats: BrokerStats; recent: BrokerResult[] }> }
/** A live signal as the add-on needs it. `ref` is our own price now: brokers quote a little differently, so the add-on moves the levels by the gap. */
export interface BrokerCall { id: string; symbol: SymbolId; name: string; long: boolean; entry: number; stop: number; target: number; ref: number | null }
export interface BrokerApi { view(user: string): BrokerView; connect(user: string): string; disconnect(user: string): void; /** The answer for the add-on, or null when the key is not known. */ sync(key: string, body: unknown): string | null }

const LIVE_MS = 30_000, MAX_ACCOUNTS = 5, MAX_DONE = 2000, DAY = 86_400_000;
const hashOf = (key: string) => createHash('sha256').update(key).digest('hex'), r2 = (n: number) => Math.round(n * 100) / 100;
const text = (v: unknown, max = 64) => (typeof v === 'string' ? v.replace(/[^\p{L}\p{N} .,&()#_/+-]/gu, '').trim().slice(0, max) : ''), num = (v: unknown, min = -1e12, max = 1e12) => { const n = typeof v === 'number' ? v : NaN; return Number.isFinite(n) && n >= min && n <= max ? n : null; };
const level = (v: unknown) => num(v, 1e-9), idOf = (v: unknown) => (typeof v === 'string' && /^\d{1,20}$/.test(v) ? v : null), list = (v: unknown, max: number): Array<Record<string, unknown>> => (Array.isArray(v) ? v.slice(0, max).filter((x) => x && typeof x === 'object') : []);

/** The person's own results in money. Under 30 trades they prove nothing yet, and the app says so. */
export function brokerStats(done: BrokerResult[]): BrokerStats {
  const d = [...done].sort((a, b) => a.time - b.time), win = d.filter((x) => x.net > 0), lose = d.filter((x) => x.net < 0), gain = win.reduce((a, x) => a + x.net, 0), loss = -lose.reduce((a, x) => a + x.net, 0);
  let sum = 0, peak = 0, drop = 0; const curve = [0], by = new Map<string, { name: string; trades: number; net: number }>();
  for (const x of d) { sum += x.net; peak = Math.max(peak, sum); drop = Math.max(drop, peak - sum); curve.push(r2(sum)); const k = x.symbol ?? x.name, b = by.get(k) ?? { name: k, trades: 0, net: 0 }; b.trades++; b.net += x.net; by.set(k, b); }
  return { trades: d.length, wins: win.length, net: r2(sum), profitFactor: loss > 0 ? r2(gain / loss) : null, worstDrop: r2(drop), avgWin: win.length ? r2(gain / win.length) : 0, avgLoss: lose.length ? r2(loss / lose.length) : 0, reliable: d.length >= 30, curve: curve.slice(-300), bySymbol: [...by.values()].map((b) => ({ ...b, net: r2(b.net) })).sort((a, b) => b.net - a.net).slice(0, 12) };
}

/**
 * The link to a person's own MetaTrader 5. The add-on runs in their terminal and sends what it sees here; it signs in with a key made for it alone.
 * It is one-way for money: this server never holds a broker password and has nothing with which it could trade.
 */
export function createBroker(o: { file: string; calls: (user: string) => BrokerCall[]; now?: () => number }): BrokerApi {
  const now = o.now ?? Date.now; let links: Record<string, Link> = Object.create(null) as Record<string, Link>, savedAt = 0;
  try { if (existsSync(o.file)) { const j = JSON.parse(readFileSync(o.file, 'utf8')) as { links?: Record<string, Link> }; links = Object.assign(Object.create(null), j.links ?? {}) as Record<string, Link>; } } catch { /* starts empty */ }
  const byHash = new Map(Object.entries(links).map(([u, l]) => [l.hash, u]));
  const save = () => { savedAt = now(); try { mkdirSync(dirname(o.file), { recursive: true }); const tmp = `${o.file}.tmp`; writeFileSync(tmp, JSON.stringify({ links }), { mode: 0o600 }); renameSync(tmp, o.file); } catch { /* kept in memory */ } };
  return {
    connect(user) { const key = `fdx_${randomBytes(24).toString('hex')}`, old = links[user]; if (old) byHash.delete(old.hash); links[user] = { hash: hashOf(key), at: now(), accounts: old?.accounts ?? {} }; byHash.set(links[user]!.hash, user); save(); return key; },
    disconnect(user) { const l = links[user]; if (!l) return; byHash.delete(l.hash); delete links[user]; save(); },
    view(user) {
      const l = links[user]; if (!l) return { linked: false, since: null, accounts: [] }; const t = now(), day = Math.floor(t / DAY) * DAY;
      return { linked: true, since: l.at, accounts: Object.entries(l.accounts).sort(([, a], [, b]) => b.at - a.at).map(([id, { done, ...a }]) => ({ id, ...a, live: t - a.at < LIVE_MS, today: r2(done.filter((x) => x.time >= day).reduce((s, x) => s + x.net, 0)), stats: brokerStats(done), recent: [...done].sort((x, y) => y.time - x.time).slice(0, 20) })) };
    },
    sync(key, body) {
      const user = /^fdx_[0-9a-f]{48}$/.test(key) ? byHash.get(hashOf(key)) : undefined, l = user !== undefined ? links[user] : undefined; if (!l) return null;
      const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>, a = (b.account && typeof b.account === 'object' ? b.account : {}) as Record<string, unknown>, balance = num(a.balance), equity = num(a.equity), server = text(a.server), login = text(a.login, 6); const t = now();
      if (balance === null || equity === null || !server || !login) return 'ERR|Account not ready\n';
      const id = hashOf(`${server}|${login}`).slice(0, 12), had = l.accounts[id], done = new Map((had?.done ?? []).map((x) => [x.id, x]));
      for (const d of list(b.done, 1000)) { const did = idOf(d.id), net = num(d.net), time = num(d.time, 1e12, t + DAY), lots = num(d.lots, 0), name = text(d.symbol, 32); if (did && net !== null && time && lots !== null && name) done.set(did, { id: did, name, symbol: fromBroker(name), side: d.side === 'short' ? 'short' : 'long', lots, net: r2(net), time }); }
      const open = list(b.open, 200).flatMap((p): BrokerTrade[] => { const pid = idOf(p.id), entry = level(p.entry), price = level(p.price), lots = num(p.lots, 0), name = text(p.symbol, 32); return pid && entry && price && lots !== null && name ? [{ id: pid, name, symbol: fromBroker(name), side: p.side === 'short' ? 'short' : 'long', lots, entry, price, sl: level(p.sl), tp: level(p.tp), profit: r2(num(p.profit) ?? 0), time: num(p.time, 1e12, t + DAY) ?? 0 }] : []; });
      const changed = !had || had.done.length !== done.size || had.open.length !== open.length;
      l.accounts[id] = { broker: text(a.broker), server, login, demo: a.demo !== false, currency: text(a.currency, 8) || 'USD', leverage: num(a.leverage, 0) ?? 0, balance: r2(balance), equity: r2(equity), margin: r2(num(a.margin) ?? 0), free: r2(num(a.free) ?? 0), at: t, open, done: [...done.values()].sort((x, y) => x.time - y.time).slice(-MAX_DONE) };
      for (const [old] of Object.entries(l.accounts).sort(([, x], [, y]) => y.at - x.at).slice(MAX_ACCOUNTS)) delete l.accounts[old];
      if (changed || t - savedAt > 60_000) save();
      // Plain lines, so the add-on needs no JSON reader: C | id | the broker's own name | B or S | entry | stop | target | our price now | plain name
      const names = new Map<SymbolId, string>(); for (const n of Array.isArray(b.names) ? b.names.slice(0, 400) : []) { const nm = typeof n === 'string' && !/[|\r\n]/.test(n) ? n.slice(0, 32) : '', s = nm ? fromBroker(nm) : null; if (s && !names.has(s)) names.set(s, nm); }
      return `OK|${done.size}\n${o.calls(user!).flatMap((c) => { const n = names.get(c.symbol); return n ? [`C|${c.id.replace(/[|\r\n]/g, '')}|${n}|${c.long ? 'B' : 'S'}|${c.entry}|${c.stop}|${c.target}|${c.ref ?? 0}|${c.name}\n`] : []; }).join('')}`;
    },
  };
}
