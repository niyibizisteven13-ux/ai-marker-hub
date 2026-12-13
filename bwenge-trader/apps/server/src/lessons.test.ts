import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Candle } from '@bwenge/engine';
import { validatePlan } from '@bwenge/core';
import { PaperBook, replayPlan, type PaperOrder } from './paper.js';
import { TradeJournal, alignmentOf, explainOutcome, type TradeContext } from './lessons.js';

const M = 900_000, T0 = Date.UTC(2026, 11, 9, 10, 0);
const bar = (i: number, low: number, high: number, close = (low + high) / 2): Candle => ({ time: T0 + i * M, open: close, high, low, close });
const tmp = () => join(mkdtempSync(join(tmpdir(), 'lessons-')), 'f.json');
const BEAR: TradeContext = { bias: 'bearish', biasScore: -40, regime: 'trending', trends: { H1: 'down', H4: 'down' }, session: 'London' };
const BULL: TradeContext = { bias: 'bullish', biasScore: 45, regime: 'trending', trends: { H1: 'up', H4: 'up' }, session: 'London' };
// The bitcoin buy from the chart: entry 48150, stop 47890, target 48745 (2.3R), price about 48300 when planned.
const btcPlan = () => { const r = validatePlan({ direction: 'long', entry: 48150, stop: 47890, targets: [48745], reason: 'support' }, { price: 48300, atr: 200, open: true, blocked: null }); if (!r.ok) throw new Error(r.error); return r.plan; };

describe('bitcoin paper orders and the trade memory', () => {
  it('a bitcoin AI plan is followed with bitcoin sizing, settles only on bitcoin candles, and a stop-out says why and is reported once', () => {
    const closed: Array<[string, PaperOrder]> = []; const b = new PaperBook(tmp(), { now: () => T0, onClose: (u, o) => closed.push([u, o]) });
    const o = b.aiPlan('u1', btcPlan(), bar(0, 48250, 48320), 'M15', M, 'BTCUSD', BEAR); if (typeof o === 'string') throw new Error(o);
    expect(o.signal.symbol).toBe('BTCUSD'); expect(o.lots).toBeCloseTo(0.38, 2); expect(o.riskAmount).toBeLessThanOrEqual(100);
    b.advance([bar(1, 2390, 2410)], 'XAUUSD'); expect(b.account('u1').orders[0]!.status).toBe('pending'); // gold candles never touch a bitcoin order
    b.advance([bar(1, 48100, 48260), bar(2, 48120, 48210), bar(3, 47880, 48150, 47906)], 'BTCUSD');
    const c = b.account('u1').orders[0]!; expect(c.outcome).toBe('sl'); expect(c.rNet!).toBeLessThan(-1); expect(closed).toHaveLength(1);
    expect(c.why).toMatch(/filled at 48150 and hit the stop 47890/); expect(c.why).toMatch(/best 48210/); expect(c.why).toMatch(/H1 and H4 trends were down; the technical bias was bearish/);
    expect(b.describe('u1', (s) => (s === 'BTCUSD' ? 47906 : null))).toMatch(/BTC AI long[\s\S]*Why: It filled/);
  });
  it('replays an untracked plan with the same rules (fills, then stopped) and reports a plan still running as null', () => {
    const cs = [bar(0, 48250, 48320), bar(1, 48100, 48260), bar(2, 48120, 48210), bar(3, 47880, 48150)];
    expect(replayPlan(btcPlan(), 'BTCUSD', T0 + 60_000, cs, 'M15', M)).toMatchObject({ outcome: 'sl', best: 48210 });
    expect(replayPlan(btcPlan(), 'BTCUSD', T0 + 60_000, cs.slice(0, 3), 'M15', M)).toBeNull();
  });
  it('an order that never fills says how close it came', () => {
    expect(explainOutcome({ symbol: 'BTCUSD', direction: 'long', entry: 48150, stop: 47890, outcome: 'expired', nearest: 48190 })).toMatch(/never filled.*closest it got was 48190.*nothing was lost/);
  });
  it('groups trades by conditions, shows the "everything looked good" bucket, and warns when trades like now mostly lost', () => {
    const j = new TradeJournal(tmp()); expect(alignmentOf('long', BULL)).toBe('aligned'); expect(alignmentOf('long', BEAR)).toBe('against');
    for (let i = 0; i < 6; i++) j.add({ id: `a${i}`, user: 'u', symbol: 'BTCUSD', source: 'ai', direction: 'long', entry: 48150, stop: 47890, outcome: i < 5 ? 'sl' : 'tp', r: i < 5 ? -1.05 : 2.2, ctx: BEAR, openedAt: T0, closedAt: T0 + i });
    for (let i = 0; i < 3; i++) j.add({ id: `b${i}`, user: 'u', symbol: 'BTCUSD', source: 'ai', direction: 'long', entry: 48150, stop: 47890, outcome: 'tp', r: 2.2, ctx: BULL, openedAt: T0, closedAt: T0 + 10 + i });
    expect(j.add({ id: 'a0', user: 'u', symbol: 'BTCUSD', source: 'ai', direction: 'long', entry: 1, stop: 0, outcome: 'sl', r: -1, openedAt: 0, closedAt: 0 })).toBeNull();
    const text = j.lessons('BTCUSD', BEAR); expect(text).toMatch(/all: 9 trades, 4 won/); expect(text).toMatch(/Everything looked good[^:]*: 3 trades, 3 won \(100%\)/); expect(text).toMatch(/Against the trend and bias: 6 trades, 1 won/); expect(text).toMatch(/MOSTLY LOST/);
    expect(j.warnFor('BTCUSD', 'long', BEAR)).toMatch(/WARNING: 6 past buys on Bitcoin.*won only 1/); expect(j.warnFor('BTCUSD', 'long', BULL)).toBeNull(); expect(j.lessons('XAUUSD')).toMatch(/no finished trades yet/);
    expect(new TradeJournal((j as any).file).size()).toBe(9); // kept on disk
  });
});
