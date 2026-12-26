import { specOf } from '@bwenge/data';
import { atr as atrOf, ema, type Candle, type Timeframe } from '@bwenge/engine';

const rsi = (c: Candle[], n = 14): number | null => { if (c.length <= n) return null; let up = 0, down = 0; for (let i = 1; i <= n; i++) { const d = c[i]!.close - c[i - 1]!.close; if (d > 0) up += d; else down -= d; } up /= n; down /= n; for (let i = n + 1; i < c.length; i++) { const d = c[i]!.close - c[i - 1]!.close; up = (up * (n - 1) + Math.max(d, 0)) / n; down = (down * (n - 1) + Math.max(-d, 0)) / n; } return down === 0 ? (up === 0 ? 50 : 100) : 100 - 100 / (1 + up / down); };
/** Candles where price turned: a high or low that three candles on each side did not pass. Newest first. */
const swings = (c: Candle[], side: 'high' | 'low') => { const out: Array<{ price: number; time: number }> = []; for (let i = c.length - 4; i >= 3 && out.length < 4; i--) { const v = c[i]![side]; if ([1, 2, 3].every((k) => (side === 'high' ? v >= c[i - k]!.high && v > c[i + k]!.high : v <= c[i - k]!.low && v < c[i + k]!.low))) out.push({ price: v, time: c[i]!.time }); } return out; };

/** One market on one timeframe, measured from its real closed candles, as text the AI can quote. */
export function candleText(symbol: string, tf: Timeframe, c: Candle[], rows = 20): string {
  const sp = specOf(symbol), f = (n: number) => n.toFixed(sp.decimals), day = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' '), last = c[c.length - 1]; if (!last) return `No ${tf} candles for ${sp.name} right now.`;
  const closes = c.map((x) => x.close), avg = (n: number) => { const e = closes.length >= n ? ema(closes, n).at(-1) : undefined; return e === undefined ? null : `EMA${n} ${f(e)} (price ${last.close >= e ? 'above' : 'below'})`; }, look = c.slice(-100), hi = Math.max(...look.map((x) => x.high)), lo = Math.min(...look.map((x) => x.low)), a = atrOf(c, 14).at(-1), r = rsi(c), first = look[0]!;
  return [`${sp.name} (${sp.id}) ${tf}, ${c.length} closed candles, newest opened ${day(last.time)} UTC. Last close ${f(last.close)}.`,
    `Last ${look.length} candles: ${(((last.close - first.open) / first.open) * 100).toFixed(2)}%, high ${f(hi)}, low ${f(lo)}, price at ${hi > lo ? Math.round(((last.close - lo) / (hi - lo)) * 100) : 50}% of that range.`,
    [avg(20), avg(50), avg(200), r === null ? null : `RSI14 ${r.toFixed(0)}`, a ? `ATR14 ${f(a)}` : null].filter(Boolean).join('. '),
    `Swing highs: ${swings(c, 'high').map((s) => `${f(s.price)} (${day(s.time)})`).join(', ') || 'none'}. Swing lows: ${swings(c, 'low').map((s) => `${f(s.price)} (${day(s.time)})`).join(', ') || 'none'}.`,
    'Time, open, high, low, close:', ...c.slice(-Math.min(40, Math.max(5, rows))).map((x) => `${day(x.time)} ${f(x.open)} ${f(x.high)} ${f(x.low)} ${f(x.close)}`)].join('\n');
}
