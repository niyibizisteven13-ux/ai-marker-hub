import { describe, expect, it } from 'vitest';
import type { Candle, Signal } from '@bwenge/engine';
import { cautionOf, NORMAL } from './caution.js';
import { DEFAULT_BOT, decide, type MarketView } from './bot.js';
import type { Outlook, Quality } from './predict.js';
import type { RadarView } from './radar.js';

const radar = (heat: RadarView['heat'], tilt: RadarView['tilt']): RadarView => ({ symbol: 'XAUUSD', at: 0, heat, heatScore: 0, tilt, tiltScore: 0, themes: [], top: [], text: '', headlines: 10 });
const Q = (): Quality => ({ verdict: 'useful', auc: 0.6, testSize: 500, spread: 0.12, brier: 0.2, baseBrier: 0.24, text: 'ok' });
const outlook: Outlook = { buy: { chance: 0.6, expectedR: 0.4, base: 0.5 }, sell: { chance: 0.4, expectedR: -0.1, base: 0.48 }, lean: 'buy', quality: { buy: Q(), sell: Q() } };
const sig = { id: 's1', symbol: 'XAUUSD', timeframe: 'M15', time: 0, direction: 'short', entryPrice: 2405, stopLoss: 2410, takeProfits: [2395], riskReward: 2, confidence: 70, reasons: ['x'], tags: [], invalidationLevel: 2411, expiresAt: 1e15 } as unknown as Signal;
const view = (o: Partial<MarketView> = {}): MarketView => ({ symbol: 'XAUUSD', price: 2400, atr: 4, open: true, outlook, engineSignal: sig, ...o });
void ({} as Candle);

describe('news caution', () => {
  it('is normal when nothing is going on', () => { expect(cautionOf({ symbol: 'XAUUSD', radar: radar('calm', 'none'), eventMin: null, atrRatio: 1 })).toMatchObject({ level: 'normal', sizeMult: 1 }); });
  it('gets stricter the closer a big event is, and stands aside when everything piles up', () => {
    const far = cautionOf({ symbol: 'XAUUSD', eventMin: 200 }), near = cautionOf({ symbol: 'XAUUSD', eventMin: 20, eventTitle: 'CPI' });
    expect(far.level).toBe('normal'); expect(near.level).toBe('careful'); expect(near.sizeMult).toBeLessThan(1); expect(near.reasons[0]).toContain('CPI');
    expect(cautionOf({ symbol: 'XAUUSD', radar: radar('hot', 'up'), eventMin: 20, atrRatio: 2 }).level).toBe('severe');
  });
  it('news heat, volatility and a lean each count', () => {
    expect(cautionOf({ symbol: 'XAUUSD', radar: radar('active', 'down'), eventMin: null })).toMatchObject({ level: 'careful', lean: 'down' });
    expect(cautionOf({ symbol: 'XAUUSD', eventMin: null, atrRatio: 1.9 }).level).toBe('careful');
    expect(cautionOf({ symbol: 'XAUUSD', radar: radar('calm', 'up'), eventMin: null }).lean).toBeNull();
  });
  it('careful: smaller size, wider stop, shorter hold, more edge, and no trade against the news lean', () => {
    const c = cautionOf({ symbol: 'XAUUSD', radar: radar('active', 'down'), eventMin: 60 });
    const d = decide(view({ caution: { ...c, lean: null } }), DEFAULT_BOT, [], 0, () => null)[0] as { mult: number; stop: number; maxBars: number; why: string };
    expect(d.mult).toBeLessThan(1); expect(d.stop).toBeLessThan(2400 - 6); expect(d.maxBars).toBeLessThan(48); expect(d.why).toContain('Extra careful');
    const dn = decide(view({ caution: c }), DEFAULT_BOT, [], 0, () => null); // news leans down: the long and the engine's short
    expect(dn[0]).toMatchObject({ brain: 'model', skip: expect.stringMatching(/News caution/) }); expect(dn[1]).toMatchObject({ brain: 'engine', signal: { direction: 'short' }, mult: c.sizeMult });
  });
  it('severe: both brains stand aside; normal changes nothing', () => {
    expect(decide(view({ caution: cautionOf({ symbol: 'XAUUSD', radar: radar('hot', 'none'), eventMin: 10 }) }), DEFAULT_BOT, [], 0, () => null)).toEqual([{ brain: 'all', skip: expect.stringMatching(/Standing aside/) }]);
    expect(decide(view({ caution: NORMAL }), DEFAULT_BOT, [], 0, () => null)[0]).toMatchObject({ direction: 'long', mult: 1, stop: 2394 });
  });
  it('news of a kind that was measured can only add care', () => {
    const up = { label: 'Fed and rates', size: 2.4, way: 'up' as const, n: 31 }, one = cautionOf({ symbol: 'XAUUSD', eventMin: null, learned: up }); expect(one).toMatchObject({ level: 'careful', lean: 'up', sizeMult: 0.6 }); expect(one.reasons[0]).toContain('31 cases');
    expect(decide(view({ caution: one }), DEFAULT_BOT, [], 0, () => null).some((d) => 'signal' in d && d.signal)).toBe(false);
    expect(cautionOf({ symbol: 'XAUUSD', eventMin: null, learned: { ...up, size: 1.3, way: null } }).level).toBe('normal');
    for (const heat of ['calm', 'active', 'hot'] as const) for (const tilt of ['up', 'down', 'none'] as const) for (const eventMin of [null, 200, 60, 10]) for (const atrRatio of [1, 1.5, 2]) { const i = { symbol: 'XAUUSD' as const, radar: radar(heat, tilt), eventMin, atrRatio }, a = cautionOf(i), b = cautionOf({ ...i, learned: { ...up, way: 'down' } }); expect(b.sizeMult).toBeLessThanOrEqual(a.sizeMult); if (b.level !== 'severe') expect(b.extraEdge).toBeGreaterThanOrEqual(a.extraEdge); if (a.lean) expect(b.lean).toBe(a.lean); }
  });
});
