/**
 * Trains the trend brain's forecast of the move, and tests the whole brain on the past: tsx brain/trend.ts <folder> [out.json]
 * The folder holds <COIN>.bin files: 4-hour candles as little-endian doubles (time, open, high, low, close), from Binance's public archive.
 * It learns from every coin in the folder and is tested on the ones the app has. Leave out anything that is not a coin.
 * Each year is forecast by what the years before it taught, so nothing is ever judged on what it learned from.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { SYMBOL_IDS, specOf } from '@bwenge/data';
import type { Candle } from '@bwenge/engine';
import { DAY, RULES, daysOf, equityOf, holdOf, newTrendBook, rebalance, signs, stopOut, viewOf, voteOf, type DayBar, type MoveModel, type View } from '../src/trend.js';

const [dir, out] = process.argv.slice(2) as [string, string?], yearOf = (day: number) => new Date(day * DAY).getUTCFullYear();
const coins = SYMBOL_IDS.filter((s) => specOf(s).group === 'crypto' && existsSync(`${dir}/${specOf(s).short}.bin`));
const read = (name: string): Candle[] => { const raw = readFileSync(`${dir}/${name}.bin`), v = new Float64Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)), c: Candle[] = []; for (let i = 0; i < v.length; i += 5) c.push({ time: v[i]!, open: v[i + 1]!, high: v[i + 2]!, low: v[i + 3]!, close: v[i + 4]!, volume: 0 }); return c; };
const bars = new Map(coins.map((s) => [s, read(specOf(s).short)]));
const days = new Map([...bars].map(([s, c]) => [s, daysOf(c)]));
const mine = new Set(coins.map((s) => days.get(s)!)), all = [...mine, ...readdirSync(dir).filter((f) => f.endsWith('.bin') && !coins.some((s) => f === `${specOf(s).short}.bin`)).map((f) => daysOf(read(f.slice(0, -4))))];
interface Row { /** One of the app's coins. */ ours: boolean; day: number; x: number[]; y: number; plain: number }
const rows: Row[] = all.flatMap((d: DayBar[]) => d.flatMap((b, i) => { const x = signs(d, i), end = d[i + 7]; if (!x || !end || end.day - b.day !== 7) return []; let s = 0; for (let k = 1; k <= 7; k++) s += d[i + k]!.move ** 2; return s > 0 ? [{ ours: mine.has(d), day: b.day, x, y: Math.log(Math.sqrt(s / 7)), plain: x[3]! }] : []; }));
/** Least squares, with a light pull to zero on everything but the constant. */
function fit(r: Row[]): number[] {
  const n = r[0]!.x.length, A = Array.from({ length: n }, () => new Array<number>(n + 1).fill(0)); for (const { x, y } of r) for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i]![j]! += x[i]! * x[j]!; A[i]![n]! += x[i]! * y; } for (let i = 1; i < n; i++) A[i]![i]! += 1;
  for (let i = 0; i < n; i++) { let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(A[k]![i]!) > Math.abs(A[p]![i]!)) p = k; [A[i], A[p]] = [A[p]!, A[i]!]; for (let k = 0; k < n; k++) if (k !== i) { const f = A[k]![i]! / A[i]![i]!; for (let j = i; j <= n; j++) A[k]![j]! -= f * A[i]![j]!; } }
  return A.map((a, i) => a[n]! / a[i]!);
}
const say = (w: number[], x: number[]) => x.reduce((s, v, k) => s + v * w[k]!, 0), last = Math.max(...rows.map((r) => r.day)), years: number[] = []; for (let y = 2020; y <= yearOf(last); y++) years.push(y);
const model = (w: number[]): MoveModel => ({ w, trainedAt: 0, samples: 0, score: 0, plain: 0 }), byYear = new Map<number, MoveModel>(); let se = 0, sp = 0; const seen: number[] = [];
for (const y of years) { const from = Math.floor(Date.UTC(y, 0, 1) / DAY), w = fit(rows.filter((r) => r.day + 7 < from)); byYear.set(y, model(w)); for (const r of rows) if (r.ours && yearOf(r.day) === y && y >= 2021) { se += (say(w, r.x) - r.y) ** 2; sp += (r.plain - r.y) ** 2; seen.push(r.y); } }
const mean = seen.reduce((a, b) => a + b, 0) / seen.length, tot = seen.reduce((a, b) => a + (b - mean) ** 2, 0), score = 1 - se / tot, plain = 1 - sp / tot;
console.log(`Coins ${coins.length}. Move forecast on ${seen.length} unseen weeks since 2021: explains ${(score * 100).toFixed(0)}%, last month alone ${(plain * 100).toFixed(0)}%.`);

/** Runs the brain day by day over the past, with `rules` in place of its own. */
function past(name: string, o: { from?: number; stop?: boolean; late?: number; cost?: number; sells?: boolean; vote?: 'yes' | 'random' } = {}) {
  const keep = { ...RULES }; Object.assign(RULES, { ...(o.cost ? { cost: o.cost } : {}), ...(o.sells ? { sells: true } : {}) }); const from = o.from ?? 2021, first = Math.floor(Date.UTC(from, 0, 1) / DAY), b = newTrendBook(10_000, first * DAY), at = new Map(coins.map((s) => [s, new Map(days.get(s)!.map((d, i) => [d.day, i]))])), by4 = new Map(coins.map((s) => { const m = new Map<number, Candle[]>(); for (const c of bars.get(s)!) { const d = Math.floor(c.time / DAY); m.set(d, [...(m.get(d) ?? []), c]); } return [s, m]; }));
  const close = new Map<string, number>(), eq: number[] = [], hold: number[] = [], yr: number[] = []; let seed = 7, stops = 0; const coin = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 < 0.5 ? -1 : 1; };
  for (let day = first; day <= last + 7; day++) {
    if (o.stop !== false) for (const s of coins) for (const c of by4.get(s)!.get(day) ?? []) { const h = b.held[s]; if (!h) break; const hit = h.units > 0 ? c.low <= h.stop : c.high >= h.stop; if (hit && stopOut(b, s, h.units > 0 ? Math.min(c.open, h.stop) : Math.max(c.open, h.stop), c.time)) { stops++; break; } }
    const views: Record<string, View> = {}; for (const s of coins) { const i = at.get(s)!.get(day), d = days.get(s)!; if (i === undefined) continue; close.set(s, d[i]!.close); const j = i - (o.late ?? 0), v = j >= 0 && voteOf(d, j) !== null ? viewOf(byYear.get(yearOf(day))!, d, j) : null; if (v) { if (o.vote === 'random') { v.vote = coin(); v.size = v.vote > 0 ? Math.min(1, RULES.daily / v.daily) : 0; } views[s] = v; } }
    const price = (s: string) => close.get(s) ?? null; rebalance(b, day, views, price, (day + 1) * DAY, Object.keys(views).length || 1); const e = equityOf(b, price); if (e !== null) { eq.push(e); hold.push(holdOf(b, price) ?? 10_000); yr.push(yearOf(day)); }
  }
  Object.assign(RULES, keep); const stat = (q: number[]) => { const r = q.slice(1).map((v, i) => v / q[i]! - 1), m = r.reduce((a, v) => a + v, 0) / r.length, sd = Math.sqrt(r.reduce((a, v) => a + (v - m) ** 2, 0) / r.length); let top = q[0]!, fall = 0; for (const v of q) { top = Math.max(top, v); fall = Math.max(fall, 1 - v / top); } return { sharpe: (m / sd) * Math.sqrt(365), fall, year: (q[q.length - 1]! / q[0]!) ** (365 / q.length) - 1, r }; };
  const a = stat(eq), h = stat(hold), per = years.filter((y) => y >= from).map((y) => { const q = eq.filter((_, i) => yr[i] === y); return `${y} ${((q[q.length - 1]! / q[0]! - 1) * 100).toFixed(0)}%`; }).join(', ');
  console.log(`${name.padEnd(26)} sharpe ${a.sharpe.toFixed(2)}, a year ${(a.year * 100).toFixed(1)}%, worst fall ${(a.fall * 100).toFixed(0)}%, trades ${b.done.length < 300 ? b.done.length : '300+'}, stops ${stops}, fees $${b.fees.toFixed(0)} | ${per}`); return { a, h };
}
const main = past('The brain'); console.log(`${'Same coins, just held'.padEnd(26)} sharpe ${main.h.sharpe.toFixed(2)}, a year ${(main.h.year * 100).toFixed(1)}%, worst fall ${(main.h.fall * 100).toFixed(0)}%`);
past('Without emergency stop', { stop: false }); past('One day late', { late: 1 }); past('Double cost', { cost: 0.002 }); past('Selling short too', { sells: true }); past('Since 2024', { from: 2024 }); past('Coin toss for direction', { vote: 'random' });
if (out) { const w = fit(rows), m: MoveModel = { w: w.map((v) => +v.toFixed(5)), trainedAt: (last + 8) * DAY, samples: rows.length, score: +score.toFixed(2), plain: +plain.toFixed(2) }; writeFileSync(out, `${JSON.stringify(m)}\n`); console.log('saved', JSON.stringify(m)); }
