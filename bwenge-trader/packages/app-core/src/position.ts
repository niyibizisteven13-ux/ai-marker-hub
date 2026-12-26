import type { Signal } from '@bwenge/engine';

/** How a trade is managed after entry. The default is the classic one: take half off at the first target, move the stop to entry, let the rest run to the second target. */
export interface PositionPlan { partialPct: number; breakevenAfterPartial: boolean }
export const DEFAULT_PLAN: PositionPlan = { partialPct: 0.5, breakevenAfterPartial: true };

export interface PlanStep { kind: 'entry' | 'partial' | 'breakeven' | 'final' | 'stop'; price: number; text: string; lots?: number }

/** Splits a position into the part closed at the first target and the runner, in valid lot steps (never rounding the runner to zero unless the position is too small to split). */
export function splitLots(lots: number, pct: number, step = 0.01): { partial: number; runner: number } {
  const total = Math.round(lots / step); if (total < 2) return { partial: lots, runner: 0 };
  const partial = Math.min(total - 1, Math.max(1, Math.floor(total * pct + 1e-9)));
  return { partial: Math.round(partial * step * 1e6) / 1e6, runner: Math.round((total - partial) * step * 1e6) / 1e6 };
}

/** The management plan for one signal as plain steps, with lot sizes when known. */
export function planSteps(s: Signal, lots: number | undefined, plan: PositionPlan = DEFAULT_PLAN): PlanStep[] {
  const long = s.direction === 'long', f = (n: number) => n.toFixed(s.digits ?? 2); const tp1 = s.takeProfits[0]!, tp2 = s.takeProfits[1] ?? tp1;
  const sp = lots !== undefined ? splitLots(lots, plan.partialPct) : undefined; const pctText = `${Math.round(plan.partialPct * 100)}%`;
  const steps: PlanStep[] = [{ kind: 'entry', price: s.entryPrice, text: `${long ? 'Buy' : 'Sell'} at ${f(s.entryPrice)}${lots !== undefined ? ` (${lots.toFixed(2)} lot)` : ''}` }];
  steps.push({ kind: 'stop', price: s.stopLoss, text: `Stop loss ${f(s.stopLoss)}` });
  steps.push({ kind: 'partial', price: tp1, lots: sp?.partial, text: `At ${f(tp1)}: close ${sp && sp.runner > 0 ? `${sp.partial.toFixed(2)} lot (${pctText})` : 'the position'}` });
  if (plan.breakevenAfterPartial && sp && sp.runner > 0) steps.push({ kind: 'breakeven', price: s.entryPrice, text: `Then move the stop to ${f(s.entryPrice)} (no loss possible)` });
  if (sp && sp.runner > 0 && tp2 !== tp1) steps.push({ kind: 'final', price: tp2, lots: sp.runner, text: `At ${f(tp2)}: close the last ${sp.runner.toFixed(2)} lot` });
  return steps;
}

/** One sentence for an alert when a target is hit, telling the trader what to do next under the plan. */
export function adviceAfterTarget(s: Signal, plan: PositionPlan = DEFAULT_PLAN): string {
  const tp2 = s.takeProfits[1]; const pct = Math.round(plan.partialPct * 100);
  if (!tp2 || tp2 === s.takeProfits[0]) return 'The position is complete.';
  return `Take ${pct}% off${plan.breakevenAfterPartial ? `, move the stop to ${s.entryPrice.toFixed(s.digits ?? 2)}` : ''} and let the rest run to ${tp2.toFixed(s.digits ?? 2)}.`;
}
