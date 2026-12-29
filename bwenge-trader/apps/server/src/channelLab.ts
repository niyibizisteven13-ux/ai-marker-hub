import { CHANNEL, channelOf, channelPlan, channelStop, type Candle } from '@bwenge/engine';
import { specOf } from '@bwenge/data';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { candlesOf, costOf, CUT, fileOf, MORE, readRows, SOURCES } from './entryLab.js';
import { pack } from './stopLab.js';

/** Plays the rule of many-day breaks (engine/channel.ts) through years of quarter-hour candles, as the paper account would: `node dist/channel-lab.mjs <folder> [src/methods.ts]`. */
const DAY = 86_400_000, YEAR = 365 * DAY;
export interface ChannelTrade { symbol: string; t: number; side: 1 | -1; /** Result in units of the risk, after costs. */ r: number; days: number }
/** What it costs to hold a position for a year, as a part of its size: funding on coins, overnight fees on the rest. An estimate, on the high side. */
export const holdingOf = (symbol: string) => (specOf(symbol).group === 'crypto' ? 0.1 : 0.04);
export function playChannel(symbol: string, m: Candle[], cost: (price: number) => number, /** The size of a candle. */ span = DAY): ChannelTrade[] {
  const d = pack(m, span), out: ChannelTrade[] = [], fee = holdingOf(symbol); let k = 0, open: { s: 1 | -1; e: number; stop: number; target: number; risk: number; t: number } | null = null;
  for (let i = CHANNEL.enter; i < d.length; i++) {
    const l = channelOf(d.slice(i - CHANNEL.enter, i)); if (!l) continue; while (k < m.length && m[k]!.time < d[i]!.time) k++; let over = false; if (open) open.stop = channelStop(l, open.s > 0 ? 'long' : 'short', open.stop);
    for (; k < m.length && m[k]!.time < d[i]!.time + span; k++) {
      const b = m[k]!; if (!open) { const up = b.high > l.high, down = b.low < l.low; if (over || up === down) continue; const p = channelPlan(l, up ? 'long' : 'short'), s = up ? 1 : -1, e = up ? Math.max(p.entry, b.open) : Math.min(p.entry, b.open), risk = Math.abs(e - p.stop); open = { s, e, stop: p.stop, target: p.target, risk, t: b.time }; continue; }
      const o: NonNullable<typeof open> = open, held = (b.time - o.t) / DAY; let x: number | null = null; if (o.s > 0 ? b.low <= o.stop : b.high >= o.stop) x = o.s > 0 ? Math.min(o.stop, b.open) : Math.max(o.stop, b.open); else if (o.s > 0 ? b.high >= o.target : b.low <= o.target) x = o.target; else if (held * DAY >= CHANNEL.days * span) x = b.close;
      if (x !== null) { out.push({ symbol, t: o.t, side: o.s, days: held, r: (o.s * (x - o.e) - 2 * cost(o.e) - o.e * fee * (held * DAY / YEAR)) / o.risk }); open = null; over = true; }
    }
  }
  return out;
}
export interface Score { n: number; won: number; r: number; /** Half the width of the range the true average is in, 95 times in 100. Trades of the same month are counted as one event. */ give: number; worst: number }
export function scoreOf(a: ChannelTrade[]): Score {
  if (!a.length) return { n: 0, won: 0, r: 0, give: 0, worst: 0 }; const r = a.reduce((s, x) => s + x.r, 0) / a.length, g = new Map<number, number>(); let c = 0, top = 0, worst = 0;
  for (const x of a) { const w = Math.floor(x.t / (28 * DAY)); g.set(w, (g.get(w) ?? 0) + x.r - r); } for (const x of [...a].sort((p, q) => p.t - q.t)) { c += x.r; top = Math.max(top, c); worst = Math.max(worst, top - c); }
  return { n: a.length, won: a.filter((x) => x.r > 0).length / a.length, r, give: (1.96 * Math.sqrt([...g.values()].reduce((s, v) => s + v * v, 0))) / a.length, worst };
}
const r3 = (n: number) => Math.round(n * 1000) / 1000, tidy = (s: Score): Score => ({ n: s.n, won: r3(s.won), r: r3(s.r), give: r3(s.give), worst: r3(s.worst) });
/** What is kept about a method: its results in each group of markets, on the years before 2025 and on the time since, and the markets it was tried on. */
export interface Tested { before: Score; since: Score; markets: string[] }
export function testedOf(all: ChannelTrade[]): Record<string, Tested> { const out: Record<string, Tested> = {}; for (const g of new Set(all.map((x) => specOf(x.symbol).group))) { const a = all.filter((x) => specOf(x.symbol).group === g); out[g] = { before: tidy(scoreOf(a.filter((x) => x.t < CUT))), since: tidy(scoreOf(a.filter((x) => x.t >= CUT))), markets: [...new Set(a.map((x) => x.symbol))] }; } return out; }
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2]!, ids = [...Object.keys(SOURCES), ...Object.keys(MORE)].filter((id) => readRows(fileOf(dir, id)).length), play = (span: number) => ids.flatMap((id) => { const m = candlesOf(id, readRows(fileOf(dir, id))); return playChannel(id, m, costOf(id, m.at(-1)!.close), span); }), all = play(DAY), line = (n: string, f: (t: ChannelTrade) => boolean) => { const t = (a: ChannelTrade[]) => { const s = scoreOf(a); return `${String(s.n).padStart(4)} ${(100 * s.won).toFixed(0)}% ${s.r.toFixed(3)}±${s.give.toFixed(3)} worst ${s.worst.toFixed(0)}`; }; console.log(n.padEnd(16), t(all.filter((x) => f(x) && x.t < CUT)).padEnd(36), t(all.filter((x) => f(x) && x.t >= CUT))); };
  const g = (x: ChannelTrade) => specOf(x.symbol).group; for (const k of ['crypto', 'commodities', 'forex']) { line(k, (x) => g(x) === k); line(`${k} buys`, (x) => g(x) === k && x.side > 0); line(`${k} sells`, (x) => g(x) === k && x.side < 0); } for (const id of ids) line(id, (x) => x.symbol === id);
  if (process.argv[3]) writeFileSync(process.argv[3], `import type { Methods } from './thesis.js';\n\n/** How each method did, written by channelLab.ts on ${new Date().toISOString().slice(0, 10)}. Never typed by hand. */\nexport const METHODS: Methods = ${JSON.stringify({ D1: testedOf(all), H4: testedOf(play(DAY / 6)), H1: testedOf(play(DAY / 24)) })};\n`);
}
