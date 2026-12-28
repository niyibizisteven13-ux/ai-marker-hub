/**
 * Writes the lessons the IFA brain is trained on, from real candles. For each market: what every candle looked like, which of the twenty shapes were
 * there, and what a buy and a sell at its close came to. Use: node lessons.mjs <folder of .bin candles> <out folder>
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import type { Candle } from '@bwenge/engine';
import { outcomeAt, readCandles, SEEN, shapesAt } from '../src/ifaRead.js';
const [from, to] = process.argv.slice(2) as [string, string];
for (const f of readdirSync(from).filter((x) => x.endsWith('.bin')).sort()) {
  const raw = readFileSync(`${from}/${f}`), v = new Float64Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)), c: Candle[] = []; for (let i = 0; i < v.length; i += 6) c.push({ time: v[i]!, open: v[i + 1]!, high: v[i + 2]!, low: v[i + 3]!, close: v[i + 4]!, volume: v[i + 5]! } as Candle);
  const n = c.length, r = readCandles(c), s = shapesAt(c), W = SEEN + 6, out = new Float32Array(n * W), marks = new Uint32Array(n * 2), times = new Float64Array(n);
  // Prices are kept relative to the first one, so that 32 bits are enough.
  const p0 = c[0]!.close; for (let i = 0; i < n; i++) {
    out.set(r.x.subarray(i * SEEN, (i + 1) * SEEN), i * W); const k = c[i]!, a = r.atr[i]!, o = i * W + SEEN; out[o] = k.close / p0; out[o + 1] = k.high / p0; out[o + 2] = k.low / p0; out[o + 3] = a / p0; out[o + 4] = outcomeAt(c, i, a, true) ?? NaN; out[o + 5] = outcomeAt(c, i, a, false) ?? NaN; marks[2 * i] = s.there[i]!; marks[2 * i + 1] = s.broke[i]!; times[i] = k.time;
  }
  const name = f.slice(0, -4); writeFileSync(`${to}/${name}.x`, out); writeFileSync(`${to}/${name}.m`, marks); writeFileSync(`${to}/${name}.t`, times); console.log(name, n);
}
