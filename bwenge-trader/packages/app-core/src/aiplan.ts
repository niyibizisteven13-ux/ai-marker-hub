import type { Drawing, Signal, Timeframe } from '@bwenge/engine';

/** What an AI agent may put on the chart. Everything is checked here, in code, before it is drawn: the model's words are never trusted for prices. */
export interface AiPlan { direction: 'long' | 'short'; entry: number; stop: number; targets: number[]; reason: string }
export interface CheckedPlan extends AiPlan { rr: number; rr2: number | null; risk: number }
export type AiMark = { kind: 'level'; price: number; label: string } | { kind: 'zone'; low: number; high: number; label: string };
export interface PlanContext { price: number; atr: number; open: boolean; minRR?: number; /** Set when planning must wait, for example big news within 30 minutes. */ blocked?: string | null }

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The risk manager. A plan is accepted only if: the market is open; stop, entry and targets are in the right order for the direction; the entry is close to the
 * market (within 1.5 ATR); the stop is a sensible distance (0.5 to 3 ATR); and the first target pays at least the minimum reward to risk (default 1.5).
 * A rejection says exactly why, so the agent can fix the plan and try again.
 */
export function validatePlan(p: AiPlan, c: PlanContext): { ok: true; plan: CheckedPlan } | { ok: false; error: string } {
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
  if (Math.abs(p.entry - c.price) > 1.5 * c.atr) return { ok: false, error: `The entry ${p.entry} is too far from the price ${r2(c.price)} (more than 1.5 ATR = ${r2(1.5 * c.atr)}).` };
  const risk = Math.abs(p.entry - p.stop);
  if (risk < 0.5 * c.atr) return { ok: false, error: `The stop is too tight: ${r2(risk)} is under 0.5 ATR (${r2(0.5 * c.atr)}). Normal noise would hit it.` };
  if (risk > 3 * c.atr) return { ok: false, error: `The stop is too wide: ${r2(risk)} is over 3 ATR (${r2(3 * c.atr)}).` };
  const rr = Math.abs(targets[0]! - p.entry) / risk, minRR = c.minRR ?? 1.5;
  if (rr < minRR) return { ok: false, error: `The first target pays only ${rr.toFixed(2)}R. At least ${minRR}R is required.` };
  return { ok: true, plan: { direction: p.direction, entry: r2(p.entry), stop: r2(p.stop), targets: targets.map(r2), reason: String(p.reason ?? '').slice(0, 160), rr: r2(rr), rr2: targets[1] === undefined ? null : r2(Math.abs(targets[1] - p.entry) / risk), risk: r2(risk) } };
}

/** Marks must be near the price (within 8 ATR) and there are at most `max` of them. Returns the good ones and the reasons the rest were dropped. */
export function checkMarks(marks: AiMark[], price: number, atr: number, max = 8): { marks: AiMark[]; dropped: string[] } {
  const keep: AiMark[] = [], dropped: string[] = [], near = (n: number) => Number.isFinite(n) && n > 0 && Math.abs(n - price) <= 8 * atr;
  for (const m of marks) {
    if (keep.length >= max) { dropped.push('Too many marks (max 8).'); break; }
    if (m.kind === 'level' ? near(m.price) : near(m.low) && near(m.high) && m.high > m.low && m.high - m.low <= 4 * atr) keep.push(m.kind === 'level' ? { ...m, price: r2(m.price), label: m.label.slice(0, 24) } : { ...m, low: r2(m.low), high: r2(m.high), label: m.label.slice(0, 24) });
    else dropped.push(m.kind === 'level' ? `Level ${m.price} is too far from the price.` : `Zone ${m.low}-${m.high} is invalid or too far or too tall.`);
  }
  return { marks: keep, dropped };
}

/** The plan as a signal object, so it is drawn by the same code as the engine's own (box with entry, stop and targets). Tagged `ai` so it is labelled as an AI idea. */
export function planToSignal(p: CheckedPlan, now: number, tf: Timeframe, barMs: number, symbol = 'XAUUSD'): Signal {
  return { id: `ai-${p.direction}-${Math.round(p.entry * 100)}-${Math.round(p.stop * 100)}`, symbol, timeframe: tf, time: now, direction: p.direction, entryPrice: p.entry, stopLoss: p.stop, takeProfits: p.targets, riskReward: p.rr, confidence: 0, reasons: [p.reason], tags: ['ai'], invalidationLevel: p.stop, expiresAt: now + 24 * barMs, status: 'pending' };
}
/** Marks as chart drawings. A level below the price is support, above it resistance; a zone below is bullish, above bearish. */
export function marksToDrawings(marks: AiMark[], price: number, now: number, tf: Timeframe, barMs: number): Drawing[] {
  return marks.map((m, i): Drawing => m.kind === 'level'
    ? { type: 'line', id: `ai-l${i}`, kind: m.price <= price ? 'support' : 'resistance', timeframe: tf, price: m.price, from: now - 60 * barMs, to: null, label: `AI ${m.label}`.trim() }
    : { type: 'zone', id: `ai-z${i}`, kind: 'orderBlock', side: m.high <= price ? 'bull' : 'bear', timeframe: tf, from: now - 60 * barMs, to: null, high: m.high, low: m.low, label: `AI ${m.label}`.trim() });
}

/** An order on the paper account at the current market price. */
export interface OrderRequest { direction: 'long' | 'short'; /** Lots. Left out = sized from the account's risk setting. */ lots?: number; stop: number; target?: number }
export interface OrderContext { price: number; atr: number; open: boolean; /** Smallest reward to risk accepted for the target (0 for manual orders, 1.5 for AI proposals). */ minRR: number }
export interface CheckedOrder { direction: 'long' | 'short'; lots?: number; entry: number; stop: number; target: number; rr: number; risk: number }
/**
 * The same kind of check as validatePlan, for an order at the market price: market open, stop on the right side and a sensible distance (0.3 to 4 ATR),
 * target on the right side (if none is given it is set at 2R), lots in a sane range, and the reward to risk the caller asks for.
 */
export function validateOrder(o: OrderRequest, c: OrderContext): { ok: true; order: CheckedOrder } | { ok: false; error: string } {
  if (o.direction !== 'long' && o.direction !== 'short') return { ok: false, error: 'Direction must be buy or sell.' };
  if (!c.open) return { ok: false, error: 'The market is closed.' };
  if (!(c.price > 0) || !(c.atr > 0)) return { ok: false, error: 'No market data yet.' };
  const long = o.direction === 'long', sign = long ? 1 : -1; if (!Number.isFinite(o.stop) || o.stop <= 0) return { ok: false, error: 'Set a stop loss price.' };
  if (!(sign * (c.price - o.stop) > 0)) return { ok: false, error: long ? 'For a buy, the stop must be below the price.' : 'For a sell, the stop must be above the price.' };
  const risk = Math.abs(c.price - o.stop); if (risk < 0.3 * c.atr) return { ok: false, error: `The stop is too close: ${r2(risk)} is under 0.3 ATR (${r2(0.3 * c.atr)}).` }; if (risk > 4 * c.atr) return { ok: false, error: `The stop is too far: ${r2(risk)} is over 4 ATR (${r2(4 * c.atr)}).` };
  const target = o.target === undefined || !Number.isFinite(o.target) ? c.price + sign * 2 * risk : o.target; if (!(sign * (target - c.price) > 0)) return { ok: false, error: long ? 'For a buy, the target must be above the price.' : 'For a sell, the target must be below the price.' };
  const rr = Math.abs(target - c.price) / risk; if (rr < c.minRR) return { ok: false, error: `The target pays only ${rr.toFixed(2)}R. At least ${c.minRR}R is required.` };
  if (o.lots !== undefined && (!Number.isFinite(o.lots) || o.lots < 0.01 || o.lots > 5)) return { ok: false, error: 'Lots must be between 0.01 and 5.' };
  return { ok: true, order: { direction: o.direction, ...(o.lots !== undefined ? { lots: Math.round(o.lots * 100) / 100 } : {}), entry: r2(c.price), stop: r2(o.stop), target: r2(target), rr: r2(rr), risk: r2(risk) } };
}
