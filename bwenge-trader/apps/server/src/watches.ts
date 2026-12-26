import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';

export type WatchKind = 'above' | 'below' | 'close_above' | 'close_below';
export type WatchTf = 'M5' | 'M15' | 'H1';
export interface WatchRequest { kind: WatchKind; price: number; tf: WatchTf; note: string; hours: number; recheck: boolean }
export interface Watch extends WatchRequest { id: string; user: string; /** Where the alert is emailed: the signed-in Bwenge account's own address (never typed by the client). Empty for the owner password login, who uses the server's ALERT_EMAIL_TO. */ email?: string; symbol: string; createdAt: number; expiresAt: number; status: 'active' | 'fired' | 'expired' | 'cancelled'; firedAt?: number; firedPrice?: number }
export interface WatchInput { price: number | null; /** The last candle that has CLOSED on each timeframe. */ closed: Partial<Record<WatchTf, { time: number; close: number }>> }
export const KINDS: WatchKind[] = ['above', 'below', 'close_above', 'close_below'];
export const MAX_ACTIVE = 10, MAX_HOURS = 168;

export const describe = (w: Pick<Watch, 'kind' | 'price' | 'tf' | 'symbol'>) => `${w.symbol} ${w.kind === 'above' ? 'trades above' : w.kind === 'below' ? 'trades below' : w.kind === 'close_above' ? `closes above (${w.tf} candle)` : `closes below (${w.tf} candle)`} ${w.price}`;

/**
 * Levels the agent (or a person) asked to be told about. The server checks them on its own while you are away and sends the alert through the push and email
 * channels. A watch fires once. A close-based watch uses only candles that have closed, never the forming one.
 */
export class Watches {
  private list: Watch[] = [];
  constructor(private file: string, private now: () => number = Date.now) { try { if (existsSync(file)) { const j = JSON.parse(readFileSync(file, 'utf8')) as { watches?: Watch[] }; if (Array.isArray(j.watches)) this.list = j.watches.filter((w) => KINDS.includes(w.kind) && Number.isFinite(w.price)); } } catch { this.list = []; } }
  private save() { try { mkdirSync(dirname(this.file), { recursive: true }); const tmp = `${this.file}.tmp`; writeFileSync(tmp, JSON.stringify({ watches: this.list.slice(-300) })); renameSync(tmp, this.file); } catch { /* memory only */ } }
  /** Cleans a request from outside. Null if it makes no sense. */
  static clean(x: unknown): WatchRequest | null {
    const r = x as Partial<WatchRequest> | null; if (!r || !KINDS.includes(r.kind as WatchKind)) return null; const price = Number(r.price); if (!Number.isFinite(price) || price <= 0) return null;
    const tf: WatchTf = r.tf === 'M5' || r.tf === 'H1' ? r.tf : 'M15', hours = Math.max(1, Math.min(MAX_HOURS, Number(r.hours) || 24));
    return { kind: r.kind as WatchKind, price: Number(price.toFixed(price >= 1000 ? 2 : price >= 20 ? 3 : 5)), tf, note: String(r.note ?? '').replace(/\s+/g, ' ').trim().slice(0, 160), hours, recheck: r.recheck === true };
  }
  add(user: string, symbol: string, req: WatchRequest, email?: string): { ok: true; watch: Watch } | { ok: false; reason: string } {
    const t = this.now(); this.expire(t); const mine = this.list.filter((w) => w.user === user && w.status === 'active');
    if (mine.length >= MAX_ACTIVE) return { ok: false, reason: `You already have ${MAX_ACTIVE} active alerts. Cancel one first.` };
    if (mine.some((w) => w.symbol === symbol && w.kind === req.kind && w.price === req.price && w.tf === req.tf)) return { ok: false, reason: 'That alert already exists.' };
    const watch: Watch = { ...req, id: randomBytes(6).toString('hex'), user, ...(email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? { email: email.toLowerCase() } : {}), symbol, createdAt: t, expiresAt: t + req.hours * 3_600_000, status: 'active' }; this.list.push(watch); this.save(); return { ok: true, watch };
  }
  active(user?: string): Watch[] { this.expire(this.now()); return this.list.filter((w) => w.status === 'active' && (user === undefined || w.user === user)); }
  recent(user: string, n = 20): Watch[] { this.expire(this.now()); return this.list.filter((w) => w.user === user).slice(-n).reverse(); }
  cancel(user: string, id: string): boolean { const w = this.list.find((x) => x.id === id && x.user === user && x.status === 'active'); if (!w) return false; w.status = 'cancelled'; this.save(); return true; }
  symbols(): string[] { return [...new Set(this.active().map((w) => w.symbol))]; }
  tfsFor(symbol: string): WatchTf[] { return [...new Set(this.active().filter((w) => w.symbol === symbol && (w.kind === 'close_above' || w.kind === 'close_below')).map((w) => w.tf))]; }
  private expire(t: number) { let changed = false; for (const w of this.list) if (w.status === 'active' && t >= w.expiresAt) { w.status = 'expired'; changed = true; } if (changed) this.save(); }
  /** Marks and returns the watches that have been hit by this reading. A close counts only if that candle closed after the watch was made. */
  check(symbol: string, input: WatchInput): Watch[] {
    const t = this.now(), hit: Watch[] = []; this.expire(t);
    for (const w of this.list) {
      if (w.status !== 'active' || w.symbol !== symbol) continue; let price: number | null = null;
      if (w.kind === 'above' || w.kind === 'below') { const p = input.price; if (p !== null && (w.kind === 'above' ? p >= w.price : p <= w.price)) price = p; }
      else { const c = input.closed[w.tf]; if (c && c.time >= w.createdAt && (w.kind === 'close_above' ? c.close > w.price : c.close < w.price)) price = c.close; }
      if (price !== null) { w.status = 'fired'; w.firedAt = t; w.firedPrice = price; hit.push(w); }
    }
    if (hit.length) this.save(); return hit;
  }
}
