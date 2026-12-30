/**
 * Tests the movement specialist on months it never saw, then trains the one that ships.
 *   node movement.mjs <folder with SYMBOL.bin of hourly candles> <file to write> [test only one half-year: 0, 1, 2 …]
 * Each half-year is judged by a version that studied only what had ended before it began, with the same functions the server runs.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { DAY, HOUR, MOVE, WAY, WIDTH, gridOf, studyOf, teach, wayOf, type Bars, type Past } from '../src/movement.js';
import { askForest } from '../src/forest.js';
const [dir, out, only] = process.argv.slice(2), all: Record<string, Bars> = {}; for (const f of readdirSync(dir!).filter((x) => x.endsWith('.bin')).sort()) { const b = readFileSync(`${dir}/${f}`); all[f.slice(0, -4)] = new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }
const t0 = Date.now(), g = gridOf(all), s = studyOf(g), say = (m: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s ${m}`); say(`${s.n} moments of ${g.coins.size} coins`);
const starts = [2023, 2024, 2025, 2026].flatMap((y) => [Date.UTC(y, 0, 1), Date.UTC(y, 6, 1)]);
interface Row { t: number; coin: string; w: number; late: number; sure: boolean; right: boolean; far: number; real: number; past: number; y: number; /** The move of the whole day. */ end: number; part: number }
if (out === 'part') {
  const k = Number(only), a = starts[k]!, b = Date.UTC(new Date(a).getUTCFullYear(), new Date(a).getUTCMonth() + 6, 1), m = teach(s, a)!, rows: Row[] = [];
  for (let i = 0; i < s.n; i++) if (s.t[i]! >= a && s.t[i]! < b) { const p = wayOf(m.way, s.x, i * WIDTH), L = g.coins.get(s.coin[i]!)!, j = Math.round((s.t[i]! - g.t0) / HOUR) - 1, d = p > 0.5 ? 1 : -1; rows.push({ t: s.t[i]!, coin: s.coin[i]!, w: d * s.y[i]!, late: d * Math.log(L.close[j + WAY]! / L.close[j + 1]!), sure: Math.abs(p - 0.5) >= m.sure, right: d * s.y[i]! > 0, far: askForest(m.far, s.x, i * WIDTH), real: s.far[i]!, past: s.past[i]!, y: s.y[i]!, end: Math.log(L.close[j + 24]! / L.close[j]!), part: k }); }
  writeFileSync(`${dir}/part-${k}.json`, JSON.stringify(rows)); say(`half-year ${k} done, sure from ${m.sure}`);
} else {
  const rows: Row[] = starts.flatMap((_, k) => { try { return JSON.parse(readFileSync(`${dir}/part-${k}.json`, 'utf8')) as Row[]; } catch { return []; } }), c = rows.filter((r) => r.sure), mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / (v.length || 1), days = (v: Row[]) => new Set(v.map((r) => Math.floor(r.t / DAY))).size;
  const byDay = (v: Row[], f: (r: Row) => number) => { const m = new Map<number, number[]>(); for (const r of v) { const d = Math.floor(r.t / DAY); m.set(d, [...(m.get(d) ?? []), f(r)]); } return [...m].map(([d, x]) => ({ d, v: mean(x) })); };
  // Whole weeks are drawn again and again: coins move together, and so do days next to each other.
  const spread = (v: Array<{ d: number; v: number }>) => { const w = new Map<number, number[]>(); for (const x of v) { const k = Math.floor(x.d / 7); w.set(k, [...(w.get(k) ?? []), x.v]); } const W = [...w.values()], r: number[] = []; let z = 7; const rnd = () => (z = (z * 48271) % 2147483647) / 2147483647; for (let q = 0; q < 3000; q++) { let a = 0, n = 0; for (let i = 0; i < W.length; i++) { const x = W[Math.floor(rnd() * W.length)]!; a += x.reduce((p, u) => p + u, 0); n += x.length; } r.push(a / n); } r.sort((a, b) => a - b); return [r[75]!, r[2925]!]; };
  const pc = (n: number) => `${(n * 100).toFixed(2)}%`; say(`all: right ${pc(mean(rows.map((r) => +r.right)))} of ${rows.length}`);
  for (const [n, f] of [['at once', (r: Row) => r.w - MOVE.cost], ['an hour late', (r: Row) => r.late - MOVE.cost]] as const) { const d = byDay(c, f), [lo, hi] = spread(d); say(`sure, ${n}: ${c.length} calls on ${d.length} days, right ${pc(mean(c.map((r) => +r.right)))}, a call after costs ${pc(mean(c.map(f)))}, a day ${pc(mean(d.map((x) => x.v)))} (${pc(lo!)} to ${pc(hi!)})`); }
  const parts = [...new Set(c.map((r) => r.part))].map((k) => { const v = c.filter((r) => r.part === k); return { k, n: v.length, days: days(v), up: mean(v.map((r) => +(r.w > 0 === r.y > 0))), right: mean(v.map((r) => +r.right)), mean: mean(v.map((r) => r.w - MOVE.cost)) }; }); for (const p of parts) say(`  half-year ${p.k}: ${p.n} calls, ${p.days} days, up ${pc(p.up)}, right ${pc(p.right)}, after costs ${pc(p.mean)}`);
  const m = mean(rows.map((r) => r.real)), v = mean(rows.map((r) => (r.real - m) ** 2)), far = 1 - mean(rows.map((r) => (r.real - r.far) ** 2)) / v, plain = 1 - mean(rows.map((r) => (r.real - r.past) ** 2)) / v; say(`how far: foreseen ${pc(far)}, by yesterday ${pc(plain)}; ends within it ${pc(mean(rows.map((r) => +(Math.abs(r.end) <= Math.exp(r.far)))))}`);
  const end = g.t0 + g.n * HOUR, now = end, model = teach(s, now - MOVE.held * DAY, now)!, past: Past = { calls: c.length, days: days(c), right: +mean(c.map((r) => +r.right)).toFixed(4), mean: +mean(c.map((r) => r.w - MOVE.cost)).toFixed(5), parts: parts.length, lost: parts.filter((p) => p.mean < 0).length, far: +far.toFixed(4), plain: +plain.toFixed(4) };
  writeFileSync(out!, JSON.stringify({ ...model, past })); say(`written: ${model.samples} moments, sure from ${model.sure}`);
}
