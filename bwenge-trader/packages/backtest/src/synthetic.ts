import type { Candle } from '@bwenge/engine';

/** Small seeded random generator so the same seed always gives the same chart. */
export function mulberry32(seed: number) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/**
 * A SYNTHETIC gold-like M5 series for smoke tests and demos: regime-switching trend, session-dependent volatility, weekends closed.
 * It is NOT real market data. Backtest results on it say nothing about real performance.
 */
export function generateSyntheticGold(opts: { days: number; seed?: number; start?: number; startPrice?: number } = { days: 60 }): Candle[] {
  const rnd = mulberry32(opts.seed ?? 7); const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const start = opts.start ?? Date.UTC(2024, 0, 1); const out: Candle[] = []; let price = opts.startPrice ?? 2050; let drift = 0, regimeLeft = 0;
  for (let t = start; t < start + opts.days * 86_400_000; t += 300_000) {
    const d = new Date(t); const dow = d.getUTCDay(), h = d.getUTCHours();
    if (dow === 6 || (dow === 0 && h < 22) || (dow === 5 && h >= 22)) continue;
    if (regimeLeft <= 0) { drift = (rnd() - 0.5) * 0.35; regimeLeft = 40 + Math.floor(rnd() * 160); } regimeLeft--;
    const vol = (h >= 7 && h < 17 ? 0.9 : h >= 12 && h < 21 ? 0.8 : 0.4) * (0.9 + rnd() * 0.3);
    const open = price; let hi = open, lo = open, close = open; const steps = 6;
    for (let i = 0; i < steps; i++) { close += drift / steps + (gauss() * vol) / Math.sqrt(steps) * 0.9; hi = Math.max(hi, close); lo = Math.min(lo, close); }
    const r = (n: number) => Math.round(n * 100) / 100; out.push({ time: t, open: r(open), high: r(hi + rnd() * 0.15), low: r(lo - rnd() * 0.15), close: r(close), volume: Math.round(100 + rnd() * 400) }); price = close;
  }
  return out;
}
