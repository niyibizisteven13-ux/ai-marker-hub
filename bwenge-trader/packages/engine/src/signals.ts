import type { Candle, Direction, Drawing, EngineConfig, NewsEvent, Signal, Timeframe, Trend } from './types.js';
import { TF_MS } from './types.js';
import type { Zone } from './zones.js';
import type { Fvg, LiquidityPool, OrderBlock, Sweep } from './smc.js';
import type { Level, Range, SessionRange } from './levels.js';
import { sessionsAt } from './levels.js';
import type { Pattern } from './patterns.js';
import type { StructureBreak, Swing } from './structure.js';
import { agrees } from './confluence.js';
import { newsBlock, spreadProblem } from './filters.js';
import { freezeSignal, hashId } from './signalState.js';

export interface SignalContext {
  cfg: EngineConfig; candles: Candle[]; atr: number; rsi: number; ema21: number; ema50: number; ema200: number;
  /** Zones as they stood BEFORE the last candle (so a tap by the last candle can be judged fresh or tested). */
  zonesBefore: Zone[]; zonesNow: Zone[]; orderBlocks: OrderBlock[]; fvgs: Fvg[]; pools: LiquidityPool[]; sweeps: Sweep[];
  swings: Swing[]; breaks: StructureBreak[]; levels: Level[]; prevDay: Range | null; prevWeek: Range | null; sessions: SessionRange[];
  patterns: Pattern[]; trends: Partial<Record<Timeframe, Trend>>; bias: Trend; news: NewsEvent[]; spread?: number;
}
export interface Rejection { direction: Direction; reason: string }

interface Poi { kind: 'demand' | 'supply' | 'orderBlock' | 'fvg'; high: number; low: number; strength: number; fresh: boolean; label: string }
const formatter = (digits = 2) => (n: number) => n.toFixed(digits);

/**
 * Evaluates the LAST closed candle for a long and for a short. A setup needs: higher-timeframe bias that agrees, a tap of a
 * supply/demand zone, order block or fair value gap, a confirming candle pattern, a stop beyond the zone (plus an ATR buffer),
 * a first target that pays at least the minimum reward-to-risk with no opposing zone in the way, an allowed session, no
 * high-impact news nearby, and a normal spread. Returns frozen signals plus a reason for every rejected side.
 */
export function generateSignals(x: SignalContext): { signals: Signal[]; rejections: Rejection[] } {
  const signals: Signal[] = [], rejections: Rejection[] = [];
  for (const dir of ['long', 'short'] as const) {
    const r = evaluate(x, dir);
    if ('signal' in r) signals.push(r.signal); else rejections.push({ direction: dir, reason: r.reject });
  }
  return { signals, rejections };
}

function evaluate(x: SignalContext, dir: Direction): { signal: Signal } | { reject: string } {
  const fmt = formatter(x.cfg.digits);
  const { cfg, candles, atr } = x, last = candles[candles.length - 1]!, long = dir === 'long';
  const closeTime = last.time + TF_MS[cfg.entryTimeframe];
  if (!(atr > 0)) return { reject: 'not enough data for ATR' };
  if (!agrees(x.bias, dir)) return { reject: `${cfg.biasTimeframe} bias is ${x.bias}, which does not agree with a ${dir}` };
  const sess = sessionsAt(closeTime, cfg.sessions);
  if (cfg.allowedSessions.length && !sess.some((s) => cfg.allowedSessions.includes(s))) return { reject: 'outside the allowed trading sessions' };
  const ev = newsBlock(closeTime, x.news, cfg.news.windowBeforeMin, cfg.news.windowAfterMin);
  if (ev) return { reject: `inside the news window of ${ev.title}` };

  // 1. Where did price just tap?
  const pois: Poi[] = [];
  for (const z of x.zonesBefore) {
    if (z.broken || z.touches > cfg.zone.maxTouches || z.kind !== (long ? 'demand' : 'supply')) continue;
    const tapped = long ? last.low <= z.high && last.close > z.low && last.high >= z.low : last.high >= z.low && last.close < z.high && last.low <= z.high;
    if (tapped) pois.push({ kind: z.kind, high: z.high, low: z.low, strength: z.strength, fresh: z.touches === 0, label: `${z.touches === 0 ? 'fresh' : 'tested'} ${z.kind} zone ${fmt(z.low)}–${fmt(z.high)} (strength ${z.strength})` });
  }
  for (const o of x.orderBlocks) {
    if (o.mitigated || o.side !== (long ? 'bull' : 'bear') || o.breakIndex >= candles.length - 1) continue;
    const tapped = long ? last.low <= o.high && last.close > o.low && last.high >= o.low : last.high >= o.low && last.close < o.high && last.low <= o.high;
    if (tapped) pois.push({ kind: 'orderBlock', high: o.high, low: o.low, strength: 60 - Math.min(o.touches, 3) * 10, fresh: o.touches <= 1, label: `${long ? 'bullish' : 'bearish'} order block ${fmt(o.low)}–${fmt(o.high)}` });
  }
  for (const g of x.fvgs) {
    if (g.filled === 2 || g.side !== (long ? 'bull' : 'bear') || g.index >= candles.length - 1) continue;
    const tapped = long ? last.low <= g.high && last.close > g.low : last.high >= g.low && last.close < g.high;
    if (tapped) pois.push({ kind: 'fvg', high: g.high, low: g.low, strength: 45, fresh: g.filled === 0, label: `${long ? 'bullish' : 'bearish'} fair value gap ${fmt(g.low)}–${fmt(g.high)}` });
  }
  if (!pois.length) return { reject: `price did not tap a ${long ? 'demand' : 'supply'} zone, order block or gap` };
  pois.sort((a, b) => b.strength - a.strength); const main = pois[0]!;
  const overlapping = pois.slice(1).filter((p) => p.low <= main.high && p.high >= main.low);

  // 2. Confirmation candle.
  const want = long ? 'bull' : 'bear';
  const pats = x.patterns.filter((p) => p.index === candles.length - 1 && p.direction === want && p.name !== 'inside_bar');
  if (!pats.length) return { reject: `no ${long ? 'bullish' : 'bearish'} confirmation candle (pin bar, engulfing or star)` };
  const patName = pats[0]!.name.replace('_', ' ');

  // 3. Entry, stop, targets.
  const entry = last.close;
  const recentSwing = x.swings.filter((s) => s.type === (long ? 'low' : 'high') && s.confirmedIndex < candles.length && candles.length - 1 - s.index <= 12 && (long ? s.price <= entry && s.price >= main.low - atr : s.price >= entry && s.price <= main.high + atr)).map((s) => s.price);
  const edge = long ? Math.min(main.low, last.low, ...recentSwing) : Math.max(main.high, last.high, ...recentSwing);
  const stop = long ? edge - cfg.risk.slAtrBuffer * atr : edge + cfg.risk.slAtrBuffer * atr;
  const risk = Math.abs(entry - stop);
  if (risk < cfg.risk.minRiskAtr * atr) return { reject: 'stop would be too tight to survive normal noise' };
  if (risk > cfg.risk.maxRiskAtr * atr) return { reject: `stop would be ${(risk / atr).toFixed(1)} ATR away, too wide` };
  const sp = spreadProblem(x.spread, risk, cfg.risk.maxSpreadPrice, cfg.risk.maxSpreadRiskFraction, cfg.digits); if (sp) return { reject: sp };

  type Target = { price: number; hard: boolean; label: string };
  const targets: Target[] = [];
  const ahead = (p: number) => (long ? p > entry : p < entry);
  for (const z of x.zonesNow) if (!z.broken && z.strength >= 40 && z.kind === (long ? 'supply' : 'demand')) { const p = long ? z.low : z.high; if (ahead(p)) targets.push({ price: p, hard: true, label: `${z.kind} zone` }); }
  for (const p of x.pools) if (p.sweptIndex === null && p.side === (long ? 'highs' : 'lows') && ahead(p.price)) targets.push({ price: p.price, hard: true, label: 'equal-level liquidity' });
  for (const r of [x.prevDay, x.prevWeek]) if (r) { const p = long ? r.high : r.low; if (ahead(p)) targets.push({ price: p, hard: true, label: long ? 'previous high' : 'previous low' }); }
  for (const s of x.sessions) { const p = long ? s.high : s.low; if (ahead(p)) targets.push({ price: p, hard: false, label: `${s.session} ${long ? 'high' : 'low'}` }); }
  for (const l of x.levels) if (l.touches >= 3 && ahead(l.price)) targets.push({ price: l.price, hard: false, label: 'support/resistance' });
  const maxReach = 10 * atr;
  const sorted = targets.filter((t) => Math.abs(t.price - entry) <= maxReach).sort((a, b) => (long ? a.price - b.price : b.price - a.price));
  const rr = (p: number) => Math.abs(p - entry) / risk;
  const firstGood = sorted.findIndex((t) => rr(t.price) >= cfg.risk.minRR);
  const blocking = sorted.slice(0, firstGood < 0 ? sorted.length : firstGood).find((t) => t.hard);
  if (blocking) return { reject: `${blocking.label} at ${fmt(blocking.price)} blocks the path: only ${rr(blocking.price).toFixed(1)}R before it` };
  const tps: number[] = []; let structural = true;
  if (firstGood >= 0) { tps.push(sorted[firstGood]!.price); for (const t of sorted.slice(firstGood + 1)) { if (tps.length >= 3) break; if (rr(t.price) >= rr(tps[tps.length - 1]!) + 0.5) tps.push(t.price); } }
  else { structural = false; if (cfg.risk.minRR * risk > maxReach) return { reject: `no realistic target: ${cfg.risk.minRR}R would be more than 10 ATR away` }; tps.push(long ? entry + cfg.risk.minRR * risk : entry - cfg.risk.minRR * risk); }
  while (tps.length < 2) tps.push(long ? entry + (rr(tps[tps.length - 1]!) + 1) * risk : entry - (rr(tps[tps.length - 1]!) + 1) * risk);
  const riskReward = rr(tps[0]!);
  if (riskReward < cfg.risk.minRR - 1e-9) return { reject: `reward to risk ${riskReward.toFixed(2)} is below ${cfg.risk.minRR}` };

  // 4. Confidence: transparent points.
  const reasons: string[] = []; const tags: string[] = [main.kind, ...(main.fresh ? ['fresh'] : ['tested'])]; let pts = 20;
  reasons.push(`${cfg.biasTimeframe} trend is ${long ? 'up' : 'down'}, in line with the ${dir}`); pts += 12;
  if (x.trends.H4 && agrees(x.trends.H4, dir)) { tags.push('h4_agrees'); pts += 8; reasons.push('H4 trend agrees'); }
  if (x.trends.D1 && agrees(x.trends.D1, dir)) { tags.push('d1_agrees'); pts += 5; reasons.push('D1 trend agrees'); }
  pts += Math.round(main.strength * 0.2); reasons.push(`Price tapped ${main.label}`); if (main.fresh) pts += 8;
  if (overlapping.length) { tags.push('overlap'); for (const p of overlapping) tags.push(p.kind); pts += 7; reasons.push(`overlaps ${overlapping.map((p) => p.kind === 'fvg' ? 'a fair value gap' : p.kind === 'orderBlock' ? 'an order block' : 'another zone').join(' and ')}`); }
  tags.push(pats[0]!.name); pts += pats[0]!.name === 'pin_bar' ? 8 : 10; reasons.push(`${long ? 'Bullish' : 'Bearish'} ${patName} confirmed on the last candle`);
  const sweep = x.sweeps.find((s) => s.side === (long ? 'lows' : 'highs') && candles.length - 1 - s.index <= 10 && candles.length - 1 - s.index >= 0);
  if (sweep) { tags.push('sweep'); pts += 10; reasons.push(`${sweep.kind === 'equal' ? 'Equal ' + (long ? 'lows' : 'highs') : 'A swing ' + (long ? 'low' : 'high')} was swept just before (liquidity grab)`); }
  const brk = [...x.breaks].reverse().find((b) => b.direction === (long ? 'up' : 'down') && candles.length - 1 - b.breakIndex <= 20);
  if (brk) { tags.push(brk.kind.toLowerCase()); pts += 7; reasons.push(`${brk.kind} ${long ? 'up' : 'down'} on ${cfg.entryTimeframe} within the last 20 candles`); }
  if (long ? x.ema21 > x.ema50 && entry > x.ema50 : x.ema21 < x.ema50 && entry < x.ema50) { tags.push('ema_stack'); pts += 5; reasons.push('EMA 21/50 stack supports the direction'); }
  if (long ? x.rsi >= 70 : x.rsi <= 30) { pts -= 10; reasons.push(`RSI ${x.rsi.toFixed(0)} is stretched against the trade (−10)`); }
  if (riskReward >= 3) pts += 5;
  if (sess.includes('london') && sess.includes('newyork')) { tags.push('ldn_ny_overlap'); pts += 3; reasons.push('London / New York overlap'); }
  tags.push(structural ? 'structural_target' : 'fixed_target');
  for (const sName of sess) tags.push(`session_${sName}`);
  reasons.push(structural ? `First target ${fmt(tps[0]!)} is ${sorted[firstGood]!.label}` : `No structural target within reach: first target is a fixed ${cfg.risk.minRR}R`);
  const confidence = Math.max(0, Math.min(100, Math.round(pts)));
  if (confidence < cfg.risk.minConfidence) return { reject: `confidence ${confidence} is below the minimum ${cfg.risk.minConfidence}` };

  const round = (n: number) => Number(n.toFixed(cfg.digits ?? 2));
  const base = { ...(cfg.digits !== undefined ? { digits: cfg.digits } : {}), symbol: cfg.symbol, timeframe: cfg.entryTimeframe, time: closeTime, direction: dir, entryPrice: round(entry), stopLoss: round(stop), takeProfits: tps.map(round), riskReward: Math.round(riskReward * 100) / 100, confidence, reasons, tags: [...new Set(tags)], invalidationLevel: round(long ? main.low : main.high), expiresAt: closeTime + cfg.risk.validBars * TF_MS[cfg.entryTimeframe], status: 'pending' as const };
  const id = `${cfg.symbol}-${cfg.entryTimeframe}-${closeTime}-${dir}-${hashId(`${base.entryPrice}|${base.stopLoss}|${base.takeProfits.join(',')}`)}`;
  return { signal: freezeSignal({ id, ...base }) };
}

/** The lines a chart should draw for a signal: entry, stop, each target and the invalidation level, each labelled. */
export function signalDrawings(s: Signal): Drawing[] {
  const fmt = formatter(s.digits);
  const d = (kind: 'entry' | 'stop' | 'target' | 'invalidation', price: number, label: string, suffix: string): Drawing => ({ type: 'line', id: `${s.id}:${suffix}`, kind, timeframe: s.timeframe, price, from: s.time, to: s.expiresAt, label });
  const risk = Math.abs(s.entryPrice - s.stopLoss);
  return [
    d('entry', s.entryPrice, `${s.direction.toUpperCase()} entry ${fmt(s.entryPrice)}`, 'entry'),
    d('stop', s.stopLoss, `SL ${fmt(s.stopLoss)}`, 'sl'),
    ...s.takeProfits.map((tp, i) => d('target', tp, `TP${i + 1} ${fmt(tp)} (${(Math.abs(tp - s.entryPrice) / risk).toFixed(1)}R)`, `tp${i + 1}`)),
    d('invalidation', s.invalidationLevel, `invalid ${fmt(s.invalidationLevel)}`, 'inv'),
  ];
}
