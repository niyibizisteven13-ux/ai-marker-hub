import { checklist, technicalRead, TF_MS, type Candle, type CandleSet, type Trend } from '@bwenge/engine';
import { specOf } from '@bwenge/data';
import { readWhole, writeWhole } from './file.js';
import type { Told } from './newsMind.js';

/**
 * The AI's own watch. It looks at every market all day, chooses its own side, writes down what changed, and takes each side on paper to see whether it was right.
 * When a person asks, the answer is already there. Nothing here places an order, not even on a demo account: these are notes with a result.
 */
export type Side = 'long' | 'short' | 'wait';
/** Strong: week, day and 4 hours agree. Weak: only the day and the 4 hours do. On six years of gold and Bitcoin only the strong side earned after costs, and not for certain. */
export type Strength = 'strong' | 'weak';
export interface Call { symbol: string; side: 'long' | 'short'; strength: Strength; at: number; entry: number; stop: number; target: number; /** What one trade cost, as a part of the risk. */ cost: number; /** How far the candles were looked at. */ seen: number; end?: number; /** The result for each 1 at risk, costs in. */ r?: number }
export interface Note { at: number; text: string }
export interface View {
  symbol: string; at: number; price: number; side: Side; strength: Strength | null; /** When it took this side. */ since: number; trends: Partial<Record<'W1' | 'D1' | 'H4' | 'H1' | 'M15', Trend>>; /** The last break of the hour chart. */ broke: string | null;
  have: number; of: number; missing: string[]; support: number | null; resistance: number | null; rsi: number | null; notes: Note[];
}
export interface StandingOptions {
  file: string; ids: () => string[]; sets: (symbol: string) => CandleSet | undefined; /** Daily candles for the week and the day: the board keeps too few of them. */ days: (symbol: string) => Promise<Candle[]>;
  open: (symbol: string) => boolean; /** Big news that is moving this market now. */ news?: (symbol: string) => string | null; now?: () => number; log?: (m: string) => void;
}
const HOUR = 3_600_000, DAY = 24 * HOUR, HOLD = 5 * DAY, AGAIN = 6 * HOUR, NOTES = 14, STOP = 1.5, PAYS = 2, /** Closed calls before a record says anything. */ ENOUGH = 30;
const WORD = { up: 'up', down: 'down', range: 'sideways' } as const, NAME = { W1: 'week', D1: 'day', H4: '4 hours', H1: 'hour', M15: '15 minutes' } as const, FRAMES = ['W1', 'D1', 'H4', 'H1', 'M15'] as const;
const when = (t: number) => `${new Date(t).toISOString().slice(5, 16).replace('T', ' ')} UTC`, list = (a: string[]) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0] ?? '');

/** Its own choice of side, from the big charts down. */
export function chooseSide(t: View['trends']): { side: Side; strength: Strength | null } {
  const d = t.D1, side = d === 'up' ? 'long' : d === 'down' ? 'short' : null; if (!side || t.H4 !== d) return { side: 'wait', strength: null };
  return { side, strength: t.W1 === d ? 'strong' : 'weak' };
}
/** Follows a call through the candles after it. The stop counts first when a candle touches both. */
export function follow(c: Call, bars: Candle[], step: number, now: number): Call {
  if (c.end) return c; const s = c.side === 'long' ? 1 : -1, risk = Math.abs(c.entry - c.stop), done = (end: number, r: number): Call => ({ ...c, seen: end, end, r: Math.round((r - c.cost) * 1000) / 1000 }); let seen = c.seen;
  for (const b of bars) { if (b.time < seen || b.time + step > now) continue; seen = b.time + step; if (s > 0 ? b.low <= c.stop : b.high >= c.stop) return done(seen, s > 0 ? Math.min(-1, (b.open - c.entry) / risk) : Math.min(-1, (c.entry - b.open) / risk)); if (s > 0 ? b.high >= c.target : b.low <= c.target) return done(seen, PAYS); if (seen - c.at >= HOLD) return done(seen, (s * (b.close - c.entry)) / risk); }
  return { ...c, seen };
}
export interface Record1 { n: number; won: number; r: number }
export const recordOf = (calls: Call[]): Record1 => { const d = calls.filter((c) => c.r !== undefined); return { n: d.length, won: d.filter((c) => c.r! > 0).length, r: d.length ? d.reduce((a, c) => a + c.r!, 0) / d.length : 0 }; };

export function createStanding(o: StandingOptions) {
  interface Saved { views: Record<string, View>; calls: Call[] } const now = o.now ?? Date.now, log = o.log ?? (() => {}), had = readWhole<Saved>(o.file, log), views = new Map<string, View>(Object.entries(had?.views ?? {})), days = new Map<string, { at: number; c: Candle[] }>(); let calls: Call[] = had?.calls ?? [], busy = false, first = false;
  const save = () => { try { writeWhole(o.file, JSON.stringify({ views: Object.fromEntries(views), calls })); } catch (e) { log(`standing watch not saved: ${String(e)}`); } };
  const f = (sym: string, n: number) => n.toFixed(specOf(sym).decimals), openCall = (sym: string) => calls.find((c) => c.symbol === sym && !c.end);
  /** The board's candles, with enough days for the day and the week. */
  const full = (sym: string, sets: CandleSet): CandleSet => { const d = days.get(sym)?.c, own = sets.D1 ?? [], from = own[0]?.time; if (!d || d.length <= own.length) return sets; /* older days from the store, the newer ones from the board, which is current; its first day may be cut */ return { ...sets, D1: from === undefined ? d : [...d.filter((c) => c.time <= from), ...own.filter((c) => c.time > from)] }; };
  /** Asked for once at a time, and never waited for long: just after a start everything queues for prices, and the first look must not. */
  const asking = new Map<string, Promise<void>>(), loadDays = (sym: string) => { const h = days.get(sym); if (h && now() - h.at < 12 * HOUR) return; let p = asking.get(sym); if (!p) { p = fetchDays(sym).finally(() => asking.delete(sym)); asking.set(sym, p); } let t: ReturnType<typeof setTimeout>; return Promise.race([p, new Promise<void>((r) => { t = setTimeout(r, 1000); })]).finally(() => clearTimeout(t)); };
  const fetchDays = async (sym: string) => { const h = days.get(sym), t = now(), c = await o.days(sym).catch(() => null); if (c?.length) days.set(sym, { at: t, c }); else if (h) h.at = t - 11 * HOUR; };
  /** One look at one market. */
  function look(sym: string): View | null {
    const got = o.sets(sym), t = now(), m15 = got?.M15, last = m15?.at(-1); if (!got || !last || t - last.time > 90 * 60_000 || !o.open(sym)) return null;
    const r = technicalRead(full(sym, got), t, specOf(sym).decimals); if (!r) return null; const tf = (k: string) => r.tfs.find((x) => x.tf === k), h1 = tf('H1'), was = views.get(sym), trends: View['trends'] = {}; if (r.week) trends.W1 = r.week; for (const k of ['D1', 'H4', 'H1', 'M15'] as const) { const x = tf(k)?.trend; if (x) trends[k] = x; }
    const mine = chooseSide(trends), dir = mine.side !== 'wait' ? mine.side : r.bias.score >= 0 ? 'long' : 'short', c = checklist(r, dir === 'long' ? 'buy' : 'sell', t), brk = h1?.lastBreak, broke = brk ? `${brk.direction} through ${f(sym, brk.level)}` : null, notes: Note[] = [];
    if (was) {
      for (const k of FRAMES) if (k !== 'M15' && was.trends[k] && trends[k] && was.trends[k] !== trends[k]) notes.push({ at: t, text: `the ${NAME[k]} went from ${WORD[was.trends[k]!]} to ${WORD[trends[k]!]}` });
      if (broke && broke !== was.broke && (brk?.barsAgo ?? 9) <= 2) notes.push({ at: t, text: `the hour broke ${broke}` });
      if (was.side !== mine.side) notes.push({ at: t, text: mine.side === 'wait' ? `I left my ${was.side} side` : `I turned ${mine.side}` });
    }
    const news = o.news?.(sym); if (news && !was?.notes.slice(-6).some((n) => n.text === `news: ${news}` && t - n.at < 6 * HOUR)) notes.push({ at: t, text: `news: ${news}` });
    // The call that runs, then a new one when it has a side and none runs.
    const run = openCall(sym), next = run ? follow(run, m15!, TF_MS.M15, t) : null; if (run && next) { calls = calls.map((x) => (x === run ? next : x)); if (next.end) notes.push({ at: t, text: `my ${next.side} on paper ended, ${next.r! > 0 ? '+' : ''}${next.r!.toFixed(1)} for each 1 at risk` }); }
    const lastAt = calls.filter((x) => x.symbol === sym).at(-1)?.at ?? 0; if (mine.side !== 'wait' && mine.strength && days.has(sym) && !openCall(sym) && t - lastAt >= AGAIN && h1?.atr) {
      const s = mine.side === 'long' ? 1 : -1, risk = STOP * h1.atr, sp = specOf(sym), round = (n: number) => Number(n.toFixed(sp.decimals)); calls = [...calls, { symbol: sym, side: mine.side, strength: mine.strength, at: t, entry: r.price, stop: round(r.price - s * risk), target: round(r.price + s * PAYS * risk), cost: Math.round(((sp.spread + sp.slippage) / risk) * 1000) / 1000, seen: last.time + TF_MS.M15 }].slice(-4000);
      notes.push({ at: t, text: `I went ${mine.side} on paper at ${f(sym, r.price)}` });
    }
    const v: View = { symbol: sym, at: t, price: r.price, side: mine.side, strength: mine.strength, since: was && was.side === mine.side ? was.since : t, trends, broke, have: c.have, of: c.of, missing: c.checks.filter((x) => x.on === false).map((x) => x.name.toLowerCase().replace(/^h(?=[14])/, 'H').replace('fib', 'Fib')),
      support: r.levels.find((l) => l.kind === 'support')?.price ?? null, resistance: r.levels.find((l) => l.kind === 'resistance')?.price ?? null, rsi: h1?.rsi ?? null, notes: [...(was?.notes ?? []), ...notes].slice(-NOTES) };
    views.set(sym, v); return v;
  }
  const fresh = (sym: string) => { const v = views.get(sym), age = v ? now() - v.at : 0; return v && (age < 45 * 60_000 || (!o.open(sym) && age < 4 * DAY)) ? v : null; }, name = (sym: string) => specOf(sym).name;
  const why = (v: View) => { const same = v.side === 'long' ? 'up' : 'down', on = FRAMES.filter((k) => k !== 'M15' && v.trends[k] === same).map((k) => NAME[k]); return `the ${list(on)} point${on.length > 1 ? '' : 's'} ${same}`; };
  const turns = (v: View) => { const d = v.trends.D1, h = v.trends.H4; return !d ? 'I have too few days of prices for a side' : d === 'range' ? 'the day has no direction' : `the day points ${d}, but the 4 hours ${h === 'range' ? 'are sideways' : `point ${h ?? 'nowhere clear'}`}`; };
  const sayRecord = (x: Record1, what: string) => (x.n < ENOUGH ? `${x.n} closed ${what} so far, too few to judge` : `${x.n} closed ${what}, ${x.won} won, ${x.r >= 0 ? '+' : ''}${x.r.toFixed(2)} on average for each 1 at risk`);
  const nowR = (c: Call, price: number) => ((c.side === 'long' ? 1 : -1) * (price - c.entry)) / Math.abs(c.entry - c.stop);
  return {
    full, held: fresh, calls: () => calls,
    /** Goes round the markets. It gives way between them, so nobody waits for it. */
    async tick() { if (busy) return; busy = true; let any = false; try { for (const sym of o.ids()) { if (!o.open(sym) || !o.sets(sym)?.M15?.length) continue; await loadDays(sym); try { if (look(sym)) any = true; } catch (e) { log(`standing watch: ${sym}, ${(e as Error).message}`); } await new Promise((r) => setImmediate(r)); } if (any) save(); if (!first && any) { first = true; log(`own watch: ${views.size} markets looked at`); } } finally { busy = false; } },
    /** What it holds on this market, ready to be told. Null when it has not looked for a while. */
    told(sym: string, price?: number): (Told & { side: Side; line: string }) | null {
      const v = fresh(sym); if (!v) return null; const p = price ?? v.price, c = openCall(sym), own = calls.filter((x) => x.strength === (v.strength ?? 'strong')), rec = recordOf(own), notes = v.notes.slice(-4).reverse(), Side1 = v.side === 'long' ? 'Long' : v.side === 'short' ? 'Short' : 'No side', weak = v.strength === 'weak' ? ', weak' : '', T = FRAMES.filter((k) => v.trends[k]).map((k) => `${NAME[k]} ${WORD[v.trends[k]!]}`).join(', ');
      const reason = v.side === 'wait' ? turns(v) : why(v), flip = v.side === 'wait' ? (v.trends.D1 === 'range' ? 'I take a side when the day and the 4 hours point the same way' : `I take a side when the 4 hours turn ${v.trends.D1 ?? 'with the day'}`) : `I leave this side when the 4 hours or the day stop pointing ${v.side === 'long' ? 'up' : 'down'}`;
      const trade = c ? `${c.side === 'long' ? 'Long' : 'Short'} on paper from ${f(sym, c.entry)} since ${when(c.at)}, stop ${f(sym, c.stop)}, target ${f(sym, c.target)}, now ${nowR(c, p) >= 0 ? '+' : ''}${nowR(c, p).toFixed(1)} for each 1 at risk` : 'No paper trade of mine runs here';
      const levels = [v.support !== null ? `support ${f(sym, v.support)}` : '', v.resistance !== null ? `resistance ${f(sym, v.resistance)}` : ''].filter(Boolean).join(', '), record = sayRecord(rec, `${v.strength ?? 'strong'} calls on all markets`);
      const test = v.strength === 'weak' ? 'Weak sides lost a little on average in my test on old prices, so I would keep it small or wait' : v.strength === 'strong' ? 'Sides like this gained a little on average in my test on old prices. That is no proof' : '';
      return {
        side: v.side, line: v.side === 'wait' ? `No side of my own now: ${reason}.` : `${Side1}${weak}, because ${reason}. My own view, not proven.`,
        fact: `YOUR OWN WATCH of ${name(sym)}. You watch it by yourself, last look ${when(v.at)}${o.open(sym) ? '' : ', closed now'}. This is your view on paper, not a live signal, and not proven.\n- Your side: ${Side1.toUpperCase()}${weak}${v.side === 'wait' ? '' : ` since ${when(v.since)}`}, because ${reason}.\n- ${trade}.\n- Charts: ${T}.${levels ? ` Nearest ${levels}.` : ''}\n${notes.length ? `- Changed: ${notes.map((n) => `${when(n.at)} ${n.text}`).join('; ')}.\n` : ''}- ${flip}.\n- ${test ? `${test}. ` : ''}Your record: ${record}.`,
        say: `**${Side1}${weak}: ${name(sym)}**\n${reason[0]!.toUpperCase()}${reason.slice(1)}.\n\n- ${trade}\n${levels ? `- ${levels[0]!.toUpperCase()}${levels.slice(1)}\n` : ''}- ${flip}\n${notes.length ? `\n**What changed**\n${notes.map((n) => `- ${when(n.at)}: ${n.text}`).join('\n')}\n` : ''}\n${test ? `${test}. ` : ''}My own view, on paper. ${record[0]!.toUpperCase()}${record.slice(1)}.`,
      };
    },
    /** Every market at once: where it is long, where short, and how that went. */
    all(price?: (sym: string) => number | undefined): Told {
      const v = o.ids().flatMap((s) => fresh(s) ?? []), row = (x: View) => { const c = openCall(x.symbol), r = c ? nowR(c, price?.(x.symbol) ?? x.price) : null; return `${name(x.symbol)}${r === null ? '' : ` ${r >= 0 ? '+' : ''}${r.toFixed(1)}`}`; }, of = (side: Side, st?: Strength) => v.filter((x) => x.side === side && (!st || x.strength === st)).map(row), out: string[] = [];
      if (!v.length) return { fact: 'You have not looked at any market yet since the start. It takes some minutes.', say: 'I am still going round the markets. Ask again in a few minutes.' };
      for (const [side, word] of [['long', 'Long'], ['short', 'Short']] as const) { const a = of(side, 'strong'), b = of(side, 'weak'); if (a.length) out.push(`- **${word}:** ${a.slice(0, 12).join(', ')}${a.length > 12 ? ` and ${a.length - 12} more` : ''}`); if (b.length) out.push(`- ${word}, weak: ${b.slice(0, 8).join(', ')}${b.length > 8 ? ` and ${b.length - 8} more` : ''}`); }
      const w = of('wait').length, text = `I watched ${v.length} markets.\n${out.join('\n')}${w ? `${out.length ? '\n' : ''}- No side: ${w} market${w > 1 ? 's' : ''}` : ''}\n\nThe number is the result of my paper trade now, for each 1 at risk. ${sayRecord(recordOf(calls.filter((c) => c.strength === 'strong')), 'strong calls')}. My own view, not proven.`; return { fact: `YOUR OWN WATCH of all markets. ${text}`, say: text };
    },
    /** Its practice in numbers, without a side: what a person is told. */
    practice(): Told { const n = o.ids().filter((s) => fresh(s)).length, text = `**My practice, on paper**\n- ${n} markets watched, ${calls.filter((c) => !c.end).length} practice trades open\n- ${sayRecord(recordOf(calls), 'practice trades')}`; return { fact: text, say: text }; },
    /** For the owner's desk: how its own choices did, by strength and by side. */
    record() { const by = (k: (c: Call) => boolean) => recordOf(calls.filter(k)); return { markets: o.ids().filter((s) => fresh(s)).length, running: calls.filter((c) => !c.end).length, strong: by((c) => c.strength === 'strong'), weak: by((c) => c.strength === 'weak'), long: by((c) => c.side === 'long'), short: by((c) => c.side === 'short') }; },
  };
}
export type Standing = ReturnType<typeof createStanding>;
