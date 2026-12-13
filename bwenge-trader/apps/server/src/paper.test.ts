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
    const mid = b.snapshot('u1', 2405); expect(mid.open[0]!.floatingR).toBe(1); expect(mid.equity).toBeCloseTo(10_100, 0);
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
