import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type LoggedSignal } from '@bwenge/core';
import type { Signal } from '@bwenge/engine';
import { liveCalls, oneTruth, px, recordText, sameRules, type MarketRow } from './markets.js';

const sig = (id: string, status = 'triggered') => ({ id, status, time: 1 }) as unknown as Signal, logged = (s: Signal): LoggedSignal => ({ signal: s, seenAt: 1, source: 'live' });
describe('markets in the browser', () => {
  it('shows only the server\'s live signal while the rules are the same, and keeps finished ones', () => {
    const log = [logged(sig('done', 'hit_sl')), logged(sig('mine'))], ids = (l: LoggedSignal[]) => l.map((x) => x.signal.id);
    expect(ids(oneTruth(log, null, true))).toEqual(['done']); expect(ids(oneTruth(log, sig('board'), true))).toEqual(['done', 'board']); expect(ids(oneTruth(log, sig('board'), false))).toEqual(['done', 'mine', 'board']);
  });
  it('knows when a person changed the rules', () => { expect(sameRules({ ...DEFAULT_SETTINGS, accountSize: 5, riskPercent: 2 })).toBe(true); expect(sameRules({ ...DEFAULT_SETTINGS, entryTf: 'H1' })).toBe(false); });
  it('ranks by a proven record and never hides a losing one', () => {
    const row = (id: string, avgR: number | null, trades = 50) => ({ id, open: true, signal: { time: 1 }, record: avgR === null ? null : { avgR, trades, winRate: 0.4, reliable: trades >= 30 } }) as unknown as MarketRow;
    expect(liveCalls([row('a', null), row('b', -0.1), row('c', 0.2), row('d', 3, 4)]).map((r) => r.id)).toEqual(['c', 'b', 'a', 'd']);
    expect(recordText(row('b', -0.1).record)).toBe('40% of 50 won, −0.10R each'); expect(recordText(row('d', 3, 4).record)).toBe('Only 4 past trades'); expect(px('EURUSD', 1.1)).toBe('1.10000');
  });
});
