import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { SYMBOL_IDS, specOf } from '@bwenge/data';
import type { Candle, Timeframe } from '@bwenge/engine';
import { DAY, IMPROVE, RULES, daysOf, equityOf, holdOf, judgeMoves, newTrendBook, rebalance, rowsOf, stopOut, viewOf, type MoveLesson, type MoveModel, type TrendBook, type View } from './trend.js';

const QUARTER = 900_000, r2 = (n: number) => Math.round(n * 100) / 100;
export interface TrendOpts { file: string; model: MoveModel; /** Closed candles, oldest first. Throws when the source does not answer. */ candles: (symbol: string, tf: Timeframe, limit: number) => Promise<Candle[]>; on: () => boolean; note?: (symbol: string, text: string) => void; log?: (m: string) => void; now?: () => number; coins?: string[]; /** 4-hour candles each coin is taught with, about five years. */ years?: number; /** It has just studied, and this is what came of it. */ onLearn?: (l: MoveLesson, days: number) => void }
/** Runs the trend brain live: one decision a day at real prices, and its emergency stops every 15 minutes. Paper money in its own file. */
export class TrendDesk {
  private book: TrendBook; private views: Record<string, View> = {}; private prices: Record<string, { p: number; at: number }> = {}; private slot = -1; private checked = 0; private busy = false; private model: MoveModel; /** When it last tried to improve, and how often it did. */ private tried = 0; private better = 0; readonly coins: string[];
  constructor(private o: TrendOpts) {
    this.coins = o.coins ?? SYMBOL_IDS.filter((s) => specOf(s).group === 'crypto'); this.book = newTrendBook(10_000, this.now()); this.checked = this.now(); this.model = o.model;
    if (existsSync(o.file)) try { const j = JSON.parse(readFileSync(o.file, 'utf8')) as { book: TrendBook; views?: Record<string, View>; checked?: number; model?: MoveModel; tried?: number; better?: number }; if (Number.isFinite(j.book?.cash) && j.book.held) { this.book = { ...this.book, ...j.book }; this.views = j.views ?? {}; this.checked = j.checked ?? this.checked; this.tried = j.tried ?? 0; if (j.model && good(j.model) && j.model.trainedAt > o.model.trainedAt) { this.model = j.model; this.better = j.better ?? 0; } } } catch { renameSync(o.file, `${o.file}.broken-${this.now()}`); o.log?.('trend brain: its book could not be read and was put aside'); }
  }
  private now() { return (this.o.now ?? Date.now)(); }
  /** The last price, while it is less than an hour old. */
  private price = (s: string) => { const x = this.prices[s]; return x && this.now() - x.at < 3_600_000 ? x.p : null; };
  private save() { const tmp = `${this.o.file}.tmp`; writeFileSync(tmp, JSON.stringify({ book: this.book, views: this.views, checked: this.checked, tried: this.tried, ...(this.better ? { model: this.model, better: this.better } : {}) }), { mode: 0o600 }); renameSync(tmp, this.o.file); }
  async tick(): Promise<void> {
    const now = this.now(), slot = Math.floor(now / QUARTER), on = this.o.on(); if (this.busy || slot === this.slot || (!on && !Object.keys(this.book.held).length)) return; this.busy = true;
    try { this.slot = slot; await this.guard(now); if (on) { await this.decide(now); await this.learn(now); } this.save(); } catch (e) { this.o.log?.(`trend brain: ${(e as Error).message}`); } finally { this.busy = false; }
  }
  /** Fresh prices, and the stops: every candle since the last look counts, also those from while the server was down. */
  private async guard(now: number) {
    const since = this.checked, need = Math.min(1000, Math.max(3, Math.ceil((now - since) / QUARTER) + 2)); let missed = false;
    await Promise.all(this.coins.map(async (s) => {
      let c: Candle[]; try { c = await this.o.candles(s, 'M15', need); } catch { missed ||= !!this.book.held[s]; return; } const last = c[c.length - 1]; if (!last) return; this.prices[s] = { p: last.close, at: last.time + QUARTER };
      for (const x of c) { const h = this.book.held[s]; if (!h) break; if (x.time + QUARTER <= Math.max(since, h.since)) continue; const long = h.units > 0, part = x.time < h.since; // bought during this candle: only its close is surely after that
        if (long ? (part ? x.close : x.low) > h.stop : (part ? x.close : x.high) < h.stop) continue; const d = stopOut(this.book, s, part ? x.close : long ? Math.min(x.open, h.stop) : Math.max(x.open, h.stop), x.time + QUARTER); if (d) this.o.note?.(s, `trend: emergency stop at ${+d.exit.toPrecision(6)}, ${d.pnl < 0 ? '-' : '+'}$${Math.abs(r2(d.pnl))}. Out until the trend has turned.`); }
    })); if (!missed) this.checked = now;
  }
  /** Once a week it learns from the newest years again, and keeps the result only when it is better on weeks the new one never saw. One coin at a time, in the background. */
  private async learn(now: number) {
    if (now - this.tried < IMPROVE.every * DAY) return; const rows = []; for (const s of this.coins) try { rows.push(...rowsOf(daysOf(await this.o.candles(s, 'H4', this.o.years ?? 11_000)))); } catch { this.o.log?.('trend brain: could not learn this time, trying again'); return; }
    this.tried = now; const l = judgeMoves(this.model.w, rows), w = l?.w; if (w) { this.model = { ...this.model, w, trainedAt: now, samples: rows.length }; this.better++; } this.o.log?.(`trend brain: learned from ${rows.length} past days, ${w ? 'better, kept' : 'not better, stays as it was'}`); if (l) this.o.onLearn?.(l, rows.length);
  }
  private async decide(now: number) {
    const day = Math.floor(now / DAY) - 1; if (day <= this.book.last) return; let failed = 0; const views: Record<string, View> = {};
    await Promise.all(this.coins.map(async (s) => { try { const d = daysOf(await this.o.candles(s, 'H4', RULES.history)); if (d[d.length - 1]?.day !== day) return; const v = viewOf(this.model, d); if (v) views[s] = v; } catch { failed++; } }));
    const n = Object.keys(views).length; if (!n || (failed && now % DAY < 7_200_000) || failed > this.coins.length / 3) { this.o.log?.(`trend brain: ${failed} of ${this.coins.length} coins did not answer, trying again`); return; }
    const said = rebalance(this.book, day, views, this.price, now, n); if (this.book.last !== day) { this.o.log?.('trend brain: a price is missing, trying again'); return; }
    this.views = views; this.o.note?.('BTCUSD', `trend: ${said.length ? said.join(', ') : 'no change'}. Holds ${Object.keys(this.book.held).length} of ${n} coins.`);
  }
  /** What people see. The money is null while a price is missing: never a guess. */
  status() {
    const b = this.book, eq = equityOf(b, this.price), hold = holdOf(b, this.price);
    return { on: this.o.on(), start: b.start, since: b.since, equity: eq === null ? null : r2(eq), hold: hold === null ? null : r2(hold), fees: r2(b.fees), days: b.curve.length, curve: b.curve.slice(-400), trades: b.done.length, won: b.done.filter((d) => d.pnl > 0).length,
      coins: this.coins.flatMap((s) => { const v = this.views[s], h = b.held[s], p = this.price(s); return v || h ? [{ symbol: s, vote: v?.vote ?? 0, week: v ? Math.round(v.week * 1000) / 1000 : null, ...(h ? { value: p === null ? null : r2(h.units * p), pnl: p === null ? null : r2(h.units * (p - h.entry)), entry: h.entry, stop: h.stop } : {}) }] : []; }), model: { score: this.model.score, plain: this.model.plain, samples: this.model.samples, trainedAt: this.model.trainedAt, tried: this.tried, better: this.better } };
  }
}
const good = (m: MoveModel) => Array.isArray(m?.w) && m.w.length === 5 && m.w.every(Number.isFinite);
export function readMoves(file: string): MoveModel | null { try { const m = JSON.parse(readFileSync(file, 'utf8')) as MoveModel; return good(m) ? m : null; } catch { return null; } }
