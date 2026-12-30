import type { BotDesk } from './broker.js';
import { readWhole, writeWhole } from './file.js';
import { RISK, accountOf, dayOf, examOf, leaks, paused, resultOf, room, sizeOf, weekOf, type Alike, type Idea, type Kept, type Mine, type Size } from './risk.js';

/**
 * The risk manager at work. Every idea of the AI that is followed on paper gets a size or a no, by the rules in risk.ts, and the same ideas are also
 * counted without the rules, each with the same small risk. So the owner sees what the rules are worth. It places no orders. When the bot's buy stops and sell
 * stops have passed on paper, the owner can put their real orders under the same rules (pending.ts asks `hold`).
 */
export type Fed = Idea & { end?: number; r?: number };
export interface RiskOptions {
  file: string; /** Every paper trade of the AI, open or closed. */ feed: () => Fed[]; /** Daily closes, oldest first. */ days: (symbol: string) => Array<{ time: number; close: number }> | undefined; /** Are they the same kind of market? For when prices are missing. */ kin: (a: string, b: string) => boolean;
  /** The bot's own real results. Never mixed with paper. */ real?: () => Array<Omit<Kept, 'id' | 'way' | 'percent' | 'why'> & { r: number; end: number }>; /** Names of the ways, for people. */ /** Are real orders under the rules, and since when? Kept with the bot's own settings: were they lost, the bot itself would be back on paper. */ switch: { get(): number | null; set(at: number | null): void }; name: (way: string) => string; market: (symbol: string) => string; now?: () => number; log?: (m: string) => void;
}
/** The one way that has a road to real money. */
export const STOPS = 'stops';
/** How much two markets moved together over the last 60 days. */
export function alikeBy(days: RiskOptions['days'], kin: RiskOptions['kin']): Alike {
  const moves = (s: string) => { const c = (days(s) ?? []).slice(-61), m = new Map<number, number>(); for (let i = 1; i < c.length; i++) if (c[i]!.close > 0 && c[i - 1]!.close > 0) m.set(dayOf(c[i]!.time), Math.log(c[i]!.close / c[i - 1]!.close)); return m; }, seen = new Map<string, Map<number, number>>(), of = (s: string) => { let v = seen.get(s); if (!v) seen.set(s, (v = moves(s))); return v; };
  return (a, b) => {
    if (a === b || a === '?' || b === '?') return 1; const A = of(a), B = of(b), d = [...A.keys()].filter((x) => B.has(x)); if (d.length < 20) return kin(a, b) ? 1 : 0;
    const x = d.map((k) => A.get(k)!), y = d.map((k) => B.get(k)!), m = (v: number[]) => v.reduce((p, q) => p + q, 0) / v.length, mx = m(x), my = m(y); let xy = 0, xx = 0, yy = 0; x.forEach((v, i) => { xy += (v - mx) * (y[i]! - my); xx += (v - mx) ** 2; yy += (y[i]! - my) ** 2; }); return xx && yy ? xy / Math.sqrt(xx * yy) : kin(a, b) ? 1 : 0;
  };
}

export function createRisk(o: RiskOptions) {
  const now = o.now ?? Date.now, log = o.log ?? (() => {}), had = readWhole<{ book: Kept[] }>(o.file, log); let book: Kept[] = had?.book ?? [];
  const save = () => { try { writeWhole(o.file, JSON.stringify({ book })); } catch (e) { log(`risk manager not saved: ${String(e)}`); } }, alike = () => alikeBy(o.days, o.kin), closed = (x: Kept) => x.end !== undefined && x.r !== undefined, ways = () => [...new Set(book.map((x) => x.way))];
  const exam = () => examOf(book.filter((x) => x.way === STOPS), now());
  return {
    /** Takes in what is new and what ended. Ideas are sized in the order they came, each with what was known then. */
    tick() {
      const fed = o.feed(), at = new Map(fed.map((x) => [x.id, x])), had1 = new Set(book.map((x) => x.id)); let moved = false;
      const next = book.flatMap((x): Kept[] => { if (closed(x)) return [x]; const f = at.get(x.id); if (!f) { moved = true; return []; } if (f.end !== undefined && f.r !== undefined) { moved = true; return [{ ...x, end: f.end, r: f.r }]; } return [x]; });
      const fresh = fed.filter((x) => !had1.has(x.id)).sort((a, b) => a.at - b.at), like = alike(); for (const x of fresh) { const s = sizeOf(next, x, like); next.push({ id: x.id, way: x.way, symbol: x.symbol, side: x.side, at: x.at, percent: s.percent, why: s.why, ...(x.end !== undefined && x.r !== undefined ? { end: x.end, r: x.r } : {}) }); moved = true; }
      if (moved) { book = next.slice(-8000); save(); }
    },
    /** Puts the bot's real orders under the rules. Only after the exam. Switching it off needs a yes as well: the old limits are wider. */
    real(want: boolean, confirm: boolean): string | null {
      if (want === (o.switch.get() !== null)) return null; if (!confirm) return 'Confirm this first.'; if (want && !exam().ok) return 'The bot’s stops have not passed on paper yet.'; o.switch.set(want ? now() : null); log(`risk manager: ${want ? 'holds' : 'no longer holds'} real orders`); return null;
    },
    /** Before a real order of the bot. Null: not switched on, so everything is as it was. When anything is not known, the answer is no. */
    hold(d: BotDesk, mine: Mine[], x: { symbol: string; sides: Array<'long' | 'short'>; percent: number }): Size | null {
      if (o.switch.get() === null) return null; const no = (why: string): Size => ({ percent: 0, why }), done = (o.real?.() ?? []).map((r, i): Kept => ({ ...r, id: `${i}`, way: STOPS, percent: 1, why: '' })).sort((a, b) => a.end! - b.end!); if (paused(done)) return no('The real trades lost over the latest ones, so they are paused.');
      const a = accountOf(d, mine, now()); if (typeof a === 'string') return no(a); if (!x.sides.length || !(x.percent > 0)) return no('No size.'); const like = alike(); return x.sides.map((side) => room(a, { symbol: x.symbol, side }, like, RISK, x.percent)).reduce((p, q) => (q.percent < p.percent ? q : p));
    },
    book: () => book, /** How much two markets moved together lately. Null when there are too few days. */ alike: (a: string, b: string): number | null => { const n = (s: string) => o.days(s)?.length ?? 0; return Math.min(n(a), n(b)) < 25 ? null : alike()(a, b); },
    /** What it decided about the paper trade that runs here, in one sentence. */
    told(symbol: string, ids?: string[]): string | null { const x = book.filter((y) => y.symbol === symbol && !closed(y) && (!ids || ids.includes(y.way))).at(-1); return !x ? null : x.percent ? `My risk rules give it ${x.percent}% of a paper account.${x.why ? ` ${x.why}` : ''}` : `My risk rules leave it out. ${x.why}`; },
    /** For the owner's desk. */
    view() {
      const t = now(), done = book.filter(closed), as = (v: Kept[], flat: boolean) => resultOf(v.map((x) => ({ end: x.end!, r: x.r!, percent: flat ? RISK.trade : x.percent }))), open = book.filter((x) => !closed(x) && x.percent > 0), sum = (f: (t: number) => number) => done.filter((x) => x.percent && f(x.end!) === f(t)).reduce((a, x) => a + x.percent * x.r!, 0);
      return {
        rules: RISK, with: as(done, false), without: as(done, true), open: open.length, risk: open.reduce((a, x) => a + x.percent, 0), today: sum(dayOf), week: sum(weekOf), days: done.length ? Math.max(1, dayOf(t) - dayOf(Math.min(...done.map((x) => x.at))) + 1) : 0,
        ways: ways().map((way) => { const v = done.filter((x) => x.way === way), all = as(v, true); return { way, name: o.name(way), n: all.n, r: all.r, sized: v.filter((x) => x.percent > 0).length, paused: paused(v) }; }).sort((a, b) => b.n - a.n),
        leaks: ways().flatMap((way) => leaks(done.filter((x) => x.way === way)).map((l) => ({ ...l, what: /^[A-Z0-9]+$/.test(l.what) ? o.market(l.what) : l.what, name: o.name(way) }))), latest: book.slice(-6).reverse().map((x) => ({ at: x.at, market: o.market(x.symbol), side: x.side, name: o.name(x.way), percent: x.percent, why: x.why })), real: { on: o.switch.get(), ...exam() },
      };
    },
  };
}
export type Risk = ReturnType<typeof createRisk>;
