import type { Candle, CandleSet, DeepPartial, Drawing, EngineConfig, NewsEvent, Signal, Timeframe, Trend } from './types.js';
import { TF_MS, mergeConfig } from './types.js';
import { atr as atrOf, ema, rsi as rsiOf } from './indicators.js';
import { alternate, findSwings, labelSwings, structureBreaks } from './structure.js';
import { findZones } from './zones.js';
import { findFvgs, findLiquidityPools, findOrderBlocks, findSweeps } from './smc.js';
import { clusterLevels, previousDay, previousWeek, sessionRanges } from './levels.js';
import { patternsAt, type Pattern } from './patterns.js';
import { confluence } from './confluence.js';
import { generateSignals, signalDrawings, type Rejection } from './signals.js';
import { swiftSignal } from './swiftSignal.js';
import { swiftStructure } from './swift.js';

export interface AnalyzeInput {
  candles: CandleSet;
  config?: DeepPartial<EngineConfig>;
  news?: NewsEvent[];
  /** Current spread in price units (for example 0.30 dollars). Leave out when unknown. */
  spread?: number;
}
export interface Analysis {
  symbol: string;
  /** The moment of the analysis: the close of the last entry-timeframe candle. Nothing after it was used. */
  time: number;
  trends: Partial<Record<Timeframe, Trend>>;
  bias: Trend;
  drawings: Drawing[];
  signals: Signal[];
  /** Why each direction produced no signal (empty when it did). Useful for showing "why not". */
  rejections: Rejection[];
  indicators: { atr: number; rsi: number; ema21: number; ema50: number; ema200: number };
  patterns: Pattern[];
  /** The Swift trend line (one point per candle, last 300): colour it by `dir`, and by `pending` while a reversal waits for confirmation. */
  overlays: { swift: Array<{ time: number; value: number; dir: 1 | -1; pending: boolean }> };
}

/** Keeps only candles that were fully closed at `time`. This is what makes the engine immune to lookahead, even if the caller passes the whole file. */
export function closedAt(c: Candle[] | undefined, tf: Timeframe, time: number): Candle[] {
  if (!c) return []; const ms = TF_MS[tf]; let n = c.length;
  while (n > 0 && c[n - 1]!.time + ms > time) n--;
  return c.slice(0, n);
}

/** Index of the last candle whose period had fully closed at `time`, or -1. Binary search: candles are sorted by open time. */
export function lastClosedIndex(c: Candle[], tf: Timeframe, time: number): number {
  const ms = TF_MS[tf]; let lo = 0, hi = c.length - 1, ans = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (c[mid]!.time + ms <= time) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
  return ans;
}

const empty = (cfg: EngineConfig, time: number): Analysis => ({ symbol: cfg.symbol, time, trends: {}, bias: 'range', drawings: [], signals: [], rejections: [], indicators: { atr: NaN, rsi: NaN, ema21: NaN, ema50: NaN, ema200: NaN }, patterns: [], overlays: { swift: [] } });

/**
 * The whole analysis, as a pure function. It decides "now" from the last candle of the entry timeframe it is given and ignores
 * everything that had not closed by then, so running it on a prefix of history gives exactly the same answer as running it
 * on the full file. Output is deterministic: the same input always gives the same drawings and signals.
 */
export function analyze(input: AnalyzeInput): Analysis {
  const cfg = mergeConfig(input.config);
  const entryAll = input.candles[cfg.entryTimeframe];
  if (!entryAll || entryAll.length === 0) return empty(cfg, 0);
  const lastEntry = entryAll[entryAll.length - 1]!; const now = lastEntry.time + TF_MS[cfg.entryTimeframe];
  const sets: Partial<Record<Timeframe, Candle[]>> = {};
  for (const tf of Object.keys(input.candles) as Timeframe[]) { const c = closedAt(input.candles[tf], tf, now); if (c.length) sets[tf] = c.slice(-cfg.lookback); }
  const c = sets[cfg.entryTimeframe] ?? []; const tf = cfg.entryTimeframe;
  if (c.length < 60) return { ...empty(cfg, now), trends: confluence(sets, cfg.biasTimeframe, cfg.swing.left, cfg.swing.right).trends };

  const last = c.length - 1;
  const atrS = atrOf(c, cfg.atrPeriod), closes = c.map((x) => x.close);
  const e21 = ema(closes, 21), e50 = ema(closes, 50), e200 = ema(closes, 200), rsiS = rsiOf(closes, 14);
  const a = atrS[last]!;
  const conf = confluence(sets, cfg.biasTimeframe, cfg.swing.left, cfg.swing.right);

  const rawSwings = findSwings(c, cfg.swing.left, cfg.swing.right), swings = alternate(rawSwings);
  const { breaks } = structureBreaks(c, swings);
  const zonesNow = findZones(c, atrS, cfg.zone, last), zonesBefore = findZones(c, atrS, cfg.zone, last - 1);
  const obs = findOrderBlocks(c, breaks), fvgs = findFvgs(c, cfg.fvgMinAtr * a);
  const pools = findLiquidityPools(c, rawSwings, cfg.equalLevelAtr * a), sweeps = findSweeps(c, rawSwings, pools);
  const levels = clusterLevels(rawSwings, cfg.levelClusterAtr * a);
  const d1 = sets.D1 ?? []; const pd = previousDay(d1), pw = previousWeek(d1, now), sess = sessionRanges(c, now, cfg.sessions);
  const patterns = patternsAt(c, last, 0.5 * a);

  const drawings: Drawing[] = []; const d = cfg.detectors;
  if (d.zones) {
    const strongest = zonesNow.filter((z) => !z.broken).sort((p, q) => q.strength - p.strength).slice(0, 8);
    for (const z of strongest) drawings.push({ type: 'zone', id: `zone:${tf}:${z.kind}:${z.from}`, kind: z.kind, side: z.kind === 'demand' ? 'bull' : 'bear', timeframe: tf, from: z.from, to: null, high: z.high, low: z.low, label: `${z.kind === 'demand' ? 'Demand' : 'Supply'} ${z.touches === 0 ? 'fresh' : 'tested ×' + z.touches} · ${z.strength}`, strength: z.strength, fresh: z.touches === 0 });
  }
  if (d.orderBlocks) for (const o of obs.filter((x) => !x.mitigated).slice(-4)) drawings.push({ type: 'zone', id: `ob:${tf}:${o.side}:${o.from}`, kind: 'orderBlock', side: o.side, timeframe: tf, from: o.from, to: null, high: o.high, low: o.low, label: `${o.side === 'bull' ? 'Bullish' : 'Bearish'} OB` });
  if (d.fvg) for (const g of fvgs.filter((x) => x.filled < 2).slice(-4)) drawings.push({ type: 'zone', id: `fvg:${tf}:${g.side}:${g.from}`, kind: 'fvg', side: g.side, timeframe: tf, from: g.from, to: null, high: g.high, low: g.low, label: `${g.side === 'bull' ? 'Bullish' : 'Bearish'} FVG${g.filled ? ' (partly filled)' : ''}` });
  if (d.structure) {
    for (const s of labelSwings(swings).filter((x) => x.label).slice(-10)) drawings.push({ type: 'label', id: `st:${tf}:${s.time}`, kind: 'structure', timeframe: tf, time: s.time, price: s.price, text: s.label! });
    for (const b of breaks.slice(-4)) drawings.push({ type: 'line', id: `brk:${tf}:${b.breakTime}`, kind: b.kind === 'BOS' ? 'bos' : 'choch', timeframe: tf, price: b.level, from: b.swingTime, to: b.breakTime, label: `${b.kind} ${b.direction === 'up' ? '↑' : '↓'}` });
  }
  if (d.liquidity) for (const p of pools.slice(-6)) drawings.push({ type: 'line', id: `liq:${tf}:${p.side}:${p.firstTime}`, kind: 'liquidity', timeframe: tf, price: p.price, from: p.firstTime, to: null, label: `Equal ${p.side} ×${p.count}${p.sweptIndex !== null ? ' (swept)' : ''}`, swept: p.sweptIndex !== null });
  if (d.levels) {
    for (const l of levels.slice(-6)) drawings.push({ type: 'line', id: `sr:${tf}:${Math.round(l.price * 100)}`, kind: l.price >= c[last]!.close ? 'resistance' : 'support', timeframe: tf, price: l.price, from: l.from, to: null, label: `${l.price >= c[last]!.close ? 'R' : 'S'} ×${l.touches}` });
    if (pd) { drawings.push({ type: 'line', id: 'pdh', kind: 'prevDay', timeframe: 'D1', price: pd.high, from: pd.from, to: null, label: 'PDH' }, { type: 'line', id: 'pdl', kind: 'prevDay', timeframe: 'D1', price: pd.low, from: pd.from, to: null, label: 'PDL' }); }
    if (pw) { drawings.push({ type: 'line', id: 'pwh', kind: 'prevWeek', timeframe: 'D1', price: pw.high, from: pw.from, to: null, label: 'PWH' }, { type: 'line', id: 'pwl', kind: 'prevWeek', timeframe: 'D1', price: pw.low, from: pw.from, to: null, label: 'PWL' }); }
    for (const s of sess) { const n = s.session === 'newyork' ? 'NY' : s.session === 'london' ? 'London' : 'Asia'; drawings.push({ type: 'line', id: `sess:${s.session}:${s.day}:h`, kind: 'session', timeframe: tf, price: s.high, from: s.from, to: s.complete ? s.to : null, label: `${n} high` }, { type: 'line', id: `sess:${s.session}:${s.day}:l`, kind: 'session', timeframe: tf, price: s.low, from: s.from, to: s.complete ? s.to : null, label: `${n} low` }); }
  }

  const smc = cfg.strategies.smc ? generateSignals({ cfg, candles: c, atr: a, rsi: rsiS[last]!, ema21: e21[last]!, ema50: e50[last]!, ema200: e200[last]!, zonesBefore, zonesNow, orderBlocks: obs, fvgs, pools, sweeps, swings, breaks, levels, prevDay: pd, prevWeek: pw, sessions: sess, patterns, trends: conf.trends, bias: conf.bias, news: input.news ?? [], spread: input.spread }) : { signals: [] as Signal[], rejections: [] as Rejection[] };
  const sw = cfg.strategies.swift ? swiftSignal(c, sets, cfg, input.news ?? [], input.spread) : null;
  const signals = [...smc.signals, ...(sw?.signal ? [sw.signal] : [])], rejections = smc.rejections;
  if (sw && cfg.detectors.structure) for (const b of swiftStructure(c, cfg.swiftConfig.pivotLen).slice(-3)) drawings.push({ type: 'line', id: `swift-brk:${tf}:${c[b.breakIndex]!.time}`, kind: b.kind === 'BOS' ? 'bos' : 'choch', timeframe: tf, price: b.level, from: c[b.pivotIndex]!.time, to: c[b.breakIndex]!.time, label: `${b.kind} ${b.direction === 'up' ? '↑' : '↓'} (Swift)` });
  for (const s of signals) drawings.push(...signalDrawings(s));
  return { symbol: cfg.symbol, time: now, trends: conf.trends, bias: conf.bias, drawings, signals, rejections, indicators: { atr: a, rsi: rsiS[last]!, ema21: e21[last]!, ema50: e50[last]!, ema200: e200[last]! }, patterns, overlays: { swift: sw?.line ?? [] } };
}
