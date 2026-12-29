import { validatePlan, type CheckedPlan, type RunState } from '@bwenge/core';
import { atr as atrOf, type Candle } from '@bwenge/engine';
import { hourIdea, HOUR_PLAN, ideaFrom, placesNear } from './liteAgent.js';

/** The plan the AI would make at this moment, by the same rules as "plan a trade", or in words why there is none. */
export function planNow(o: { run?: RunState; candles: Candle[]; hours?: Candle[]; digits: number; /** Spread and slippage. */ cost?: number; open: boolean; blocked?: string }): CheckedPlan | string {
  const price = o.candles.at(-1)?.close ?? 0, atr = atrOf(o.candles, 14).at(-1) ?? NaN; if (!(price > 0) || !(atr > 0)) return 'There are no fresh candles.'; if (!o.open) return 'The market is closed.'; if (o.blocked) return o.blocked;
  const hours = o.hours ?? [], hour = atrOf(hours, 14).at(-1), say = (n: number) => n.toFixed(o.digits), idea = hours.length >= HOUR_PLAN.from ? hourIdea({ bias: o.run?.bias, hours, price, cost: o.cost, say }) : ideaFrom({ bias: o.run?.bias, places: placesNear({ run: o.run, price, atr, sets: [o.candles, o.hours ?? []] }), price, atr, cost: o.cost, say }); if (typeof idea === 'string') return idea;
  const r = validatePlan(idea, { price, atr, ...(hour ? { hour } : {}), digits: o.digits, open: o.open }); return r.ok ? r.plan : 'The next good place is still too far from the price.';
}
