import type { Candle } from '@bwenge/engine';
import { readWhole, writeWhole } from './file.js';
import type { Step } from './models.js';

/** Every day in a few numbers for the owner: how the markets moved and why, what the news did, what each brain learned, and what is still weak. All of it is counted, none of it is written by an AI. */
const DAY = 86_400_000, dayOf = (t: number) => Math.floor(t / DAY), r2 = (n: number) => Math.round(n * 100) / 100;
export interface MarketDay { symbol: string; name: string; /** Close to close. */ pct: number; /** The day's range next to an ordinary day here: 1 is ordinary. */ times: number | null; why?: string }
export interface Learned { id: string; lessons: number; better: number; score: number | null; was: number | null; base: number }
export interface Ended { at: number; r: number; who: 'bot' | 'people' | 'drawn' }
export interface DayReport { day: number; /** The day is not over. */ open?: boolean; markets: MarketDay[]; news: { stories: number; measured: number; effects: string[] }; learned: Learned[]; ai: { answers: number; failed: number; usual: number | null }; trades: Record<Ended['who'], { n: number; won: number; r: number }>; candles: Array<{ name: string; n: number; right: number }>; say: string[] }
export interface DayReportOptions {
  file: string; markets: () => Array<{ symbol: string; name: string; /** Always in the report. */ main?: boolean; candles: Candle[] }>; moves: () => Array<{ symbol: string; at: number; size: number; why: string | null }>;
  news: () => { stories: number; measured: number; effects: string[] } | null; steps: () => Step[]; runs: () => Array<{ at: number; ms: number; error?: string; user: string }>; ended: () => Ended[]; candles: () => DayReport['candles']; name: (id: string) => string; now?: () => number; log?: (s: string) => void;
}
/** One market's day from its candles. Null when the day is not in them. */
export function marketDay(c: Candle[], day: number): Pick<MarketDay, 'pct' | 'times'> | null {
  const days = new Map<number, { first: number; last: number; high: number; low: number; n: number }>(); for (const x of c) { const k = dayOf(x.time), d = days.get(k); if (d) { d.high = Math.max(d.high, x.high); d.low = Math.min(d.low, x.low); d.last = x.close; d.n++; } else days.set(k, { first: x.open, last: x.close, high: x.high, low: x.low, n: 1 }); }
  const d = days.get(day); if (!d) return null; const before = [...days].filter(([k]) => k < day).sort((a, b) => a[0] - b[0]), from = before.at(-1)?.[1].last ?? d.first, whole = before.slice(1).map(([, v]) => v).filter((v) => v.n >= 0.5 * Math.max(...before.map(([, q]) => q.n))), usual = whole.length >= 3 ? whole.reduce((a, v) => a + (v.high - v.low), 0) / whole.length : 0;
  return { pct: r2(((d.last - from) / from) * 100), times: usual > 0 ? Math.round(((d.high - d.low) / usual) * 10) / 10 : null };
}
export function createDayReport(o: DayReportOptions) {
  interface Saved { days: DayReport[]; /** The counters when each of the last days began. */ from: Record<string, { stories: number; measured: number }> } const now = o.now ?? Date.now, had = readWhole<Saved>(o.file, o.log ?? (() => {})), s: Saved = { days: had?.days ?? [], from: had?.from ?? {} }, save = () => { try { writeWhole(o.file, JSON.stringify(s)); } catch (e) { o.log?.(`daily report not saved: ${String(e)}`); } };
  const build = (day: number): DayReport => {
    const on = (t: number) => dayOf(t) === day, moves = o.moves().filter((m) => on(m.at)).sort((a, b) => b.size - a.size), all = o.markets().flatMap((m) => { const d = marketDay(m.candles, day), why = moves.find((x) => x.symbol === m.symbol && x.why)?.why; return d ? [{ symbol: m.symbol, name: m.name, ...d, ...(why ? { why } : {}), main: !!m.main }] : []; });
    const heat = (m: { times: number | null; pct: number }) => (m.times ?? 0) * 10 + Math.abs(m.pct), rest = all.filter((m) => !m.main).sort((a, b) => heat(b) - heat(a)).slice(0, 5), markets = [...all.filter((m) => m.main), ...rest].map(({ main: _, ...m }) => m);
    const steps = o.steps(), ids = [...new Set(steps.map((x) => x.id.split(':')[0]!))], learned = ids.flatMap((id): Learned[] => {
      const mine = steps.filter((x) => x.id.split(':')[0] === id), today = mine.filter((x) => on(x.at)); if (!today.length) return []; const pairs = today.map((x) => ({ x, was: mine.filter((p) => p.id === x.id && dayOf(p.at) < day).sort((a, b) => a.at - b.at).at(-1) })), mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null), good = pairs.filter((p) => p.x.score !== null), both = good.filter((p) => typeof p.was?.score === 'number'); // like with like: only markets judged on both days
      return [{ id, lessons: today.length, better: today.filter((x) => x.better).length, score: mean((both.length ? both : good).map((p) => p.x.score!)), was: both.length ? mean(both.map((p) => p.was!.score!)) : null, base: mean(today.map((x) => x.base)) ?? 0.5 }];
    });
    const n = o.news(), from = s.from[day], to = s.from[day + 1] ?? n, news = { stories: from && to ? Math.max(0, to.stories - from.stories) : 0, measured: from && to ? Math.max(0, to.measured - from.measured) : 0, effects: (n?.effects ?? []).slice(0, 5) };
    const runs = o.runs().filter((r) => on(r.at) && r.user !== 'system' && r.user !== 'check'), ok = runs.filter((r) => !r.error), ends = o.ended().filter((e) => on(e.at)), sum = (who: Ended['who']) => { const e = ends.filter((x) => x.who === who); return { n: e.length, won: e.filter((x) => x.r > 0).length, r: r2(e.reduce((a, x) => a + x.r, 0)) }; };
    const x: DayReport = { day, markets, news, learned, ai: { answers: ok.length, failed: runs.length - ok.length, usual: ok.length ? ok.map((r) => r.ms).sort((a, b) => a - b)[ok.length >> 1]! : null }, trades: { bot: sum('bot'), people: sum('people'), drawn: sum('drawn') }, candles: o.candles(), say: [] };
    x.say = words(x, o.name); return x;
  };
  return {
    /** Every few minutes: notes the counters when a day begins, and writes the report of the day that ended. */
    tick() {
      const t = dayOf(now()), n = o.news(); let any = false; if (!s.from[t]) { s.from[t] = { stories: n?.stories ?? 0, measured: n?.measured ?? 0 }; any = true; }
      if (s.from[t - 1] && !s.days.some((d) => d.day === t - 1)) { s.days = [...s.days, build(t - 1)].slice(-60); any = true; } for (const k of Object.keys(s.from)) if (Number(k) < t - 3) delete s.from[k]; if (any) save();
    },
    /** Today so far, then the days before. */
    view: (): DayReport[] => [{ ...build(dayOf(now())), open: true }, ...[...s.days].reverse()],
  };
}
/** The day in a few plain sentences. What did not get better is said as plainly as what did. */
export function words(d: Omit<DayReport, 'say'>, name: (id: string) => string): string[] {
  const out: string[] = [], pct = (n: number) => `${(n * 100).toFixed(1)}%`, big = [...d.markets].filter((m) => (m.times ?? 0) >= 1.5).sort((a, b) => b.times! - a.times!)[0];
  if (d.markets.length) out.push(big ? `${big.name} had the unusual day: ${big.pct > 0 ? '+' : ''}${big.pct}%, with a range ${big.times} times an ordinary day.${big.why ? ` Likely reason: ${big.why.replace(/[.\s]+$/, '')}.` : ' No clear reason was found.'}` : 'An ordinary day. No market moved much more than usual.');
  const up = d.learned.filter((l) => l.score !== null && l.was !== null && l.score - l.was > 0.002), down = d.learned.filter((l) => l.score !== null && l.was !== null && l.score - l.was < -0.002);
  if (up.length) out.push(`Better than the lesson before: ${up.map((l) => `${name(l.id)} (${pct(l.was!)} to ${pct(l.score!)})`).join(', ')}.`); if (down.length) out.push(`Weaker on new candles: ${down.map((l) => `${name(l.id)} (${pct(l.was!)} to ${pct(l.score!)})`).join(', ')}.`); if (!d.learned.length) out.push('No lesson was finished.'); else if (!up.length && !down.length) out.push('The lessons changed little.');
  const weak = d.learned.filter((l) => l.score !== null && l.score - l.base < 0.02); if (weak.length) out.push(`Not yet better than ${weak.length > 1 ? 'the simple way' : 'its simple way'}: ${weak.map((l) => name(l.id)).join(', ')}. Do not lean on ${weak.length > 1 ? 'them' : 'it'}.`);
  const b = d.trades.bot; if (b.n) out.push(`The bot closed ${b.n} paper trade${b.n > 1 ? 's' : ''}: ${b.won} won, ${b.r > 0 ? '+' : ''}${b.r}R.`); return out;
}
