import { readFileSync, writeFileSync } from 'node:fs';
import { chancesOf, closedIndex, forecastFeatures, logLoss, outcomeAfter, prepare, shiftOf, straightness, trainForecast, trendAt, type Candle, type Case, type ForecastModel } from '@bwenge/engine';
import { pack } from './stopLab.js';

/**
 * Tests the market state and trains the chances on years of 5-minute candles: node dist/market-lab.mjs XAUUSD candles.json [model.json]
 * Trained on the years before 2025, judged on 2025 and later. The same code reads the live market (regime.ts, forecast.ts).
 */
const HOUR = 3_600_000, CUT = Date.UTC(2025, 0, 1), pct = (n: number) => `${(n * 100).toFixed(0)}%`;
export const setsOf = (c: Candle[]) => ({ M15: pack(c, HOUR / 4), H1: pack(c, HOUR), H4: pack(c, 4 * HOUR), D1: pack(c, 24 * HOUR) });
export function casesOf(c: Candle[], every = 8): Case[] {
  const sets = setsOf(c), p = prepare(sets), m = sets.M15, out: Case[] = []; for (let i = 500; i < m.length; i += every) { const t = m[i]!.time + HOUR / 4, f = forecastFeatures(p, t); if (!f) continue; const y = outcomeAfter(m, i + 1, t, f.price, f.unit, t + 24 * HOUR, m.at(-1)!.time); if (y !== null) out.push({ x: f.x, y, t }); } return out;
}
export function fitAndJudge(cases: Case[], cut: number, hold: number): ForecastModel { const m = trainForecast(cases.filter((x) => x.t < cut - 24 * HOUR), 300, hold), late = cases.filter((x) => x.t >= cut); return { ...m, test: { n: late.length, own: logLoss(late.map((x) => ({ p: chancesOf(m, x.x), y: x.y }))), plain: logLoss(late.map((x) => ({ p: m.base, y: x.y }))) } }; }
/** After the 15 minute chart breaks against the four hour trend: how often does the four hour chart turn too, by how straight that trend was? */
export function turns(c: Candle[]): Array<{ t: number; straight: number; turned: boolean }> {
  const p = prepare(setsOf(c)), m = p.M15!, h = p.H4!; return m.breaks.flatMap((b) => { const t = b.breakTime + m.ms, i = closedIndex(h, t); if (b.kind !== 'CHoCH' || i < 30) return []; const main = trendAt(h, i); if (main === 'range' || main === b.direction) return []; const next = h.breaks.find((x) => x.breakTime + h.ms > t); return next ? [{ t, straight: straightness(h.c, i, 24), turned: next.direction === shiftOf(p, b, null, b.direction, t).dir }] : []; });
}
if (process.argv[1]?.endsWith('market-lab.mjs')) {
  const [symbol, file, out] = process.argv.slice(2), all = (JSON.parse(readFileSync(file!, 'utf8')) as number[][]).map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 0 }) as Candle).filter((x) => symbol !== 'XAUUSD' || ![0, 6].includes(new Date(x.time).getUTCDay()));
  const cs = casesOf(all), m = fitAndJudge(cs, CUT, symbol === 'XAUUSD' ? 0.1 : 0.003), late = cs.filter((x) => x.t >= CUT).map((x) => ({ p: chancesOf(m, x.x), y: x.y, t: x.t })), week = late.filter((x) => ![0, 5, 6].includes(new Date(x.t).getUTCDay())), sided = late.filter((x) => x.y < 2);
  console.log(`${symbol}: ${cs.length} moments, ${m.test.n} of them unseen. Error ${m.test.own.toFixed(4)}, averages ${m.test.plain.toFixed(4)}. Monday to Thursday ${logLoss(week).toFixed(4)}, averages ${logLoss(week.map((x) => ({ p: m.base, y: x.y }))).toFixed(4)}. The right side in ${pct(sided.filter((x) => (x.p[0] > x.p[1]) === (x.y === 0)).length / sided.length)}.`);
  (['up', 'down', 'quiet'] as const).forEach((n, y) => { const o = [...late].sort((a, b) => a.p[y]! - b.p[y]!); console.log(`  ${n}: ${[0, 1, 2, 3, 4].map((k) => { const z = o.slice(Math.floor((k * o.length) / 5), Math.floor(((k + 1) * o.length) / 5)); return `said ${pct(z.reduce((a, v) => a + v.p[y]!, 0) / z.length)}, came ${pct(z.filter((v) => v.y === y).length / z.length)}`; }).join(' | ')}`); });
  for (const [n, lo, hi] of [['choppy', 0, 0.15], ['between', 0.15, 0.35], ['straight', 0.35, 2]] as const) { const v = turns(all).filter((x) => x.straight >= lo && x.straight < hi), f = (q: typeof v) => `${q.length} times, turned ${pct(q.filter((x) => x.turned).length / Math.max(1, q.length))}`; console.log(`  break against a ${n} trend: before 2025 ${f(v.filter((x) => x.t < CUT))}, after ${f(v.filter((x) => x.t >= CUT))}`); }
  if (out) { const r = (n: number) => +n.toFixed(4); writeFileSync(out, JSON.stringify({ w: m.w.map((w) => w.map(r)), mean: m.mean.map(r), dev: m.dev.map(r), base: m.base.map(r), test: { n: m.test.n, own: r(m.test.own), plain: r(m.test.plain) } })); }
}
