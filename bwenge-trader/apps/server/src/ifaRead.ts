import { PatternScan, CHART_PATTERNS, type Candle } from '@bwenge/engine';

/**
 * How the IFA brain sees candles. The same code writes its lessons (brain/lessons.ts) and feeds it live, so what it learned from and what it meets are the
 * same numbers. Everything is measured in ATR, so gold, bitcoin and the euro look alike, and every number uses closed candles only.
 */
export const SEEN = 16, WINDOW = 256, /** Candles needed before the first one that can be read. */ WARM = 1000;
/** The trade it learns about: in at the close, stop 1.5 ATR, target 1.5 times that, out after 48 candles. The same as the bot's (MODEL_RULES). */
export const TRADE = { stopAtr: 1.5, rr: 1.5, bars: 48, /** Costs of a trade, in R. */ cost: 0.04 } as const;
export interface Read { /** SEEN numbers for each candle. */ x: Float32Array; atr: Float64Array }
const clip = (v: number, m = 5) => (v > m ? m : v < -m ? -m : v), TAU = 2 * Math.PI;

export function readCandles(c: Candle[]): Read {
  const n = c.length, x = new Float32Array(n * SEEN), atr = new Float64Array(n); let up = 0, down = 0;
  const sums = [20, 50, 200, 800].map((w) => ({ w, s: 0 })), av = { w: 200, s: 0 };
  const hi: Array<{ w: number; q: number[]; at: number }> = [96, 672].map((w) => ({ w, q: [], at: 0 })), lo = [96, 672].map((w) => ({ w, q: [] as number[], at: 0 }));
  for (let i = 0; i < n; i++) {
    const k = c[i]!, pc = c[i - 1]?.close ?? k.open, tr = Math.max(k.high, pc) - Math.min(k.low, pc), a = (atr[i] = i ? (atr[i - 1]! * 13 + tr) / 14 : tr) || 1e-9, o = i * SEEN, d = k.close - pc;
    up = (up * 13 + Math.max(0, d)) / 14; down = (down * 13 + Math.max(0, -d)) / 14; av.s += a; if (i >= av.w) av.s -= atr[i - av.w]!;
    x[o] = clip((k.close - k.open) / a); x[o + 1] = clip((k.high - Math.max(k.open, k.close)) / a); x[o + 2] = clip((Math.min(k.open, k.close) - k.low) / a); x[o + 3] = clip(d / a);
    x[o + 4] = clip(Math.log(a / (av.s / Math.min(i + 1, av.w))), 3);
    sums.forEach((m, j) => { m.s += k.close; if (i >= m.w) m.s -= c[i - m.w]!.close; x[o + 5 + j] = clip((k.close - m.s / Math.min(i + 1, m.w)) / a / 2 ** (j + 1)); });
    for (let j = 0; j < 2; j++) {
      const H = hi[j]!, L = lo[j]!; while (H.q.length > H.at && c[H.q[H.q.length - 1]!]!.high <= k.high) H.q.pop(); H.q.push(i); while (H.q[H.at]! <= i - H.w) H.at++; while (L.q.length > L.at && c[L.q[L.q.length - 1]!]!.low >= k.low) L.q.pop(); L.q.push(i); while (L.q[L.at]! <= i - L.w) L.at++;
      const top = c[H.q[H.at]!]!.high, low = c[L.q[L.at]!]!.low; x[o + 9 + j] = top > low ? (2 * (k.close - low)) / (top - low) - 1 : 0;
    }
    x[o + 11] = up + down > 0 ? (4 * up) / (up + down) - 2 : 0;
    const t = k.time / 86_400_000, day = (Math.floor(t) + 4) % 7; x[o + 12] = Math.sin(TAU * t); x[o + 13] = Math.cos(TAU * t); x[o + 14] = Math.sin((TAU * day) / 7); x[o + 15] = Math.cos((TAU * day) / 7);
  }
  return { x, atr };
}

/** What a buy (or sell) at the close of candle `j` came to, in R before costs. Null when the candles after it are missing or the market closed in between. */
export function outcomeAt(c: Candle[], j: number, atr: number, long: boolean): number | null {
  const last = c[j + TRADE.bars]; if (!last || !(atr > 0) || last.time - c[j]!.time > TRADE.bars * 900_000 * 1.5) return null; const d = long ? 1 : -1, entry = c[j]!.close, risk = atr * TRADE.stopAtr, stop = entry - d * risk, target = entry + d * risk * TRADE.rr;
  for (let k = j + 1; k <= j + TRADE.bars; k++) { const x = c[k]!; if (long ? x.low <= stop : x.high >= stop) return -1; if (long ? x.high >= target : x.low <= target) return TRADE.rr; } // both in one candle counts as the stop
  return Math.max(-1, Math.min(TRADE.rr, ((last.close - entry) * d) / risk));
}
/** Two bit masks for each candle: the shapes there, and those that broke on it. */
export function shapesAt(c: Candle[]): { there: Uint32Array; broke: Uint32Array } {
  const s = new PatternScan(), there = new Uint32Array(c.length), broke = new Uint32Array(c.length); c.forEach((x, i) => { for (const p of s.push(x)) { const b = 1 << CHART_PATTERNS.indexOf(p.name); there[i] = (there[i]! | b) >>> 0; if (p.stage === 'broke') broke[i] = (broke[i]! | b) >>> 0; } }); return { there, broke };
}
