import type { Candle } from '../types.js';
import type { PineFillMark, PineReport, PineSide, PineTrade } from './types.js';

const na = (x: unknown): boolean => x === undefined || x === null || (typeof x === 'number' && Number.isNaN(x));
const num = (x: unknown): number => (typeof x === 'number' ? x : NaN);
export interface BrokerSet { capital: number; qtyType: 'fixed' | 'cash' | 'percent'; qty: number; pyramiding: number; feeType: 'percent' | 'contract' | 'order'; fee: number; slip: number; onClose: boolean; any: boolean; mintick: number }
interface Lot { id: string; dir: 1 | -1; qty: number; full: number; price: number; i: number; fees: number; hi: number; lo: number; /** Exits that already took their part. */ done: Set<string>; trail: Map<string, { on: boolean; best: number }>; note: string }
interface Order { id: string; dir: 1 | -1; qty: number; limit: number; stop: number; entry: boolean; armed: boolean; oca: string; ocaType: string; note: string }
interface Exit { id: string; from: string; qty: number; pct: number; limit: number; stop: number; profit: number; loss: number; trailPrice: number; trailPoints: number; trailOffset: number; note: string; noteProfit: string; noteLoss: string; noteTrail: string }
interface Closer { id: string; qty: number; pct: number; note: string }

/**
 * The simulated broker behind strategy.*: an order given on one candle is filled on the next. Inside a candle the price is taken to
 * run open, nearer extreme, other extreme, close. No order here goes anywhere: this is arithmetic on past candles.
 */
export class Broker {
  lots: Lot[] = []; trades: PineTrade[] = []; fills: PineFillMark[] = []; equity: number[] = []; notes = new Set<string>();
  private orders = new Map<string, Order>(); private exits = new Map<string, Exit>(); private closers: Closer[] = []; private real = 0; private fees = 0; private at = 0; private k: Candle; allow: 0 | 1 | -1 = 0; peak: number; dd = 0; ddPct = 0; runup = 0; private trough: number;
  constructor(private c: Candle[], public s: BrokerSet) { this.k = c[0]!; this.peak = this.trough = s.capital; }
  get size() { let q = 0; for (const l of this.lots) q += l.dir * l.qty; return Math.abs(q) < 1e-12 ? 0 : q; }
  get avg() { let q = 0, v = 0; for (const l of this.lots) { q += l.qty; v += l.qty * l.price; } return q ? v / q : NaN; }
  get open() { return this.pnlAt(this.k.close); }
  get net() { return this.real; }
  get value() { return this.s.capital + this.real + this.open; }
  private pnlAt(p: number) { let v = 0; for (const l of this.lots) v += l.dir * l.qty * (p - l.price) - l.fees; return v; }
  lotProfit(l: Lot | undefined) { return l ? l.dir * l.qty * (this.k.close - l.price) - l.fees : NaN; }
  private fee(q: number, p: number) { return this.s.feeType === 'percent' ? (q * p * this.s.fee) / 100 : this.s.feeType === 'contract' ? q * this.s.fee : this.s.fee; }
  private sizeFor(q: unknown, price: number) { if (!na(q)) return num(q); return this.s.qtyType === 'fixed' ? this.s.qty : this.s.qtyType === 'cash' ? this.s.qty / price : (this.value * this.s.qty) / 100 / price; }

  // ---- what a script asks for ----
  entry(id: string, dir: 1 | -1, qty: unknown, limit: number, stop: number, net: boolean, oca: string, ocaType: string, note: string) {
    const price = !na(limit) ? limit : !na(stop) ? stop : this.k.close, q = this.sizeFor(qty, price); if (!(q > 0) || !Number.isFinite(q)) return;
    this.orders.set(id, { id, dir, qty: q, limit, stop, entry: !net, armed: false, oca, ocaType, note });
  }
  exit(e: Exit) { if (na(e.limit) && na(e.stop) && na(e.profit) && na(e.loss) && na(e.trailPrice) && na(e.trailPoints)) { this.closers.push({ id: e.from, qty: e.qty, pct: e.pct, note: e.note || e.id }); return; } this.exits.set(`${e.id}\u0000${e.from}`, e); }
  close(id: string, qty: number, pct: number, note: string, now: boolean) { const c = { id, qty, pct, note: note || `Close ${id}`.trim() }; if (now) this.closeBy(c, this.k.close); else this.closers.push(c); }
  cancel(id: string | null) { if (id === null) { this.orders.clear(); this.exits.clear(); } else { this.orders.delete(id); for (const [k, e] of this.exits) if (e.id === id) this.exits.delete(k); } }

  // ---- fills ----
  private take(l: Lot, qty: number, price: number, id: string) {
    const q = Math.min(qty, l.qty); if (!(q > 0)) return; const inFee = (l.fees * q) / l.qty, out = this.fee(q, price), pnl = l.dir * q * (price - l.price) - inFee - out, value = q * l.price; this.fees += out; this.real += pnl;
    const best = l.dir > 0 ? Math.max(l.hi, price) : Math.min(l.lo, price), worst = l.dir > 0 ? Math.min(l.lo, price) : Math.max(l.hi, price);
    this.trades.push({ n: this.trades.length + 1, dir: l.dir > 0 ? 'long' : 'short', qty: q, entry: l.price, exit: price, entryAt: this.c[l.i]!.time, exitAt: this.k.time, entryBar: l.i, exitBar: this.at, entryId: l.note || l.id, exitId: id, pnl, pct: value ? (100 * pnl) / value : 0, cum: this.real, best: q * Math.abs(best - l.price), worst: q * Math.abs(worst - l.price), fees: inFee + out, open: false });
    this.fills.push({ i: this.at, price, qty: q, dir: l.dir > 0 ? -1 : 1, id, entry: false }); l.fees -= inFee; l.qty -= q; if (l.qty <= l.full * 1e-9) this.lots = this.lots.filter((x) => x !== l);
  }
  /** Closes this much, from the oldest lots, or only from the lots of one entry when the script asked for that rule. */
  private reduce(qty: number, price: number, id: string, from = '') { let left = qty; for (const l of [...this.lots]) { if (left <= 1e-12) break; if (from && this.s.any && l.id !== from) continue; const q = Math.min(left, l.qty); left -= q; this.take(l, q, price, id); } }
  private closeBy(c: Closer, price: number) { const mine = this.lots.filter((l) => !c.id || l.id === c.id), have = mine.reduce((a, l) => a + l.qty, 0); if (!have) return; const q = !na(c.qty) ? Math.min(c.qty, have) : have * (na(c.pct) ? 1 : c.pct / 100), p = this.slipped(price, mine[0]!.dir > 0 ? -1 : 1); this.reduce(q, p, c.note, c.id); if (!this.lots.length) this.exits.clear(); }
  private slipped(p: number, dir: number) { return p + dir * this.s.slip * this.s.mintick; }
  private put(o: Order, price: number) {
    const size = this.size; if (o.entry) {
      if (this.allow && o.dir !== this.allow) { if (size * o.dir < 0) this.reduce(Math.abs(size), price, o.note || o.id); return; }
      if (size * o.dir > 0 && this.lots.length >= Math.max(1, this.s.pyramiding)) return; if (size * o.dir < 0) { this.reduce(Math.abs(size), price, o.note || o.id); this.exits.clear(); }
    }
    let q = o.qty; if (!o.entry && size * o.dir < 0) { const cut = Math.min(q, Math.abs(size)); this.reduce(cut, price, o.note || o.id); q -= cut; } if (q <= 1e-12) return;
    const fees = this.fee(q, price); this.fees += fees; this.lots.push({ id: o.id, dir: o.dir, qty: q, full: q, price, i: this.at, fees, hi: price, lo: price, done: new Set(), trail: new Map(), note: o.note }); this.fills.push({ i: this.at, price, qty: q, dir: o.dir, id: o.note || o.id, entry: true });
    if (q * price > Math.max(this.value, 0) * 1.0001 * Math.max(1, this.s.pyramiding || 1) && this.s.qtyType !== 'fixed') this.notes.add('Some positions were larger than the account. A real broker would ask for margin.');
  }
  private oca(o: Order) { if (!o.oca) return; for (const [k, x] of this.orders) if (x.oca === o.oca && x !== o) { if (o.ocaType === 'reduce') { x.qty -= o.qty; if (x.qty <= 1e-12) this.orders.delete(k); } else if (o.ocaType === 'cancel') this.orders.delete(k); } }
  /** Where, on the way from p to q, a level fills: at p when it is already reached, at the level when the path crosses it. `up` means it waits for price to rise. */
  private static hit(level: number, up: boolean, p: number, q: number): number | null { if (na(level)) return null; if (up ? p >= level : p <= level) return p; if (up ? q >= level : q <= level) return level; return null; }

  /** The orders that were waiting, on this candle. */
  bar(i: number) {
    this.at = i; const k = (this.k = this.c[i]!); const cl = this.closers; this.closers = []; for (const c of cl) this.closeBy(c, k.open);
    for (const [id, o] of [...this.orders]) if (na(o.limit) && na(o.stop) && this.orders.has(id)) { this.orders.delete(id); this.put(o, this.slipped(k.open, o.dir)); this.oca(o); }
    const near = Math.abs(k.high - k.open) < Math.abs(k.open - k.low), path = near ? [k.open, k.high, k.low, k.close] : [k.open, k.low, k.high, k.close];
    if (this.orders.size || (this.exits.size && (this.lots.length || this.orders.size))) for (let s = 0; s < 3; s++) this.walk(path[s]!, path[s + 1]!);
    for (const l of this.lots) { if (l.i < i) { l.hi = Math.max(l.hi, k.high); l.lo = Math.min(l.lo, k.low); } else { l.hi = Math.max(l.hi, k.close); l.lo = Math.min(l.lo, k.close); } }
  }
  private walk(p0: number, q: number) {
    let p = p0; for (let guard = 0; guard < 200; guard++) {
      let best: { at: number; far: number; go: () => void } | null = null; const offer = (at: number | null, go: () => void) => { if (at === null) return; const far = Math.abs(at - p); if (!best || far < best.far) best = { at, far, go }; };
      for (const [id, o] of this.orders) {
        const buy = o.dir > 0; if (!na(o.stop) && !o.armed) { const at = Broker.hit(o.stop, buy, p, q); offer(at, () => { if (!na(o.limit)) { o.armed = true; return; } this.orders.delete(id); this.put(o, this.slipped(at!, o.dir)); this.oca(o); }); }
        else if (!na(o.limit)) { const at = Broker.hit(o.limit, !buy, p, q); offer(at, () => { this.orders.delete(id); this.put(o, at!); this.oca(o); }); }
      }
      for (const e of this.exits.values()) for (const l of this.lots) {
        if ((e.from && l.id !== e.from) || l.done.has(e.id)) continue; const long = l.dir > 0, tick = this.s.mintick, limit = !na(e.limit) ? e.limit : !na(e.profit) ? l.price + l.dir * e.profit * tick : NaN; let stop = !na(e.stop) ? e.stop : !na(e.loss) ? l.price - l.dir * e.loss * tick : NaN, trailing = false;
        const t = l.trail.get(e.id); if (t?.on) { const s = t.best - l.dir * num(e.trailOffset) * tick; if (na(stop) || (long ? s > stop : s < stop)) { stop = s; trailing = true; } }
        const go = (at: number, note: string) => () => { l.done.add(e.id); const want = !na(e.qty) ? e.qty : l.full * (na(e.pct) ? 1 : e.pct / 100); if (this.s.any || e.from) this.take(l, want, at, note); else this.reduce(Math.min(want, l.qty), at, note); if (!this.lots.length) this.exits.clear(); };
        const a = Broker.hit(limit, long, p, q); if (a !== null) offer(a, go(a, e.noteProfit || e.note || e.id)); const b = Broker.hit(stop, !long, p, q); if (b !== null) offer(b, go(this.slipped(b, -l.dir), (trailing ? e.noteTrail : e.noteLoss) || e.note || e.id));
      }
      if (!best) break; const hit = best as { at: number; go: () => void }; this.follow(p, hit.at); p = hit.at; hit.go();
    }
    this.follow(p, q);
  }
  /** Moves trailing stops along the way from p to q. */
  private follow(p: number, q: number) { for (const e of this.exits.values()) { if (na(e.trailPrice) && na(e.trailPoints)) continue; for (const l of this.lots) { if (e.from && l.id !== e.from) continue; let t = l.trail.get(e.id); if (!t) l.trail.set(e.id, (t = { on: false, best: NaN })); const start = !na(e.trailPrice) ? e.trailPrice : l.price + l.dir * e.trailPoints * this.s.mintick, far = l.dir > 0 ? Math.max(p, q) : Math.min(p, q); if (!t.on && (l.dir > 0 ? far >= start : far <= start)) { t.on = true; t.best = far; } else if (t.on) t.best = l.dir > 0 ? Math.max(t.best, far) : Math.min(t.best, far); } } }
  /** After the script has run on this candle. */
  end() {
    if (this.s.onClose) { const cl = this.closers; this.closers = []; for (const c of cl) this.closeBy(c, this.k.close); for (const [id, o] of [...this.orders]) if (na(o.limit) && na(o.stop)) { this.orders.delete(id); this.put(o, this.slipped(this.k.close, o.dir)); this.oca(o); } }
    if (!this.lots.length && !this.orders.size) this.exits.clear(); const v = this.value; this.equity.push(v); this.peak = Math.max(this.peak, v); this.dd = Math.max(this.dd, this.peak - v); this.ddPct = Math.max(this.ddPct, this.peak > 0 ? (100 * (this.peak - v)) / this.peak : 0); this.trough = Math.min(this.trough, v); this.runup = Math.max(this.runup, v - this.trough);
  }
  report(from: number, barMs: number): PineReport {
    const last = this.c[this.c.length - 1]!, side = (d: 'long' | 'short' | null): PineSide => { const t = this.trades.filter((x) => !d || x.dir === d), w = t.filter((x) => x.pnl > 0), l = t.filter((x) => x.pnl <= 0), add = (a: PineTrade[]) => a.reduce((s, x) => s + x.pnl, 0); return { trades: t.length, wins: w.length, net: add(t), gross: add(w), loss: Math.abs(add(l)), avg: t.length ? add(t) / t.length : 0, largestWin: Math.max(0, ...w.map((x) => x.pnl)), largestLoss: Math.abs(Math.min(0, ...l.map((x) => x.pnl))), bars: t.length ? t.reduce((s, x) => s + x.exitBar - x.entryBar, 0) / t.length : 0 }; };
    const all = side(null), cap = this.s.capital, first = this.c[from]?.open ?? last.close, hold = first ? (cap * (last.close - first)) / first : 0; const open: PineTrade[] = this.lots.map((l, j) => { const pnl = this.lotProfit(l); return { n: this.trades.length + j + 1, dir: l.dir > 0 ? 'long' : 'short', qty: l.qty, entry: l.price, exit: last.close, entryAt: this.c[l.i]!.time, exitAt: last.time, entryBar: l.i, exitBar: this.at, entryId: l.note || l.id, exitId: '', pnl, pct: (100 * pnl) / (l.qty * l.price), cum: this.real + pnl, best: l.qty * Math.abs((l.dir > 0 ? l.hi : l.lo) - l.price), worst: l.qty * Math.abs((l.dir > 0 ? l.lo : l.hi) - l.price), fees: l.fees, open: true }; });
    // Daily returns of the account, put on a year.
    const daily: number[] = []; let day = -1, prev = cap; this.equity.forEach((v, i) => { const d = Math.floor((this.c[i]!.time + barMs - 1) / 86_400_000), next = this.c[i + 1] ? Math.floor((this.c[i + 1]!.time + barMs - 1) / 86_400_000) : NaN; if (d !== day) day = d; if (next !== d) { if (prev > 0) daily.push(v / prev - 1); prev = v; } }); const m = daily.reduce((a, b) => a + b, 0) / (daily.length || 1), sd = Math.sqrt(daily.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, daily.length - 1));
    return { capital: cap, net: this.real, netPct: (100 * this.real) / cap, hold, holdPct: (100 * hold) / cap, factor: all.loss > 0 ? all.gross / all.loss : null, drawdown: this.dd, drawdownPct: this.ddPct, fees: this.fees, winRate: all.trades ? (100 * all.wins) / all.trades : 0, openPnl: this.open, sharpe: daily.length >= 20 && sd > 0 ? (m / sd) * Math.sqrt(365) : null, all, long: side('long'), short: side('short'), trades: [...this.trades, ...open], equity: this.equity, fills: this.fills, notes: [...this.notes] };
  }
}
