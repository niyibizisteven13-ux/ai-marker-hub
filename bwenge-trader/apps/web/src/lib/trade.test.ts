import { describe, expect, it } from 'vitest';
import { levelProblem, shiftPlan, sizeFor, type Quote } from './trade.js';

const q: Quote = { name: 'XAUUSDm', bid: 4030, ask: 4030.3, digits: 2, tick: 0.01, worth: 1, step: 0.01, least: 0.01, most: 50, gap: 0.2, at: 0 };
describe('the ticket', () => {
  it('sizes a trade so the stop costs no more than asked, rounding down', () => { expect(sizeFor(q, 10_000, 1, 4030.3, 4020.3)).toEqual({ lots: 0.1, loss: 100, small: false }); const r = sizeFor(q, 10_000, 1, 4030.3, 4019.1); expect(r.lots).toBe(0.08); expect(r.loss).toBeLessThanOrEqual(100); });
  it('says so when the least size already risks more', () => { expect(sizeFor(q, 100, 1, 4030.3, 4020.3)).toEqual({ lots: 0, loss: 10, small: true }); expect(sizeFor(q, 100, 1, 4030, 4030).lots).toBe(0); });
  it('moves a signal to the broker’s prices, and not to another market', () => { expect(shiftPlan({ long: true, stop: 4020, target: 4050, ref: 4029.15 }, q)).toEqual({ stop: 4021, target: 4051 }); expect(shiftPlan({ long: true, stop: 1, target: 2, ref: 3900 }, q)).toBeNull(); expect(shiftPlan({ long: true, stop: 1, target: 2, ref: null }, q)).toBeNull(); });
  it('knows which side the levels go', () => { expect(levelProblem(q, true, 4020, 4050)).toBeNull(); expect(levelProblem(q, true, 4035, null)).toMatch(/below/); expect(levelProblem(q, false, 4020, null)).toMatch(/above/); expect(levelProblem(q, false, 4040, 4050)).toMatch(/below/); expect(levelProblem(q, true, null, null)).toMatch(/Set a stop/); });
});
