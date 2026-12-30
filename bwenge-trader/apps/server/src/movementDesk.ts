import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import type { Candle, Timeframe } from '@bwenge/engine';
import { readWhole, writeWhole } from './file.js';
import { DAY, HOUR, MOVE, WAY, barsOf, forecast, gridOf, soundModel, type Bars, type Forecast, type Lesson, type MovementModel } from './movement.js';

/** One sure call, followed on paper for 12 hours. */
export interface MoveCall { id: string; symbol: string; side: 'up' | 'down'; at: number; price: number; /** Set when its time is over. */ end?: number; exit?: number; /** Won after costs, as a part of the price. */ won?: number }
/** How far it said a coin would go, written down once a day and checked a day later. */
interface Size { symbol: string; at: number; far: number; past: number; real?: number }
interface Saved { calls: MoveCall[]; sizes: Size[]; tried: number; better: number; model?: MovementModel }
export interface MovementOpts { file: string; model: MovementModel; coins: string[]; /** Finished candles, oldest first. Throws when the source does not answer. */ candles: (symbol: string, tf: Timeframe, limit: number) => Promise<Candle[]>; name: (symbol: string) => string; price: (symbol: string, n: number) => string; /** The weekly lesson, away from the site's own thread. */ study: (all: Record<string, Bars>, old: MovementModel, now: number) => Promise<Lesson | null>; onLearn?: (l: Lesson) => void; log?: (m: string) => void; now?: () => number }
const KEEP = 4000, pc = (n: number) => `${(n * 100).toFixed(1)}%`, mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0), dayOf = (t: number) => Math.floor(t / DAY);
/** A record is judged by days, not by calls: coins move together, so ten calls on one day are close to one. */
export const DAYS_TO_JUDGE = 30;

/** Runs the movement specialist live: a forecast for every coin each hour, a paper call when it is sure, and a lesson each week. It has no way to place an order. */
export function createMovement(o: MovementOpts) {
  const now = o.now ?? Date.now, log = o.log ?? (() => {}), had = readWhole<Saved>(o.file, log), s: Saved = { calls: had?.calls ?? [], sizes: had?.sizes ?? [], tried: had?.tried ?? 0, better: had?.better ?? 0 };
  let model = o.model, views = new Map<string, Forecast>(), hour = -1, busy = false, learning: Promise<void> | null = null; if (soundModel(had?.model) && had.model.trainedAt > o.model.trainedAt) { model = had.model; s.model = model; } else s.better = 0;
  const save = () => { s.calls = s.calls.slice(-KEEP); s.sizes = s.sizes.slice(-KEEP); writeWhole(o.file, JSON.stringify(s)); };
  const open = (sym: string) => s.calls.find((c) => c.symbol === sym && c.end === undefined);
  /** Ends what is 12 hours old at the close of that hour, also what ended while the server was down. */
  const settle = (sym: string, c: Candle[]) => {
    const at = (t: number) => c.find((x) => x.time + HOUR >= t);
    for (const k of s.calls) if (k.symbol === sym && k.end === undefined) { const x = at(k.at + WAY * HOUR); if (x) { k.end = x.time + HOUR; k.exit = x.close; k.won = (k.side === 'up' ? 1 : -1) * Math.log(x.close / k.price) - MOVE.cost; } }
    for (const z of s.sizes) if (z.symbol === sym && z.real === undefined && c.at(-1)!.time + HOUR >= z.at + DAY) { let q = 0, n = 0; for (let i = 1; i < c.length; i++) if (c[i]!.time >= z.at && c[i]!.time < z.at + DAY) { q += Math.log(c[i]!.close / c[i - 1]!.close) ** 2; n++; } z.real = n >= 20 ? Math.sqrt(q) : -1; }
    s.sizes = s.sizes.filter((z) => z.real !== -1);
  };
  const look = async () => {
    const h = Math.floor(now() / HOUR), all: Record<string, Bars> = {}, got = new Map<string, Candle[]>();
    await Promise.all(o.coins.map(async (sym) => { try { const c = await o.candles(sym, 'H1', 900); if (c.length && c.at(-1)!.time === (h - 1) * HOUR) { all[sym] = barsOf(c); got.set(sym, c); } } catch { /* it is asked again next time */ } }));
    // The whole market is part of what it reads, so it does not guess from half of it.
    if (!all.BTCUSD || got.size < o.coins.length * 0.7) { log(`movement: ${got.size} of ${o.coins.length} coins answered, trying again`); return; }
    const g = gridOf(all), next = new Map<string, Forecast>(); for (const [sym, c] of got) { settle(sym, c); const f = forecast(model, g, sym); if (f) next.set(sym, f); } views = next; hour = h;
    for (const [sym, f] of next) {
      if (dayOf(f.at) !== dayOf(s.sizes.filter((z) => z.symbol === sym).at(-1)?.at ?? 0)) s.sizes.push({ symbol: sym, at: f.at, far: f.far, past: f.past });
      if (!f.side || open(sym)) continue; let p: Candle | undefined; try { p = (await o.candles(sym, 'M1', 2)).at(-1); } catch { continue; } // taken at the price of this minute, never at one that has passed
      if (p && now() - p.time < 5 * 60_000) { const at = now(); s.calls.push({ id: `${sym}-${at}`, symbol: sym, side: f.side, at, price: p.close }); }
    }
    save();
  };
  const learn = async () => {
    const t = now(), all: Record<string, Bars> = {}; try { for (const sym of o.coins) all[sym] = barsOf(await o.candles(sym, 'H1', MOVE.hours)); } catch { log('movement: could not learn this time, trying again'); return; }
    if (!all.BTCUSD?.length) return; s.tried = t; let l: Lesson | null = null; try { l = await o.study(all, model, t); } catch (e) { log(`movement: the lesson stopped, ${(e as Error).message}`); } if (l?.model && soundModel(l.model)) { model = s.model = l.model; s.better++; } save(); if (l) { log(`movement: studied ${l.n} moments, ${l.model ? 'better, kept' : 'not better, stays as it was'}`); o.onLearn?.(l); }
  };
  const record = () => {
    const done = s.calls.filter((c) => c.won !== undefined), byDay = new Map<number, number[]>(); for (const c of done) byDay.set(dayOf(c.at), [...(byDay.get(dayOf(c.at)) ?? []), c.won!]); const z = s.sizes.filter((x) => x.real !== undefined && x.real > 0), off = (k: 'far' | 'past') => mean(z.map((x) => Math.abs(Math.log(x[k] / x.real!))));
    return { coins: views.size, open: s.calls.length - done.length, calls: done.length, days: byDay.size, need: DAYS_TO_JUDGE, right: done.length ? done.filter((c) => c.won! + MOVE.cost > 0).length / done.length : null, day: byDay.size ? mean([...byDay.values()].map(mean)) : null, sizes: { n: z.length, own: z.length ? off('far') : null, plain: z.length ? off('past') : null }, past: model.past ?? null,
      now: [...views].map(([symbol, f]) => ({ symbol, name: o.name(symbol), far: f.far, past: f.past, side: f.side })).sort((a, b) => b.far - a.far) };
  };
  return {
    /** Called often; looks once an hour, a minute after the candles close, and studies once a week. */
    async tick(): Promise<void> {
      if (busy) return; busy = true; try { if (Math.floor(now() / HOUR) !== hour && now() % HOUR >= 60_000) await look(); if (!learning && now() - Math.max(s.tried, model.trainedAt) > MOVE.every * DAY) learning = learn().finally(() => { learning = null; }); } catch (e) { log(`movement: ${(e as Error).message}`); } finally { busy = false; }
    },
    /** Until the lesson that is running has ended. */
    rest: () => learning ?? Promise.resolve(), record, calls: () => s.calls,
    info: () => ({ n: model.samples, at: s.tried || model.trainedAt, score: model.past?.far ?? null, base: model.past?.plain ?? 0, better: s.better }),
    /** What the AI may say about a coin. Null when the last look is more than two hours old. */
    told(sym: string): string | null {
      const f = views.get(sym); if (!f || now() - f.at > 2 * HOUR) return null; const name = o.name(sym), r = record(), k = open(sym), ratio = f.far / f.past, how = ratio > 1.15 ? 'more than' : ratio < 0.87 ? 'less than' : 'about as much as';
      const size = `In the next 24 hours ${name} may move about ${pc(f.far)}, ${how} in the last day (${pc(f.past)}). About 7 days in 10 end within that.`;
      const live = r.days >= DAYS_TO_JUDGE ? `On paper it was right ${Math.round(r.right! * 100)}% of the time over ${r.days} days, ${r.day! >= 0 ? 'winning' : 'losing'} ${pc(Math.abs(r.day!))} a day after costs.` : `It is on paper only and not proven${model.past ? `: right ${Math.round(model.past.right * 100)}% of the time in tests` : ''}.`;
      return `${size} ${f.side ? `It leans ${f.side} for the next 12 hours. ${live}` : 'It is not sure of the direction, so it gives none.'}${k && k.side !== f.side ? ` It still follows a paper call ${k.side} from ${o.price(sym, k.price)}.` : ''}`;
    },
  };
}
export type Movement = ReturnType<typeof createMovement>;
export function readMovement(file: string): MovementModel | null { try { const m = JSON.parse(readFileSync(file, 'utf8')) as MovementModel; return soundModel(m) ? m : null; } catch { return null; } }
/** One lesson in a thread of its own. */
export const studyApart = (workerFile: string) => (all: Record<string, Bars>, old: MovementModel, now: number) => new Promise<Lesson | null>((ok, no) => { const w = new Worker(workerFile, { workerData: { all, old, now }, resourceLimits: { maxOldGenerationSizeMb: 1024 } }); w.once('message', (m) => { ok(m as Lesson | null); void w.terminate(); }); w.once('error', no); w.once('exit', (c) => no(new Error(`it ended early (${c})`))); });
