import type { Candle, CandleSet, Drawing, Timeframe, Trend } from './types.js';
import { adx, atr, ema, macd, rsi } from './indicators.js';
import { alternate, findSwings, structureBreaks, trendFromSwings, trendOf, type Swing } from './structure.js';
import { clusterLevels, previousDay, previousWeek } from './levels.js';
import { patternsAt } from './patterns.js';
import { checklist, checklistLine, sideFrom, weekTrend } from './checklist.js';

/**
 * A technical read of the market the way a careful chart analyst does it, but measured: for each timeframe the trend and structure, the moving-average stack,
 * momentum (RSI, MACD), trend strength (ADX), volatility, where price sits in its range, candle patterns and divergences; then the nearest support and resistance,
 * a Fibonacci map of the latest swing, an overall bias with the reasons behind it, and the price that would prove the idea wrong. Pure and deterministic.
 */
export interface TfRead {
  tf: Timeframe; trend: Trend; structure: 'HH-HL' | 'LH-LL' | 'mixed'; lastBreak: { kind: 'BOS' | 'CHoCH'; direction: 'up' | 'down'; level: number; barsAgo: number } | null;
  emaStack: 'bull' | 'bear' | 'mixed'; aboveEma200: boolean | null; ema20: number; ema50: number; rsi: number; rsiState: 'overbought' | 'oversold' | 'bullish' | 'bearish' | 'neutral';
  macdHist: number; macdRising: boolean; adx: number | null; adxState: 'trending' | 'weak' | 'ranging' | 'unknown'; atr: number; atrPct: number; volatility: 'compressing' | 'normal' | 'expanding'; volRatio: number;
  rangePos: number; patterns: string[]; divergence: 'bull' | 'bear' | null; score: number;
}
export interface TechLevel { price: number; touches: number; kind: 'support' | 'resistance'; source: string }
export interface Fib { direction: 'up' | 'down'; from: number; to: number; levels: Array<{ ratio: number; price: number }>; extension: number }
export interface TechRead {
  time: number; price: number; tfs: TfRead[]; bias: { score: number; label: 'bullish' | 'bearish' | 'neutral'; confidence: number; reasons: string[] };
  regime: 'trending' | 'ranging' | 'volatile'; levels: TechLevel[]; fib: Fib | null; invalidation: number | null; /** From the daily candles, null with less than half a year of them. */ week: Trend | null; summary: string[]; text: string; drawings: Drawing[];
}
const W: Partial<Record<Timeframe, number>> = { D1: 0.25, H4: 0.3, H1: 0.3, M15: 0.15, M5: 0.1 };
const ORDER: Timeframe[] = ['D1', 'H4', 'H1', 'M15', 'M5'];
const r2 = (n: number) => Math.round(n * 100) / 100, at = (digits: number) => (n: number) => Number(n.toFixed(digits)), last = <T>(a: T[]) => a[a.length - 1]!;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function readTf(tf: Timeframe, c: Candle[], px: (n: number) => number): TfRead | null {
  if (c.length < 60) return null; const closes = c.map((x) => x.close), price = last(closes), a = atr(c, 14), atrNow = last(a), atrAvg = a.slice(-50).filter((v) => !Number.isNaN(v)); if (Number.isNaN(atrNow) || !atrAvg.length) return null;
  const e20 = last(ema(closes, 20)), e50 = last(ema(closes, 50)), e200 = c.length >= 200 ? last(ema(closes, 200)) : NaN, rs = rsi(closes, 14), rsiNow = last(rs), m = macd(closes), h = m.hist.filter((v) => !Number.isNaN(v)), ax = adx(c, 14), adxNow = last(ax);
  const swings = alternate(findSwings(c, 3, 3)), trend = trendOf(c), tfs = trendFromSwings(swings), { breaks } = structureBreaks(c, swings), lb = breaks.length ? last(breaks) : null;
  const stack: TfRead['emaStack'] = price > e20 && e20 > e50 ? 'bull' : price < e20 && e20 < e50 ? 'bear' : 'mixed';
  const hist = h.length ? last(h) : 0, rising = h.length > 1 ? last(h) > h[h.length - 2]! : false, volRatio = atrNow / (atrAvg.reduce((x, y) => x + y, 0) / atrAvg.length);
  const win = c.slice(-100), hi = Math.max(...win.map((x) => x.high)), lo = Math.min(...win.map((x) => x.low));
  const pats: string[] = []; for (let i = c.length - 3; i < c.length; i++) for (const p of patternsAt(c, i, atrNow * 0.3)) pats.push(`${p.direction === 'bull' ? 'bullish' : p.direction === 'bear' ? 'bearish' : ''} ${p.name.replace('_', ' ')}`.trim());
  // Divergence: price makes a lower low while RSI makes a higher low (bullish), or a higher high with a lower RSI high (bearish), on the last two swings.
  let divergence: TfRead['divergence'] = null; const lows = swings.filter((s) => s.type === 'low').slice(-2), highs = swings.filter((s) => s.type === 'high').slice(-2);
  if (lows.length === 2 && c.length - lows[1]!.index < 40 && lows[1]!.price < lows[0]!.price && rs[lows[1]!.index]! > rs[lows[0]!.index]!) divergence = 'bull';
  else if (highs.length === 2 && c.length - highs[1]!.index < 40 && highs[1]!.price > highs[0]!.price && rs[highs[1]!.index]! < rs[highs[0]!.index]!) divergence = 'bear';
  const adxState: TfRead['adxState'] = Number.isNaN(adxNow) ? 'unknown' : adxNow >= 25 ? 'trending' : adxNow < 18 ? 'ranging' : 'weak';
  const trendScore = trend === 'up' ? 1 : trend === 'down' ? -1 : 0, stackScore = stack === 'bull' ? 1 : stack === 'bear' ? -1 : 0, strength = adxState === 'ranging' ? 0.5 : 1;
  return { tf, trend, structure: tfs === 'up' ? 'HH-HL' : tfs === 'down' ? 'LH-LL' : 'mixed', lastBreak: lb ? { kind: lb.kind, direction: lb.direction, level: px(lb.level), barsAgo: c.length - 1 - lb.breakIndex } : null, emaStack: stack, aboveEma200: Number.isNaN(e200) ? null : price > e200, ema20: px(e20), ema50: px(e50),
    rsi: r2(rsiNow), rsiState: rsiNow >= 70 ? 'overbought' : rsiNow <= 30 ? 'oversold' : rsiNow >= 55 ? 'bullish' : rsiNow <= 45 ? 'bearish' : 'neutral', macdHist: px(hist), macdRising: rising, adx: Number.isNaN(adxNow) ? null : r2(adxNow), adxState, atr: px(atrNow), atrPct: r2((atrNow / price) * 100),
    volatility: volRatio > 1.3 ? 'expanding' : volRatio < 0.75 ? 'compressing' : 'normal', volRatio: r2(volRatio), rangePos: r2(hi > lo ? (price - lo) / (hi - lo) : 0.5), patterns: [...new Set(pats)], divergence, score: r2((0.6 * trendScore + 0.4 * stackScore) * strength) };
}

function fibOf(swings: Swing[], atrNow: number, px: (n: number) => number): Fib | null {
  for (let i = swings.length - 1; i >= 1; i--) {
    const b = swings[i]!, a = swings[i - 1]!; if (a.type === b.type || Math.abs(b.price - a.price) < 1.5 * atrNow) continue;
    const up = b.type === 'high', hi = up ? b.price : a.price, lo = up ? a.price : b.price, span = hi - lo;
    return { direction: up ? 'up' : 'down', from: a.price, to: b.price, levels: [0.382, 0.5, 0.618, 0.786].map((ratio) => ({ ratio, price: px(up ? hi - span * ratio : lo + span * ratio) })), extension: px(up ? lo + span * 1.272 : hi - span * 1.272) };
  } return null;
}

/** `digits`: decimals in this market's prices. */
export function technicalRead(sets: CandleSet, now: number, digits = 2): TechRead | null {
  const px = at(digits);
  const reads = ORDER.map((tf) => (sets[tf] ? readTf(tf, sets[tf]!, px) : null)).filter((x): x is TfRead => !!x); if (reads.length < 2) return null;
  const base = sets.H1 && sets.H1.length >= 60 ? sets.H1 : sets[reads[reads.length - 1]!.tf]!, ref = reads.find((r) => r.tf === 'H1') ?? reads[Math.floor(reads.length / 2)]!;
  const entryC = sets.M15 ?? sets.M5 ?? base, price = last(entryC).close;
  // Bias: a weighted vote of the timeframes, nudged by momentum on the main one.
  const wsum = reads.reduce((a, r) => a + (W[r.tf] ?? 0.1), 0); let score = (reads.reduce((a, r) => a + (W[r.tf] ?? 0.1) * r.score, 0) / wsum) * 100;
  const rsiPush = clamp((ref.rsi - 50) / 20, -1, 1) * 8, macdPush = (ref.macdHist > 0 ? 1 : ref.macdHist < 0 ? -1 : 0) * (ref.macdRising === (ref.macdHist > 0) ? 4 : 2); score = clamp(score + rsiPush + macdPush, -100, 100);
  const label: TechRead['bias']['label'] = score >= 25 ? 'bullish' : score <= -25 ? 'bearish' : 'neutral', sign = Math.sign(score);
  const agree = reads.filter((r) => Math.sign(r.score) === sign && sign !== 0).length / reads.length, conf = Math.round(clamp(agree * 70 + Math.min(ref.adx ?? 0, 40) / 40 * 30, 0, 100));
  const regime: TechRead['regime'] = ref.volatility === 'expanding' && ref.adxState !== 'trending' ? 'volatile' : ref.adxState === 'trending' ? 'trending' : ref.adxState === 'ranging' ? 'ranging' : reads.some((r) => r.adxState === 'trending') ? 'trending' : 'ranging';
  // Levels from the swings of H4 and H1, plus yesterday's and last week's range.
  const levels: TechLevel[] = []; const atrBase = ref.atr || last(atr(base, 14));
  for (const tf of ['H4', 'H1'] as const) { const c = sets[tf]; if (!c || c.length < 60) continue; for (const l of clusterLevels(alternate(findSwings(c.slice(-300), 3, 3)), 0.3 * atrBase, 2)) levels.push({ price: px(l.price), touches: l.touches, kind: l.price < price ? 'support' : 'resistance', source: tf }); }
  const pd = sets.D1 ? previousDay(sets.D1) : null, pw = sets.D1 ? previousWeek(sets.D1, now) : null;
  for (const [name, r] of [['yesterday', pd], ['last week', pw]] as const) if (r) { levels.push({ price: px(r.high), touches: 1, kind: r.high < price ? 'support' : 'resistance', source: `${name} high` }, { price: px(r.low), touches: 1, kind: r.low < price ? 'support' : 'resistance', source: `${name} low` }); }
  const near = (k: TechLevel['kind']) => levels.filter((l) => l.kind === k).sort((a, b) => Math.abs(a.price - price) - Math.abs(b.price - price)).filter((l, i, all) => all.findIndex((x) => Math.abs(x.price - l.price) < 0.2 * atrBase) === i).slice(0, 3);
  const sup = near('support'), res = near('resistance'), picked = [...sup, ...res];
  const swingsH1 = alternate(findSwings(base.slice(-300), 3, 3)), fib = fibOf(swingsH1, atrBase, px);
  const lastLow = [...swingsH1].reverse().find((s) => s.type === 'low'), lastHigh = [...swingsH1].reverse().find((s) => s.type === 'high');
  // Where to look, and where the idea is dead. The two belong together: the pullback zone of a swing in the same direction fails at the start of that swing, a level fails behind the next one.
  const side = label === 'bullish' ? 1 : label === 'bearish' ? -1 : 0, zone = side && fib && fib.direction === (side > 0 ? 'up' : 'down') && (fib.levels[2]!.price - price) * side < 0 ? fib : null, wait = side ? (side > 0 ? sup : res)[0]?.price ?? null : null;
  const invalidation = !side ? null : zone ? zone.from : [side > 0 ? lastLow?.price : lastHigh?.price, ...(side > 0 ? sup : res).map((l) => l.price)].find((p): p is number => p !== undefined && ((wait ?? price) - p) * side > 0) ?? null;
  // Words.
  const T = (t: Trend) => (t === 'up' ? 'up' : t === 'down' ? 'down' : 'sideways'), tfLine = reads.map((r) => `${r.tf} ${T(r.trend)}`).join(', ');
  const reasons: string[] = []; const nm = reads.filter((r) => r.trend !== 'range'); const ups = nm.filter((r) => r.trend === 'up').map((r) => r.tf), downs = nm.filter((r) => r.trend === 'down').map((r) => r.tf);
  if (ups.length) reasons.push(`${ups.join(', ')} trend up (higher highs and lows)`); if (downs.length) reasons.push(`${downs.join(', ')} trend down (lower highs and lows)`);
  if (ref.emaStack !== 'mixed') reasons.push(`${ref.tf} averages stacked ${ref.emaStack === 'bull' ? 'up' : 'down'} (price, 20, 50)`);
  reasons.push(`RSI ${ref.rsi} is ${ref.rsiState}`); reasons.push(`MACD is ${ref.macdHist >= 0 ? 'above' : 'below'} zero and ${ref.macdRising ? 'rising' : 'falling'}`);
  const summary: string[] = [];
  summary.push(`Trend: ${tfLine}.${ref.lastBreak ? ` Last ${ref.tf} structure break: ${ref.lastBreak.kind} ${ref.lastBreak.direction} at ${ref.lastBreak.level}, ${ref.lastBreak.barsAgo} candles ago.` : ''}`);
  const m15 = reads.find((r) => r.tf === 'M15'), higher = reads.filter((r) => r.tf === 'H4' || r.tf === 'H1'); if (m15 && higher.length && higher.every((r) => r.trend === 'down') && m15.trend === 'up') summary.push('M15 is bouncing inside a higher-timeframe downtrend: a pullback, not a reversal, until H1 breaks structure up.'); if (m15 && higher.length && higher.every((r) => r.trend === 'up') && m15.trend === 'down') summary.push('M15 is pulling back inside a higher-timeframe uptrend: a dip to watch, not a reversal, until H1 breaks structure down.');
  summary.push(`Momentum (${ref.tf}): RSI ${ref.rsi} (${ref.rsiState}), MACD ${ref.macdHist >= 0 ? 'above' : 'below'} zero and ${ref.macdRising ? 'rising' : 'falling'}${ref.divergence ? `; ${ref.divergence === 'bull' ? 'bullish' : 'bearish'} RSI divergence` : ''}.`);
  summary.push(`Strength: ADX ${ref.adx ?? 'n/a'} (${ref.adxState}). Volatility: ${ref.volatility}, ATR ${ref.atr} (${ref.volRatio}x its normal).`);
  summary.push(`Location: price is at ${Math.round(ref.rangePos * 100)}% of the recent ${ref.tf} range (${ref.rangePos > 0.66 ? 'premium: favours sells over buys' : ref.rangePos < 0.34 ? 'discount: favours buys over sells' : 'middle'}).`);
  if (sup.length || res.length) summary.push(`Nearest support ${sup.length ? sup.map((l) => `${l.price}${l.touches > 1 ? ` (${l.touches} touches)` : ` (${l.source})`}`).join(', ') : 'none'}; resistance ${res.length ? res.map((l) => `${l.price}${l.touches > 1 ? ` (${l.touches} touches)` : ` (${l.source})`}`).join(', ') : 'none'}.`);
  if (fib) summary.push(`Fibonacci of the latest ${ref.tf === 'H1' ? 'H1' : 'H1'} swing (${fib.direction === 'up' ? 'up' : 'down'} leg ${px(fib.from)} to ${px(fib.to)}): ${fib.levels.map((l) => `${Math.round(l.ratio * 1000) / 10}% ${l.price}`).join(', ')}; 127.2% extension ${fib.extension}.`);
  const pats = reads.filter((r) => r.patterns.length).map((r) => `${r.tf}: ${r.patterns.join(', ')}`); if (pats.length) summary.push(`Recent candle patterns: ${pats.join('; ')}.`);
  const plan = label === 'bullish' ? `Plan: bias is bullish (${Math.round(score)}). Look for buys on a pullback${zone ? ` into the 50–61.8% zone (${zone.levels[1]!.price}–${zone.levels[2]!.price})` : sup[0] ? ` toward ${sup[0].price}` : ''}; the idea fails below ${invalidation ?? 'the last swing low'}.` : label === 'bearish' ? `Plan: bias is bearish (${Math.round(score)}). Look for sells on a bounce${zone ? ` into the 50–61.8% zone (${zone.levels[1]!.price}–${zone.levels[2]!.price})` : res[0] ? ` toward ${res[0].price}` : ''}; the idea fails above ${invalidation ?? 'the last swing high'}.` : `Plan: no clear bias (${Math.round(score)}). The timeframes disagree or the market is ranging: wait for a break of ${res[0]?.price ?? 'resistance'} or ${sup[0]?.price ?? 'support'} before taking a side.`;
  summary.push(plan);
  const drawings: Drawing[] = [...picked.map((l, i): Drawing => ({ type: 'line', id: `ta-sr-${i}`, kind: l.kind, timeframe: 'H1', price: l.price, from: now - 80 * 3_600_000, to: null, label: `${l.kind === 'support' ? 'S' : 'R'} ${l.price}${l.touches > 1 ? ` ×${l.touches}` : ''}` })), ...(fib ? fib.levels.map((l): Drawing => ({ type: 'line', id: `ta-fib-${Math.round(l.ratio * 1000)}`, kind: 'session', timeframe: 'H1', price: l.price, from: now - 60 * 3_600_000, to: null, label: `Fib ${Math.round(l.ratio * 1000) / 10}%` })) : [])];
  const text = [`TECHNICAL READ (${new Date(now).toISOString().slice(0, 16).replace('T', ' ')} UTC, price ${px(price)}): bias ${label} (${Math.round(score)}/100, confidence ${conf}%), regime ${regime}.`, ...summary, `Why: ${reasons.join('; ')}.`].join('\n'), week = sets.D1 ? weekTrend(sets.D1) : null;
  const out: TechRead = { time: now, price: px(price), tfs: reads, bias: { score: Math.round(score), label, confidence: conf, reasons }, regime, levels: picked, fib, invalidation: invalidation === null ? null : px(invalidation), week, summary, text, drawings };
  if (week) out.text += `\nWeekly trend: ${T(week)}.`; const day = sideFrom(out); if (day) out.text += `\n${checklistLine(checklist(out, day, now))}`; return out;
}
