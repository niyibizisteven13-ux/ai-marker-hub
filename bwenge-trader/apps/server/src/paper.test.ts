import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Candle, Signal } from '@bwenge/engine';
import { validatePlan } from '@bwenge/core';
import { PaperBook, statsOf } from './paper.js';
import { RunLog } from './runlog.js';

const M = 900_000, T0 = Date.UTC(2026, 11, 9, 10, 0);
const sig = (o: Partial<Signal> = {}): Signal => ({ id: 's1', symbol: 'XAUUSD', timeframe: 'M15', time: T0, direction: 'long', entryPrice: 2400, stopLoss: 2395, takeProfits: [2410, 2420], riskReward: 2, confidence: 70, reasons: [], tags: [], invalidationLevel: 2394, expiresAt: T0 + 24 * M, status: 'pending', ...o });
const bar = (i: number, low: number, high: number, close = (low + high) / 2): Candle => ({ time: T0 + i * M, open: close, high, low, close });
const mk = (start?: number) => new PaperBook(join(mkdtempSync(join(tmpdir(), 'paper-')), 'p.json'), { now: () => T0, start });

describe('paper trading', () => {
  it('describes the account for the agent: an expired order reads as never filled, and refusals are kept (newest first, at most 5)', () => {
    const b = mk(); b.follow('u1', 'engine', sig({ expiresAt: T0 + 2 * M }), T0); b.advance([bar(1, 2405, 2408), bar(2, 2405, 2408), bar(3, 2405, 2408)]);
    for (let i = 1; i <= 6; i++) b.noteRefusal('u1', `refusal ${i}`);
    const d = b.describe('u1', 2406); expect(d).toMatch(/EXPIRED: the entry price was never reached/); expect(d).toMatch(/Open and waiting \(0\)/); expect(d).toMatch(/AI plans ON/);
    expect(d).toMatch(/refusal 6[\s\S]*refusal 2/); expect(d).not.toMatch(/refusal 1\b/);
    b.follow('u2', 'engine', sig(), T0); expect(b.describe('u2', 2406)).toMatch(/WAITING for entry \(not filled yet\)/);
  });
  it('sizes the trade from the account, then triggers, shows a floating result, and closes at the target after costs', () => {
    const b = mk(); const o = b.follow('u1', 'engine', sig(), T0); if (typeof o === 'string') throw new Error(o);
    expect(o.lots).toBeCloseTo(0.2, 2); expect(o.riskAmount).toBeCloseTo(100, 0); expect(o.status).toBe('pending');
    b.advance([bar(1, 2399, 2402)]); expect(b.account('u1').orders[0]!.status).toBe('open');
    const mid = b.snapshot('u1', 2405); expect(mid.open[0]!.floatingR).toBe(0.92); expect(mid.equity).toBeCloseTo(10_092, 0); expect(mid.open[0]!.mark).toMatchObject({ price: 2405 }); // costs included
    b.advance([bar(2, 2401, 2411)]); const s = b.snapshot('u1', 2411); const c = s.closed[0]!;
    expect(c.outcome).toBe('tp'); expect(c.rNet).toBeCloseTo(2 - 0.4 / 5, 2); expect(c.pnl).toBeCloseTo(192, 0); expect(s.balance).toBeCloseTo(10_192, 0); expect(s.open).toHaveLength(0);
    expect(s.score.engine).toMatchObject({ trades: 1, wins: 1, reliable: false }); expect(s.score.ai.trades).toBe(0);
  });
  it('the stop wins when one candle touches both the stop and the target (same rule as the engine)', () => {
    const b = mk(); b.follow('u1', 'engine', sig(), T0); b.advance([bar(1, 2399, 2402), bar(2, 2394, 2412)]);
    const c = b.snapshot('u1', 2400).closed[0]!; expect(c.outcome).toBe('sl'); expect(c.rNet).toBeCloseTo(-1 - 0.08, 2); expect(c.pnl!).toBeLessThan(-100);
  });
  it('an order that never triggers expires at no cost, and old candles are never applied twice', () => {
    const b = mk(); b.follow('u1', 'engine', sig(), T0); b.advance([bar(1, 2405, 2408)]); expect(b.account('u1').orders[0]!.status).toBe('pending');
    b.advance([bar(30, 2405, 2408)]); const c = b.snapshot('u1', 2406).closed[0]!; expect(c.outcome).toBe('expired'); expect(c.pnl).toBe(0);
    expect(b.advance([bar(1, 2399, 2402)])).toBe(0);
  });
  it('refuses duplicates, caps open orders, can cancel, and respects the AI auto-follow switch', () => {
    const b = mk(); expect(typeof b.follow('u1', 'engine', sig(), T0)).toBe('object'); expect(b.follow('u1', 'engine', sig(), T0)).toBe('duplicate');
    for (let i = 0; i < 5; i++) b.follow('u1', 'engine', sig({ id: `x${i}` }), T0); expect(b.follow('u1', 'engine', sig({ id: 'x9' }), T0)).toBe('full');
    expect(b.cancel('u1', 'engine-s1')).toBe(true); expect(b.cancel('u1', 'engine-s1')).toBe(false); expect(b.snapshot('u1', 2400).closed[0]!.outcome).toBe('cancelled');
    const plan = validatePlan({ direction: 'long', entry: 2399, stop: 2393, targets: [2410], reason: 'x' }, { price: 2400, atr: 4, open: true }); if (!plan.ok) throw new Error('x');
    b.setAuto('u2', { ai: false }); expect(b.aiPlan('u2', plan.plan, bar(0, 2399, 2401), 'M15', M)).toBe('off'); expect(b.snapshot('u2', 2400).ideas.plan?.entry).toBe(2399); expect(typeof b.followLastPlan('u2', bar(0, 2399, 2401), 'M15', M)).toBe('object');
    expect(b.snapshot('u2', 2400).score.ai.trades).toBe(0);
  });
  it('refuses a trade whose smallest size already risks too much', () => { expect(mk(100).follow('u1', 'engine', sig(), T0)).toBe('too_big'); });
  it('keeps accounts apart and survives a restart', () => {
    const dir = mkdtempSync(join(tmpdir(), 'paper-')), file = join(dir, 'p.json'); const a = new PaperBook(file, { now: () => T0 }); a.follow('alice', 'engine', sig(), T0); a.advance([bar(1, 2399, 2402), bar(2, 2401, 2411)]);
    const b = new PaperBook(file, { now: () => T0 }); expect(b.snapshot('alice', 2411).closed).toHaveLength(1); expect(b.snapshot('bob', 2411).closed).toHaveLength(0); expect(b.snapshot('bob', 2411).balance).toBe(10_000);
    b.reset('alice'); expect(b.snapshot('alice', 2400).closed).toHaveLength(0);
  });
  it('the scorecard compares the AI and the engine, and only trusts 30 or more trades', () => {
    const mkOrder = (src: 'ai' | 'engine', r: number, i: number) => ({ id: `${src}${i}`, source: src, signal: sig({ id: `${src}${i}` }), lots: 0.1, riskAmount: 100, createdAt: 0, lastTime: 0, status: 'closed' as const, outcome: (r > 0 ? 'tp' : 'sl') as 'tp' | 'sl', closedAt: i, rNet: r, pnl: r * 100 });
    const orders = [...Array.from({ length: 30 }, (_, i) => mkOrder('engine', i % 2 ? 1.5 : -1, i)), ...Array.from({ length: 4 }, (_, i) => mkOrder('ai', 2, 100 + i))];
    const e = statsOf(orders.filter((o) => o.source === 'engine')), a = statsOf(orders.filter((o) => o.source === 'ai'));
    expect(e.reliable).toBe(true); expect(e.winRate).toBe(0.5); expect(e.avgR).toBeCloseTo(0.25, 2); expect(e.profitFactor).toBeCloseTo(1.5, 1); expect(e.maxDrawdownR).toBe(1); expect(a.reliable).toBe(false); expect(a.avgR).toBe(2); expect(a.ci[0]).toBeLessThan(a.winRate);
  });
});
describe('run log', () => {
  it('writes every run, keeps them across restarts, and shows people only their own', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'runs-')), 'r.jsonl'); const l = new RunLog(file, 5); const rec = (user: string, q: string) => l.add({ at: 1, kind: 'agent', user, question: q, market: 'open', price: 2400, steps: ['Read the market'], trace: [{ tool: 'market_snapshot', input: '{}', result: 'ok' }], answer: 'a', plan: null, marks: 0, ms: 5 });
    rec('alice', 'q1'); rec('bob', 'q2'); rec('alice', 'q3'); expect(l.list('alice').map((r) => r.question)).toEqual(['q3', 'q1']); expect(l.list('owner')).toHaveLength(3); expect(l.get('bob', l.list('alice')[0]!.id)).toBeUndefined();
    const again = new RunLog(file, 5); expect(again.list('owner')).toHaveLength(3); for (let i = 0; i < 8; i++) again.add({ ...l.all()[0]!, question: `n${i}` } as never); expect(again.all().length).toBe(5);
  });
});

describe('manual market orders', () => {
  const ord = { source: 'manual' as const, direction: 'long' as const, entry: 2400, stop: 2395, target: 2410, rr: 2 };
  it('opens at once, sized by lots or by the risk setting, and settles at the target like any other order', () => {
    const b = mk(); const o = b.openMarket('u', { ...ord, lots: 0.3 }, T0); if (typeof o === 'string') throw new Error(o); expect(o.status).toBe('open'); expect(o.lots).toBe(0.3); expect(o.riskAmount).toBeCloseTo(150, 0);
    const auto = b.openMarket('u', ord, T0); if (typeof auto === 'string') throw new Error(auto); expect(auto.lots).toBeCloseTo(0.2, 2);
    b.advance([bar(1, 2401, 2411)]); const s = b.snapshot('u', 2411); expect(s.closed.filter((c) => c.outcome === 'tp')).toHaveLength(2); expect(s.score.manual.trades).toBe(2); expect(s.score.engine.trades).toBe(0); expect(s.score.all.trades).toBe(2);
  });
  it('closing an open trade at the market realises its real result with costs; closing a waiting one is free', () => {
    const b = mk(); const o = b.openMarket('u', ord, T0); if (typeof o === 'string') throw new Error(o);
    expect(b.cancel('u', o.id, 2405)).toBe(true); const c = b.snapshot('u', 2405).closed[0]!; expect(c.outcome).toBe('manual'); expect(c.rNet).toBeCloseTo(1 - 0.08, 2); expect(c.pnl).toBeCloseTo(92, 0); expect(b.snapshot('u', 2405).balance).toBeCloseTo(10_092, 0);
    const w = b.follow('u', 'engine', sig({ id: 'wait' }), T0); if (typeof w === 'string') throw new Error(w); expect(b.cancel('u', w.id, 2405)).toBe(true); expect(b.snapshot('u', 2405).closed.find((x) => x.id === w.id)!.pnl).toBe(0);
  });
  it('refuses an order that risks more than 5% of the account, and a seventh open trade', () => {
    expect(mk().openMarket('u', { ...ord, lots: 2 }, T0)).toBe('too_big'); const b = mk(); for (let i = 0; i < 6; i++) expect(typeof b.openMarket('u', { ...ord, entry: 2400 + i * 0.01 }, T0)).toBe('object'); expect(b.openMarket('u', ord, T0)).toBe('full');
  });
  it('an AI-confirmed order counts in the AI column', () => { const b = mk(); b.openMarket('u', { ...ord, source: 'ai' }, T0); b.advance([bar(1, 2401, 2411)]); expect(b.snapshot('u', 2411).score.ai.trades).toBe(1); });
});

describe('the AI does not pay for one idea twice', () => {
  const plan = (entry: number, direction: 'long' | 'short' = 'long') => ({ direction, entry, stop: direction === 'long' ? 1411.33 : 1435, targets: [direction === 'long' ? 1445 : 1390], reason: 'Support', rr: 2, rr2: null, risk: 10 }), at = { time: T0, open: 1425, high: 1426, low: 1424, close: 1425 };
  const go = (b: PaperBook, entry: number, dir?: 'long' | 'short') => b.aiPlan('u', plan(entry, dir), at, 'M15', M, 'XPTUSD'), ais = (b: PaperBook) => b.aiTrades('u', 'XPTUSD');
  it('replaces the plan that still waits with the newer one', () => { const b = mk(); for (const e of [1422.3, 1421.8, 1422.05]) expect(typeof go(b, e)).toBe('object'); expect(ais(b).map((o) => o.signal.entryPrice)).toEqual([1422.05]); expect(b.account('u').orders.filter((o) => o.status === 'cancelled').map((o) => o.pnl)).toEqual([0, 0]); });
  it('adds nothing while a trade is open there, and still trades another market', () => { const b = mk(); go(b, 1422); b.advance([{ time: T0 + M, open: 1423, high: 1424, low: 1420, close: 1421 }], 'XPTUSD'); expect(ais(b)[0]!.status).toBe('open'); expect(go(b, 1421)).toBe('busy'); expect(go(b, 1424, 'short')).toBe('busy'); expect(ais(b)).toHaveLength(1); expect(typeof b.aiPlan('u', { ...plan(2399), stop: 2393, targets: [2411] }, bar(0, 2399, 2401), 'M15', M)).toBe('object'); });
  it('never takes the place of an order the person asked for', () => { const b = mk(); b.waitFor('u', { direction: 'long', entry: 1420, stop: 1410, target: 1440, rr: 2, risk: 10, wait: 'limit', source: 'ai', symbol: 'XPTUSD' }, at, 'M15', M); expect(go(b, 1422)).toBe('busy'); expect(ais(b).map((o) => o.signal.entryPrice)).toEqual([1420]); });
  it('refuses a second Confirm of the same idea, in words, and lets the other side and the ticket through', () => {
    const b = mk(), o = { direction: 'long' as const, entry: 1422, stop: 1411.33 }; expect(b.twice('u', 'XPTUSD', o)).toBeNull(); b.openMarket('u', { source: 'manual', ...o, target: 1445, rr: 2, symbol: 'XPTUSD' }, T0); expect(b.twice('u', 'XPTUSD', o)).toBeNull();
    b.openMarket('u', { source: 'ai', ...o, target: 1445, rr: 2, symbol: 'XPTUSD' }, T0); expect(b.twice('u', 'XPTUSD', { ...o, entry: 1421.8 })).toContain("The AI's Platinum buy is open already."); expect(b.twice('u', 'XPTUSD', { direction: 'short', entry: 1422, stop: 1430 })).toBeNull(); expect(b.twice('u', 'BTCUSD', o)).toBeNull();
    const w = mk(); go(w, 1422); expect(w.twice('u', 'XPTUSD', { direction: 'long', entry: 1422, stop: 1411.33 })).toBe('same');
  });
  it('rests until tomorrow after three losses in a row, and a win ends the row', () => {
    let t = T0; const run = (results: number[]) => { t = T0; const b = new PaperBook(join(mkdtempSync(join(tmpdir(), 'paper-')), 'p.json'), { now: () => t }); for (const r of results) { t += 1000; const o = b.openMarket('u', { source: 'ai', direction: 'long', entry: 2400, stop: 2395, target: 2410, rr: 2 }, T0); if (typeof o === 'string') throw new Error(o); b.cancel('u', o.id, r > 0 ? 2408 : 2396); } return b; };
    expect(run([-1, -1]).resting('u')).toBe(false); expect(run([-1, -1, 1]).resting('u')).toBe(false); const b = run([1, -1, -1, -1]); expect(go(b, 1422)).toBe('resting'); expect(b.snapshot('u', 2400).resting).toBe(true); expect(b.describe('u', 2400)).toContain('rest until tomorrow'); t = T0 + 86_400_000; expect(b.resting('u')).toBe(false); expect(typeof go(b, 1422)).toBe('object');
  });
});
