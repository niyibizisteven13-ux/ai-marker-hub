import { channelOf, TF_MS, type Candle, type ChannelLevels, type Timeframe } from '@bwenge/engine';
import { SYMBOL_IDS, specOf } from '@bwenge/data';
import { FRAMES, type Decision, type Frame, type Thesis } from '@bwenge/core';
import { readWhole, writeWhole } from './file.js';
import { factsOf, framesFor, type Facts, type Reported } from './marketFacts.js';
import { choose, forChart, methodsFor, think, type Methods, type ThinkInput } from './thesis.js';

/** Collects what is known about a market, asks for the decision, keeps it for a minute, and writes down every time it changes its mind. */
const DAY = 86_400_000, MIN = 60_000, LEADERS = ['BTCUSD', 'XAUUSD', 'US500', 'US100', 'EURUSD', 'USOIL'];
export type Venue = NonNullable<ThinkInput['venue']>;
/** What Hyperliquid says about its open positions. Funding is paid every hour, so a year is 8,760 of them. */
export function venuesFrom(json: unknown): Map<string, Venue> {
  const out = new Map<string, Venue>(), [meta, ctx] = Array.isArray(json) ? (json as [{ universe?: Array<{ name?: string }> }, Array<Record<string, string>>]) : []; (meta?.universe ?? []).forEach((u, i) => { const c = ctx?.[i], funding = Number(c?.funding) * 24 * 365 * 100, held = Number(c?.openInterest) * Number(c?.markPx), traded = Number(c?.dayNtlVlm); if (u.name && [funding, held, traded].every(Number.isFinite)) out.set(u.name, { funding, held, traded }); });
  return out;
}
/** How closely two markets moved together over their last `n` shared days. Null when there are too few. */
export function tieOf(a: Candle[], b: Candle[], n: number): number | null {
  const by = new Map(b.map((c) => [Math.floor(c.time / DAY), c.close])), rows = a.flatMap((c) => { const d = by.get(Math.floor(c.time / DAY)); return d ? [[c.close, d] as const] : []; }).slice(-n - 1); if (rows.length < n * 0.6) return null;
  const x: number[] = [], y: number[] = []; for (let i = 1; i < rows.length; i++) { x.push(Math.log(rows[i]![0] / rows[i - 1]![0])); y.push(Math.log(rows[i]![1] / rows[i - 1]![1])); }
  const m = (v: number[]) => v.reduce((s, q) => s + q, 0) / v.length, mx = m(x), my = m(y); let xy = 0, xx = 0, yy = 0; x.forEach((v, i) => { xy += (v - mx) * (y[i]! - my); xx += (v - mx) ** 2; yy += (y[i]! - my) ** 2; }); return xx > 0 && yy > 0 ? xy / Math.sqrt(xx * yy) : null;
}
export interface Turn { at: number; symbol: string; decision: Decision; price: number | null; why: string }
export interface ThesisDeskOptions {
  file: string; methods: Methods; /** Candles, oldest first. Throws when the source does not answer. `later` waits behind what people asked for. */ candles: (symbol: string, tf: Timeframe, limit: number, later: boolean) => Promise<Candle[]>;
  price: (symbol: string) => number | null | undefined; open: (symbol: string) => boolean; /** The rest of the evidence, already at hand. */ around: (symbol: string) => Pick<ThinkInput, 'news' | 'fresh' | 'event' | 'calendar' | 'figures' | 'chances'>;
  /** How long a person waits for candles, in milliseconds. */ patience?: number; fetcher?: typeof fetch; /** A new candle began: the levels for the orders that wait and the trades that are open. */ onNew?: (symbol: string, l: ChannelLevels, frame: Frame) => void; /** The shorter candles that orders hang on now. */ follow?: () => Array<{ symbol: string; frame: Frame }>; now?: () => number; log?: (m: string) => void;
}
export function createThesisDesk(o: ThesisDeskOptions) {
  const now = o.now ?? Date.now, ask = o.fetcher ?? fetch, held = new Map<string, Record<Frame, Thesis>>(), going = new Map<string, Promise<Record<Frame, Thesis>>>(), bars = new Map<string, { at: number; c: Candle[] }>(), saved = readWhole<{ turns: Turn[] }>(o.file, o.log ?? (() => {}));
  let turns: Turn[] = saved?.turns ?? [], venue: { at: number; all: Map<string, Venue> } | null = null, venueGoing: Promise<void> | null = null, busy = false;
  const venues = async () => { if (venue && now() - venue.at < 5 * MIN) return venue.all; await (venueGoing ??= (async () => { const get = async (body: object) => { const r = await ask('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) }); return r.ok ? venuesFrom(await r.json()) : new Map<string, Venue>(); }, [a, b] = await Promise.all([get({ type: 'metaAndAssetCtxs' }), get({ type: 'metaAndAssetCtxs', dex: 'xyz' })]); if (a.size || b.size) venue = { at: now(), all: new Map([...a, ...b]) }; })().catch(() => { /* said as missing */ }).finally(() => { venueGoing = null; })); return venue && now() - venue.at < 30 * MIN ? venue.all : null; };
  /** Closed candles do not change, so each is fetched once until the next one closes. A minute after the close, the source has it. */
  const candles = async (id: string, tf: Timeframe, limit: number, later: boolean) => { const k = `${id}|${tf}`, step = TF_MS[tf], h = bars.get(k), slot = (t: number) => Math.floor((t - MIN) / step); if (h && slot(h.at) === slot(now())) return h.c; const c = await o.candles(id, tf, limit, later); if (c.length) bars.set(k, { at: now(), c }); return c; };
  /** Another market is never worth a long wait: without it, the answer says so. */
  const lead = (id: string, later: boolean) => Promise.race([candles(id, 'D1', 400, later).catch(() => bars.get(`${id}|D1`)?.c ?? []), new Promise<Candle[]>((ok) => { const t = setTimeout(() => ok(bars.get(`${id}|D1`)?.c ?? []), later ? 60_000 : 4_000); (t as { unref?: () => void }).unref?.(); })]);
  const make = async (symbol: string, later: boolean): Promise<Record<Frame, Thesis>> => {
    let problem: string | undefined; const sets: ThinkInput['sets'] = {}, sp = specOf(symbol), get = async (tf: Timeframe, n: number) => { try { sets[tf] = await candles(symbol, tf, n, later); } catch { problem = 'The prices do not load right now'; } };
    const others = LEADERS.filter((x) => x !== symbol), [v, ...lines] = await Promise.all([venues(), ...others.map((x) => lead(x, later)), get('D1', 400), get('H4', 300), get('H1', 300), get('M15', 300)]) as [Map<string, Venue> | null, ...Array<Candle[] | undefined>];
    const t = now(), open = o.open(symbol), m = sets.M15?.at(-1), price = o.price(symbol) ?? m?.close ?? null; if (!problem && open && (!m || t - m.time > 60 * MIN)) problem = 'The newest price is too old'; const d1 = (sets.D1 ?? []).filter((c) => c.time + DAY <= t);
    const related = others.flatMap((x, k) => { const c = (lines[k] ?? []).filter((q) => q.time + DAY <= t), near = tieOf(d1, c, 30), far = tieOf(d1, c, 90); return near === null || far === null ? [] : [{ name: specOf(x).name, near, far }]; });
    const all = { symbol, now: t, price, open, ...(problem ? { problem } : {}), sets, methods: o.methods, venue: v?.get(sp.vendor.hyperliquid ?? '') ?? v?.get(`xyz:${sp.vendor.hyperliquid}`) ?? null, related, ...o.around(symbol) }; return Object.fromEntries(FRAMES.map((frame) => [frame, think({ ...all, frame })])) as Record<Frame, Thesis>;
  };
  const note = (t: Thesis) => { const was = turns.filter((x) => x.symbol === t.symbol).at(-1); if (was && was.decision === t.decision && (t.decision !== 'none' || was.why === t.why)) return; turns = [...turns, { at: t.at, symbol: t.symbol, decision: t.decision, price: t.price, why: t.why }].slice(-1000); try { writeWhole(o.file, JSON.stringify({ turns })); } catch (e) { o.log?.(`decisions not saved: ${String(e)}`); } };
  const all = (symbol: string, later = false): Promise<Record<Frame, Thesis>> => { const h = held.get(symbol); if (h && now() - h.D1.at < MIN) return Promise.resolve(h); let g = going.get(symbol); if (!g) { g = make(symbol, later).then((t) => { held.set(symbol, t); note(choose(t)); return t; }).finally(() => going.delete(symbol)); going.set(symbol, g); } return g; }, get = async (symbol: string, later = false, frame?: Frame) => { const a = await all(symbol, later); return frame ? a[frame] : choose(a); }, kept = (symbol: string) => { const h = held.get(symbol); return h ? choose(h) : null; };
  /** The markets a method may trade. */
  const traded = SYMBOL_IDS.filter((s) => methodsFor(s, o.methods).some((m) => m.status === 'trial'));
  const levels = async (symbol: string, frame: Frame) => { const step = TF_MS[frame], c = (await candles(symbol, frame, frame === 'D1' ? 400 : 300, false)).filter((x) => x.time + step <= now()); return c.length && now() - (c.at(-1)!.time + step) < step ? channelOf(c) : null; }, renew = async (s: string, frame: Frame) => { const l = await levels(s, frame); if (l) o.onNew?.(s, l, frame); };
  /** The facts for an answer: see marketFacts.ts. The same candles as the decision, and only those that were closed when they were fetched. */
  const facts = async (symbol: string, chart: Timeframe, x: { source: string; cause?: Reported | null; with?: string | null }, mine: (t: Thesis) => Thesis = (t) => t): Promise<{ facts: Facts; thesis: Thesis | null }> => {
    /* A person is waiting. What does not come in time is told as such, and goes on loading for the next question. */ const soon = <T>(p: Promise<T>, other: () => T): Promise<T> => { let t: ReturnType<typeof setTimeout>; return Promise.race([p.catch(other), new Promise<T>((ok) => { t = setTimeout(() => ok(other()), o.patience ?? 4_000); })]).finally(() => clearTimeout(t)); };
    const need = framesFor(chart), shut = async (tf: Timeframe) => { const c = await soon(candles(symbol, tf, tf === 'D1' ? 400 : 300, false), () => bars.get(`${symbol}|${tf}`)?.c ?? []), at = bars.get(`${symbol}|${tf}`)?.at ?? now(); return c.filter((y) => y.time + TF_MS[tf] <= at); };
    const [a, ...got] = await Promise.all([soon<Record<Frame, Thesis> | null>(all(symbol), () => null), ...need.map(shut)]), sets = Object.fromEntries(need.map((tf, i) => [tf, got[i]!])) as Partial<Record<Timeframe, Candle[]>>, t = now(), tick = o.price(symbol), last = need.flatMap((tf) => { const c = sets[tf]?.at(-1); return c ? [{ at: c.time + TF_MS[tf], price: c.close }] : []; }).sort((p, q) => q.at - p.at)[0];
    const thesis = a && mine(forChart(a, chart));
    return { thesis, facts: factsOf({ symbol, now: t, open: o.open(symbol), price: tick ?? last?.price ?? null, priceAt: tick ? t : last?.at ?? null, sets, chart, source: x.source, loading: !thesis, tested: thesis && { decision: thesis.decision, frame: thesis.frame, why: thesis.why, legs: thesis.legs, passed: thesis.methods.some((m) => m.status === 'trial') }, cause: x.cause ?? null, with: x.with ?? null }) };
  };
  return {
    facts, get, all, traded, held: kept, turns: (symbol?: string, n = 20) => turns.filter((x) => !symbol || x.symbol === symbol).slice(-n).reverse(),
    /** Every market in one line: the decision where there is one, and why not where no method passed. */
    board: () => SYMBOL_IDS.map((s) => { const t = kept(s), sp = specOf(s), can = traded.includes(s); return { symbol: s, name: sp.name, group: sp.group, tested: can, decision: t?.decision ?? null, legs: t?.legs ?? [], frame: t?.frame ?? null, price: t?.price ?? null, at: t?.at ?? null }; }),
    /** Looks at every market, one after the other: first those a method may trade. */
    async round(/** Called when those are done, before the rest. */ ready?: () => Promise<void>) { if (busy) return; busy = true; try { for (const f of o.follow?.() ?? []) if (f.frame !== 'D1') await renew(f.symbol, f.frame).catch((e: Error) => o.log?.(`levels ${f.symbol}: ${e.message}`)); for (const s of [...traded, null, ...SYMBOL_IDS.filter((x) => !traded.includes(x))]) try { if (s === null) { await ready?.(); continue; } if (traded.includes(s)) await renew(s, 'D1'); /* few and light, and orders hang on them: these do not wait behind the bulk loading */ await get(s, !traded.includes(s)); } catch (e) { o.log?.(`decision ${s ?? 'orders'}: ${(e as Error).message}`); } } finally { busy = false; } },
  };
}
export type ThesisDesk = ReturnType<typeof createThesisDesk>;
