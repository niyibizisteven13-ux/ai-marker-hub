import type { Drawing, Signal, Timeframe } from '@bwenge/engine';

/** What an AI agent may put on the chart. Everything is checked here, in code, before it is drawn: the model's words are never trusted for prices. */
export interface AiPlan { direction: 'long' | 'short'; entry: number; stop: number; targets: number[]; reason: string }
export interface CheckedPlan extends AiPlan { rr: number; rr2: number | null; risk: number }
/** Positions are given as "bars ago" (0 = the newest candle) so the model never has to produce timestamps. */
export type AiMark =
  | { kind: 'level'; price: number; label: string }
  | { kind: 'zone'; low: number; high: number; label: string }
  | { kind: 'trend'; fromBars: number; fromPrice: number; toBars: number; toPrice: number; extend?: boolean; label: string }
  | { kind: 'fib'; fromBars: number; fromPrice: number; toBars: number; toPrice: number; label: string }
  | { kind: 'vline'; bars: number; label: string }
  | { kind: 'note'; bars: number; price: number; text: string };
export const MAX_MARKS = 12;
export interface PlanContext { price: number; /** Decimals in this market's prices. */ digits?: number; atr: number; /** The average candle of the biggest chart the plan may use, when it is known. Plans may be as wide as that chart asks for. */ hour?: number; /** The closest stop allowed, in price. */ least?: number; /** How many average candles away the entry may wait. 1.5 when nothing is said. */ reach?: number; open: boolean; minRR?: number; /** Set when planning must wait, for example big news within 30 minutes. */ blocked?: string | null }

const r2 = (n: number) => Math.round(n * 100) / 100;
const rounder = (digits = 2) => (n: number) => Number(n.toFixed(digits));

/**
 * The risk manager. A plan is accepted only if: the market is open; stop, entry and targets are in the right order for the direction; the entry is close to the
 * market (within 1.5 ATR); the stop is a sensible distance (0.5 to 3 ATR); and the first target pays at least the minimum reward to risk (default 1.5).
 * A rejection says exactly why, so the agent can fix the plan and try again.
 */
export function validatePlan(p: AiPlan, c: PlanContext): { ok: true; plan: CheckedPlan } | { ok: false; error: string } {
  const px = rounder(c.digits);
  const nums = [p.entry, p.stop, ...p.targets]; if (!nums.every((n) => Number.isFinite(n) && n > 0)) return { ok: false, error: 'Prices must be positive numbers.' };
  if (p.direction !== 'long' && p.direction !== 'short') return { ok: false, error: 'Direction must be long or short.' };
  if (!c.open) return { ok: false, error: 'The market is closed, so no position can be planned now.' };
  if (c.blocked) return { ok: false, error: c.blocked };
  if (!(c.atr > 0) || !(c.price > 0)) return { ok: false, error: 'No market data yet.' };
  const targets = p.targets.slice(0, 2); if (!targets.length) return { ok: false, error: 'Give at least one target.' };
  const long = p.direction === 'long', sign = long ? 1 : -1;
  if (!(sign * (p.entry - p.stop) > 0)) return { ok: false, error: long ? 'For a long, the stop must be below the entry.' : 'For a short, the stop must be above the entry.' };
  if (!targets.every((t) => sign * (t - p.entry) > 0)) return { ok: false, error: long ? 'For a long, targets must be above the entry.' : 'For a short, targets must be below the entry.' };
  if (targets.length === 2 && !(sign * (targets[1]! - targets[0]!) > 0)) return { ok: false, error: 'The second target must be further than the first.' };
  const wide = Math.max(c.atr, c.hour ?? 0); const reach = (c.reach ?? 1.5) * wide; if (Math.abs(p.entry - c.price) > reach * 1.0001) return { ok: false, error: `The entry ${p.entry} is too far from the price ${px(c.price)} (more than ${c.reach ?? 1.5} ATR = ${px(reach)}).` };
  const risk = Math.abs(p.entry - p.stop);
  if (risk < 0.5 * c.atr) return { ok: false, error: `The stop is too tight: ${px(risk)} is under 0.5 ATR (${px(0.5 * c.atr)}). Normal noise would hit it.` };
  if (c.least && risk < 0.99 * c.least) return { ok: false, error: `The stop is too tight: ${px(risk)}. Plan on the 1-hour chart, with the stop at least ${px(c.least)} away and the target twice as far.` };
  if (risk > 3 * wide) return { ok: false, error: `The stop is too wide: ${px(risk)} is over 3 ATR (${px(3 * wide)}).` };
  const rr = Math.abs(targets[0]! - p.entry) / risk, minRR = c.minRR ?? 1.5;
  if (rr < minRR) return { ok: false, error: `The first target pays only ${rr.toFixed(2)}R. At least ${minRR}R is required.` };
  return { ok: true, plan: { direction: p.direction, entry: px(p.entry), stop: px(p.stop), targets: targets.map(px), reason: String(p.reason ?? '').slice(0, 160), rr: r2(rr), rr2: targets[1] === undefined ? null : r2(Math.abs(targets[1] - p.entry) / risk), risk: px(risk) } };
}

/**
 * Marks must be sensible: levels, zones and notes near the price (8 to 12 ATR), the ends of a trend line or Fibonacci within 25 ATR (swings can be old),
 * positions within the last 400 candles, and at most `max` of them. Returns the good ones, rounded, and the reasons the rest were dropped.
 */
export function checkMarks(marks: AiMark[], price: number, atr: number, max = MAX_MARKS, digits = 2): { marks: AiMark[]; dropped: string[] } {
  const px = rounder(digits);
  const keep: AiMark[] = [], dropped: string[] = [], within = (n: number, k: number) => Number.isFinite(n) && n > 0 && Math.abs(n - price) <= k * atr, near = (n: number) => within(n, 8), bar = (n: number) => Number.isFinite(n) && n >= 0 && n <= 400;
  const text = (s: string, n = 24) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  for (const m of marks) {
    if (keep.length >= max) { dropped.push(`Too many marks (max ${max}).`); break; }
    if (m.kind === 'level') { if (near(m.price)) keep.push({ ...m, price: px(m.price), label: text(m.label) }); else dropped.push(`Level ${m.price} is too far from the price.`); }
    else if (m.kind === 'zone') { if (near(m.low) && near(m.high) && m.high > m.low && m.high - m.low <= 4 * atr) keep.push({ ...m, low: px(m.low), high: px(m.high), label: text(m.label) }); else dropped.push(`Zone ${m.low}-${m.high} is invalid or too far or too tall.`); }
    else if (m.kind === 'trend' || m.kind === 'fib') {
      const ok = bar(m.fromBars) && bar(m.toBars) && within(m.fromPrice, 25) && within(m.toPrice, 25) && (m.kind === 'fib' ? Math.abs(m.fromPrice - m.toPrice) >= 0.3 * atr && m.fromBars !== m.toBars : m.fromBars !== m.toBars || m.fromPrice !== m.toPrice);
      if (ok) keep.push(m.kind === 'trend' ? { kind: 'trend', fromBars: Math.round(m.fromBars), fromPrice: px(m.fromPrice), toBars: Math.round(m.toBars), toPrice: px(m.toPrice), extend: m.extend !== false, label: text(m.label) } : { kind: 'fib', fromBars: Math.round(m.fromBars), fromPrice: px(m.fromPrice), toBars: Math.round(m.toBars), toPrice: px(m.toPrice), label: text(m.label) });
      else dropped.push(`${m.kind === 'trend' ? 'Trend line' : 'Fibonacci'} points are invalid (positions 0 to 400 candles ago, prices near the chart${m.kind === 'fib' ? ', and a real move between them' : ''}).`);
    }
    else if (m.kind === 'vline') { if (bar(m.bars)) keep.push({ kind: 'vline', bars: Math.round(m.bars), label: text(m.label) }); else dropped.push('A vertical marker must be within the last 400 candles.'); }
    else if (m.kind === 'note') { if (bar(m.bars) && within(m.price, 12) && text(m.text, 60)) keep.push({ kind: 'note', bars: Math.round(m.bars), price: px(m.price), text: text(m.text, 60) }); else dropped.push('A note needs a price near the chart, a position within 400 candles and some text.'); }
  }
  return { marks: keep, dropped };
}

/** The plan as a signal object, so it is drawn by the same code as the engine's own (box with entry, stop and targets). Tagged `ai` so it is labelled as an AI idea. */
export function planToSignal(p: CheckedPlan, now: number, tf: Timeframe, barMs: number, symbol = 'XAUUSD', digits?: number): Signal {
  const key = (n: number) => Math.round(n * 10 ** (digits ?? 2));
  return { ...(digits !== undefined && digits !== 2 ? { digits } : {}), id: `ai-${p.direction}-${key(p.entry)}-${key(p.stop)}`, symbol, timeframe: tf, time: now, direction: p.direction, entryPrice: p.entry, stopLoss: p.stop, takeProfits: p.targets, riskReward: p.rr, confidence: 0, reasons: [p.reason], tags: ['ai'], invalidationLevel: p.stop, expiresAt: now + 24 * barMs, status: 'pending' };
}
/**
 * Marks as chart drawings. A level below the price is support, above it resistance; a zone below is bullish, above bearish. `stamp` keeps the ids of later answers
 * apart from earlier ones (drawings stay on the chart), and every id starts with "ai-" so the chart paints them as the AI's.
 */
export function marksToDrawings(marks: AiMark[], price: number, now: number, tf: Timeframe, barMs: number, stamp = ''): Drawing[] {
  const t0 = Math.floor(now / barMs) * barMs, at = (bars: number) => t0 - Math.round(bars) * barMs;
  return marks.map((m, i): Drawing => {
    const id = (k: string) => `ai-${stamp}${k}${i}`;
    switch (m.kind) {
      case 'level': return { type: 'line', id: id('l'), kind: m.price <= price ? 'support' : 'resistance', timeframe: tf, price: m.price, from: now - 60 * barMs, to: null, label: `AI ${m.label}`.trim() };
      case 'zone': return { type: 'zone', id: id('z'), kind: 'orderBlock', side: m.high <= price ? 'bull' : 'bear', timeframe: tf, from: now - 60 * barMs, to: null, high: m.high, low: m.low, label: `AI ${m.label}`.trim() };
      case 'trend': return { type: 'trend', id: id('t'), timeframe: tf, t1: at(m.fromBars), p1: m.fromPrice, t2: at(m.toBars), p2: m.toPrice, extend: m.extend !== false, label: m.label };
      case 'fib': return { type: 'fib', id: id('f'), timeframe: tf, t1: at(m.fromBars), p1: m.fromPrice, t2: at(m.toBars), p2: m.toPrice, label: m.label };
      case 'vline': return { type: 'vline', id: id('v'), timeframe: tf, time: at(m.bars), label: m.label };
      case 'note': return { type: 'note', id: id('n'), timeframe: tf, time: at(m.bars), price: m.price, text: m.text };
    }
  });
}

/** An order on the paper account at the current market price. */
export interface OrderRequest { direction: 'long' | 'short'; /** Lots. Left out = sized from the account's risk setting. */ lots?: number; stop: number; target?: number; /** Wait for this price instead of trading now. */ entry?: number; /** The order on the other side of a range. When one fills, the other is taken off. */ pair?: WaitLeg }
export interface WaitLeg { entry: number; stop: number; target: number }
export interface OrderContext { price: number; /** Decimals in this market's prices. */ digits?: number; atr: number; /** The average candle of the biggest chart the plan may use, when it is known. */ hour?: number; open: boolean; /** Smallest reward to risk accepted for the target (0 for manual orders, 1.5 for AI proposals). */ minRR: number }
export interface CheckedOrder { direction: 'long' | 'short'; lots?: number; entry: number; stop: number; target: number; rr: number; risk: number; /** limit: waits for a pullback. stop: waits for a break. Neither: at the market price. */ wait?: 'limit' | 'stop'; pair?: WaitLeg }
/**
 * The same kind of check as validatePlan, for an order at the market price: market open, stop on the right side and a sensible distance (0.3 to 4 ATR),
 * target on the right side (if none is given it is set at 2R), lots in a sane range, and the reward to risk the caller asks for.
 */
export function validateOrder(o: OrderRequest, c: OrderContext): { ok: true; order: CheckedOrder } | { ok: false; error: string } {
  const px = rounder(c.digits);
  if (o.direction !== 'long' && o.direction !== 'short') return { ok: false, error: 'Direction must be buy or sell.' };
  if (!c.open) return { ok: false, error: 'The market is closed.' };
  if (!(c.price > 0) || !(c.atr > 0)) return { ok: false, error: 'No market data yet.' };
  const long = o.direction === 'long', sign = long ? 1 : -1; if (!Number.isFinite(o.stop) || o.stop <= 0) return { ok: false, error: 'Set a stop loss price.' };
  const waits = Number.isFinite(o.entry) && Math.abs(o.entry! - c.price) > 0.02 * c.atr, at = waits ? o.entry! : c.price, wait = waits ? (sign * (c.price - at) > 0 ? 'limit' as const : 'stop' as const) : undefined, most = wait === 'stop' ? 40 : wait ? 8 : 4;
  if (waits && Math.abs(at - c.price) / c.price > 0.15) return { ok: false, error: 'That entry is more than 15% away from the price.' };
  if (!(sign * (at - o.stop) > 0)) return { ok: false, error: long ? 'For a buy, the stop must be below the price.' : 'For a sell, the stop must be above the price.' };
  const risk = Math.abs(at - o.stop); if (risk < 0.3 * c.atr) return { ok: false, error: `The stop is too close: ${px(risk)} is under 0.3 ATR (${px(0.3 * c.atr)}).` }; const far = Math.max(most * c.atr, 3 * (c.hour ?? 0)); if (risk > far * 1.0001) return { ok: false, error: `The stop is too far: ${px(risk)} is over ${most} ATR (${px(far)}).` };
  const target = o.target === undefined || !Number.isFinite(o.target) ? at + sign * 2 * risk : o.target; if (!(sign * (target - at) > 0)) return { ok: false, error: long ? 'For a buy, the target must be above the price.' : 'For a sell, the target must be below the price.' };
  const rr = Math.abs(target - at) / risk; if (rr < c.minRR) return { ok: false, error: `The target pays only ${rr.toFixed(2)}R. At least ${c.minRR}R is required.` };
  if (o.lots !== undefined && (!Number.isFinite(o.lots) || o.lots < 0.01 || o.lots > 5)) return { ok: false, error: 'Lots must be between 0.01 and 5.' };
  const b = o.pair; if (b && (wait !== 'stop' || ![b.entry, b.stop, b.target].every((x) => Number.isFinite(x) && x > 0) || !(sign * (c.price - b.entry) > 0) || !(sign * (b.stop - b.entry) > 0) || !(sign * (b.entry - b.target) > 0) || Math.abs(b.entry - b.stop) > most * c.atr)) return { ok: false, error: 'The two orders must wait on both sides of the price, each with its stop and target.' };
  return { ok: true, order: { direction: o.direction, ...(o.lots !== undefined ? { lots: Math.round(o.lots * 100) / 100 } : {}), entry: px(at), stop: px(o.stop), target: px(target), rr: r2(rr), risk: px(risk), ...(wait ? { wait } : {}), ...(b ? { pair: { entry: px(b.entry), stop: px(b.stop), target: px(b.target) } } : {}) } };
}
