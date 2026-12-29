import { readFileSync } from 'node:fs';
import { atr as atrOf, ema, TF_MS, type Candle } from '@bwenge/engine';
import { marketStatus, specOf } from '@bwenge/data';
import { DEFAULT_BREAKOUT, HOLD_BARS, plansFor, sessionKey, type BreakoutConfig } from './breakout.js';

/**
 * Replays the bot's own buy stops and sell stops on years of 5-minute candles, costs included: node dist/stop-lab.mjs BTCUSD candles.json
 * The plans come from breakout.ts, the same code that trades. Doubt goes against the bot: a candle that touches both orders, or the entry and
 * the stop, counts as a loss, and a target never counts in the candle that filled the order.
 */
export interface LabRule { name: string; cfg: Partial<BreakoutConfig>; /** Only orders with the average of this many H4 candles. */ trend?: number; /** Hold this many candles instead of the usual. */ hold?: number; /** Move the stop to the entry after this many R. */ even?: number; /** Follow the best price at this many ATR. */ trail?: number }
export interface LabTrade { at: number; side: 'buy' | 'sell'; r: number; costR: number; ses: string }
export const pack = (c: Candle[], ms: number): Candle[] => { const out: Candle[] = []; for (const x of c) { const t = Math.floor(x.time / ms) * ms, l = out.at(-1); if (l && l.time === t) { l.high = Math.max(l.high, x.high); l.low = Math.min(l.low, x.low); l.close = x.close; if (x.volume) l.volume = (l.volume ?? 0) + x.volume; } else out.push({ ...x, time: t }); } return out; };
export function replay(symbol: string, m5: Candle[], rule: LabRule): LabTrade[] {
  const spec = specOf(symbol), cfg = { ...DEFAULT_BREAKOUT, ...rule.cfg }, ms = TF_MS[cfg.tf], ref = pack(m5, ms), h4 = pack(m5, TF_MS.H4), line = rule.trend ? ema(h4.map((x) => x.close), rule.trend) : [], out: LabTrade[] = []; let j = 0, k = 0, busy = 0;
  const half = spec.spread / 2, slip = spec.slippage;
  for (let i = 300; i < ref.length; i++) {
    const t = ref[i]!.time + ms; if (t < busy) continue; if (spec.hours !== 'always' && !marketStatus(t).open) continue;
    while (j < m5.length && m5[j]!.time < t) j++; while (k + 1 < h4.length && h4[k + 1]!.time + TF_MS.H4 <= t) k++;
    const p = plansFor({ symbol, price: ref[i]!.close, spread: spec.spread, candles: ref.slice(Math.max(0, i - 110), i + 1), now: t }, cfg); if ('skip' in p) continue;
    const plan = p[0]!, up = rule.trend ? h4[k]!.close > (line[k] ?? NaN) : null, legs = plan.legs.filter((l) => up === null || (l.side === 'buy') === up); if (!legs.length) continue;
    let at = -1, leg = legs[0]!; for (let n = j; n < m5.length && m5[n]!.time < plan.expires; n++) { const b = m5[n]!, hit = legs.filter((l) => (l.side === 'buy' ? b.high + half >= l.entry : b.low - half <= l.entry)); if (hit.length) { at = n; leg = hit[0]!; if (hit.length > 1) at = -2 - n; break; } }
    if (at === -1) { busy = t + ms; continue; } const risk = Math.abs(leg.entry - leg.stop), s = leg.side === 'buy' ? 1 : -1, costR = (spec.spread + 2 * slip) / risk;
    if (at < -1) { const n = -2 - at; out.push({ at: m5[n]!.time, side: leg.side, r: -1 - (2 * slip) / risk, costR, ses: sessionKey(m5[n]!.time) }); busy = m5[n]!.time + 300_000; continue; }
    const first = m5[at]!, fill = s > 0 ? Math.max(leg.entry, first.open + half) + slip : Math.min(leg.entry, first.open - half) - slip, last = first.time + (rule.hold ?? HOLD_BARS) * ms; let stop = leg.stop, best = fill, exit = NaN, n = at;
    for (; n < m5.length; n++) {
      const b = m5[n]!, worst = s > 0 ? b.low - half : b.high + half, good = s > 0 ? b.high - half : b.low + half, open = b.open - s * half;
      if (s > 0 ? worst <= stop : worst >= stop) { exit = (n > at && (s > 0 ? open < stop : open > stop) ? open : stop) - s * slip; break; } if (n > at && (s > 0 ? good >= leg.target : good <= leg.target)) { exit = leg.target; break; }
      if (b.time >= last) { exit = b.close - s * half; break; } best = s > 0 ? Math.max(best, good) : Math.min(best, good);
      if (rule.even && (best - fill) * s >= rule.even * risk) stop = s > 0 ? Math.max(stop, fill) : Math.min(stop, fill); if (rule.trail) { const x = best - s * rule.trail * plan.atr; stop = s > 0 ? Math.max(stop, x) : Math.min(stop, x); }
    }
    if (!Number.isFinite(exit)) break; out.push({ at: first.time, side: leg.side, r: ((exit - fill) * s) / risk, costR, ses: sessionKey(first.time) }); busy = m5[n]!.time + 300_000;
  } return out;
}
export const score = (x: LabTrade[]) => { const n = x.length, sum = x.reduce((a, b) => a + b.r, 0), mean = n ? sum / n : 0, sd = Math.sqrt(x.reduce((a, b) => a + (b.r - mean) ** 2, 0) / Math.max(1, n - 1)), up = x.filter((t) => t.r > 0).reduce((a, b) => a + b.r, 0), dn = -x.filter((t) => t.r < 0).reduce((a, b) => a + b.r, 0); let top = 0, eq = 0, dd = 0; for (const t of x) { eq += t.r; top = Math.max(top, eq); dd = Math.max(dd, top - eq); } return { n, win: n ? x.filter((t) => t.r > 0).length / n : 0, mean, t: sd > 0 ? mean / (sd / Math.sqrt(n)) : 0, pf: dn ? up / dn : 0, dd, gross: n ? mean + x.reduce((a, b) => a + b.costR, 0) / n : 0 }; };
export const RULES: LabRule[] = (['M15', 'H1', 'H4'] as const).flatMap((tf): LabRule[] => { const base = { tf, minutes: 8 * TF_MS[tf] / 60_000, maxSpread: { XAUUSD: 99, BTCUSD: 999 } }; return [
  { name: `${tf} as now`, cfg: base }, { name: `${tf} trend`, cfg: base, trend: 50 }, { name: `${tf} no target`, cfg: { ...base, targetR: 10 } }, { name: `${tf} trend, no target`, cfg: { ...base, targetR: 10 }, trend: 50 }, { name: `${tf} trend, 3R`, cfg: { ...base, targetR: 3 }, trend: 50 },
  { name: `${tf} trend, trail 3`, cfg: { ...base, targetR: 10 }, trend: 50, trail: 3 }, { name: `${tf} trend, even 1`, cfg: base, trend: 50, even: 1 }, { name: `${tf} trend, buffer 0.4`, cfg: { ...base, bufferAtr: 0.4 }, trend: 50 }, { name: `${tf} trend, no asia`, cfg: { ...base, sessions: { asia: false, london: true, newyork: true } }, trend: 50 },
]; }).concat(((): LabRule[] => { const h4 = { tf: 'H4' as const, minutes: 1920, targetR: 10, maxSpread: { XAUUSD: 99, BTCUSD: 999 } }; return [
  { name: 'far half day', cfg: h4, hold: 12 }, { name: 'far 4 days', cfg: h4, hold: 24 }, { name: 'far 16 days', cfg: h4, hold: 96 }, { name: 'far trend 200', cfg: h4, trend: 200 }, { name: 'far buffer 0.4', cfg: { ...h4, bufferAtr: 0.4 } }, { name: 'far buffer 0.8', cfg: { ...h4, bufferAtr: 0.8 } },
  { name: 'far short wait', cfg: { ...h4, minutes: 720 } }, { name: 'far trail 4', cfg: h4, trail: 4 }, { name: 'far inside bar', cfg: { ...h4, candle: 'inside' as const } }, { name: 'far 20 candles', cfg: { ...h4, candle: 'range' as const, bars: 20 } }, { name: 'far 50 candles', cfg: { ...h4, candle: 'range' as const, bars: 50 } },
]; })());
if (process.argv[1]?.endsWith('stop-lab.mjs')) {
  const [symbol, file, only] = process.argv.slice(2), all = (JSON.parse(readFileSync(file!, 'utf8')) as number[][]).map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 0 }) as Candle).filter((x) => specOf(symbol!).hours === 'always' || marketStatus(x.time).open), cut = Date.UTC(2025, 0, 1);
  console.log(`${symbol}, ${all.length} candles. Chosen on the years before 2025, checked on 2025 and 2026.`);
  for (const r of RULES.filter((x) => !only || x.name.startsWith(only))) { const t = replay(symbol!, all, r), f = (x: LabTrade[]) => { const s = score(x); return `${String(s.n).padStart(5)} trades ${(s.win * 100).toFixed(0)}% ${s.mean >= 0 ? '+' : ''}${s.mean.toFixed(3)}R t${s.t.toFixed(1)} pf${s.pf.toFixed(2)} dd${s.dd.toFixed(0)} gross${s.gross.toFixed(2)}`; }; console.log(r.name.padEnd(24), '| before', f(t.filter((x) => x.at < cut)), '| after', f(t.filter((x) => x.at >= cut))); }
}
