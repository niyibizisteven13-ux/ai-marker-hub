import { describe, expect, it } from 'vitest';
import { closedIndex, prepareTf, TF_MS, trendAt, type Candle, type Timeframe } from '@bwenge/engine';
import { CASES, factsAt, snapshot } from './askSnapshots.js';
import { BREAKS } from './breaks.js';
import { breakTest, factFor, factsOf, framesFor, headOf, sayFacts, setupsOf, twoWays } from './marketFacts.js';

const way = (x: ReturnType<typeof factsAt>, tf: Timeframe) => x.trends.find((t) => t.tf === tf)?.way;
describe('the facts of a market', () => {
  it('reads every trend once, from closed candles, with the rule of the engine', () => {
    for (const name of CASES) {
      const s = snapshot(name), x = factsAt(s, 'M5'); expect(x.trends.map((t) => t.tf)).toEqual(['D1', 'H4', 'H1', 'M15', 'M5']);
      for (const t of x.trends) { const p = prepareTf(s.sets[t.tf]!, t.tf); expect(t.way, `${name} ${t.tf}`).toBe(trendAt(p, closedIndex(p, s.now))); }
      if (name === 'stale') continue; const last = s.sets.H4!.at(-1)!, wild: Candle = { ...last, time: last.time + TF_MS.H4, open: last.close, high: last.close * 2, low: last.close / 2, close: last.close * 2 };
      expect(factsOf({ symbol: s.symbol, now: s.now, open: true, price: s.price, priceAt: s.priceAt, chart: 'M5', source: 'x', sets: { ...s.sets, H4: [...s.sets.H4!, wild] } }).trends).toEqual(x.trends); // a candle that still runs changes nothing
    }
  });
  it('a rally inside a downtrend: the longer trend and today are told apart', () => {
    const x = factsAt(snapshot('rally'), 'M5'); expect([x.verdict, way(x, 'D1'), way(x, 'H4')]).toEqual(['No trade', 'down', 'up']); expect(x.today!.pct).toBeCloseTo(4.18, 1);
    const t = headOf(x); expect(t.startsWith('**No trade: Silver**\n')).toBe(true); expect(t).toContain('- Longer trend: day down, 4-hour up'); expect(t).toContain('- Today: up 4.2%, from 40.448 to 42.137'); expect(x.reason.split(/(?<=[.!?]) /)).toHaveLength(2);
  });
  it('levels follow the chart', () => {
    const s = snapshot('rally'), wide = (tf: Timeframe) => { const w = factsAt(s, tf).ways!; return w.up.trigger - w.down.trigger; }, five = factsAt(s, 'M5').ways!;
    expect(wide('M5')).toBeLessThan(1); expect(wide('M5')).toBeLessThan(wide('H4')); expect(five.up.trigger).toBeLessThan(47.278); expect(five.down.trigger).toBeGreaterThan(40.285); // the levels of the day chart they were given before
    expect(five.up.frame).toBe('M5'); expect(factsAt(s, 'H4').ways!.up.frame).toBe('H4'); expect(framesFor('M5')).toContain('M15');
  });
  it('a setup is never half', () => {
    for (const name of CASES) for (const tf of ['M5', 'M15', 'H1', 'H4'] as Timeframe[]) {
      const x = factsAt(snapshot(name), tf), t = setupsOf(x); if (!t) { expect(name, tf).toBe('stale'); continue; } for (const w of ['candle', 'Stop ', 'target ', 'Cancelled']) expect(t, `${name} ${tf}`).toContain(w); expect(t).toMatch(/\((?:tested|untested|tested, did not pass), /);
      if (x.ways) { const { up, down } = x.ways; expect(up.stop < up.trigger && up.trigger < up.target && down.stop > down.trigger && down.trigger > down.target).toBe(true); expect(up.trigger > x.price! && down.trigger < x.price!).toBe(true); }
    }
  });
  it('says Buy only where a method passed its test', () => {
    const b = factsAt(snapshot('breakout'), 'M5'); expect(b.verdict).toBe('Buy'); expect(setupsOf(b)).toContain('(tested, day candles)');
    const w = factsAt(snapshot('waiting'), 'M5'); expect(w.verdict).toBe('No trade'); expect(w.tested.legs).toHaveLength(2);
    const s = snapshot('breakout'), t = s.near('M5'), not = factsOf({ symbol: s.symbol, now: s.now, open: true, price: s.price, priceAt: s.priceAt, chart: 'M5', source: 'x', sets: s.sets, tested: { decision: t.decision, frame: t.frame, why: t.why, legs: t.legs, passed: false } }); expect(not.verdict).toBe('No trade'); expect(not.tested.legs).toEqual([]);
  });
  it('old prices mean no trade and no levels', () => { const x = factsAt(snapshot('stale'), 'M5'); expect([x.stale, x.verdict, x.ways, x.tested.legs]).toEqual([true, 'No trade', null, []]); expect(sayFacts(x)).toContain('too old to trade on'); });
  it('a closed market has no setup', () => { const s = snapshot('range'), x = factsOf({ symbol: s.symbol, now: s.now, open: false, price: s.price, priceAt: s.priceAt, chart: 'M5', source: 'x', sets: s.sets }); expect([x.verdict, x.ways]).toEqual(['No trade', null]); expect(x.reason).toContain('is closed'); });
  it('a reason needs a source and a time, and has to fit the move', () => {
    const s = snapshot('nonews'), at = s.now - 3_600_000, x = (cause: object | null) => factsOf({ symbol: s.symbol, now: s.now, open: true, price: s.price, priceAt: s.priceAt, chart: 'M5', source: 'Binance', sets: s.sets, cause: cause as never }), good = { why: 'The dollar fell after weak jobs data', source: 'Reuters', at, sure: 'likely', way: 'up' };
    expect(sayFacts(x(null))).toContain('I found no confirmed reason for the move.'); expect(sayFacts(x(good))).toContain('The dollar fell after weak jobs data (Reuters, 14:00 UTC). Reported, not proven.');
    for (const bad of [{ ...good, source: '' }, { ...good, sure: 'possible' }, { ...good, way: 'down' }, { ...good, at: s.now - 3 * 86_400_000 }]) expect(x(bad).cause).toBeNull(); expect(factFor(x(null))).toContain('never give one');
  });
  it('names the source and the time of the prices', () => { for (const name of CASES) expect(sayFacts(factsAt(snapshot(name), 'M5'))).toMatch(/Prices: (?:Hyperliquid|Binance), [^.]*\d\d:\d\d UTC\. Trends from closed candles\.$/); });
  it('survives too little data', () => { const x = factsOf({ symbol: 'XAGUSD', now: 1e12, open: true, price: null, priceAt: null, chart: 'M5', source: 'Hyperliquid', sets: {} }); expect(x.verdict).toBe('No trade'); expect(sayFacts(x)).toContain('I have no price'); expect(twoWays('M5', [], [], 1, 1, 0)).toBeNull(); });
  it('the break rule did not pass, so no market may call it tested', () => { const all = Object.values(BREAKS.results as Record<string, Record<string, { n: number; r: number; give: number }>>).flatMap((x) => Object.values(x)).filter((x) => x.n >= 30); expect(all.length).toBeGreaterThan(8); expect(all.reduce((a, x) => a + x.r * x.n, 0)).toBeLessThan(0); expect(breakTest('XAGUSD', 'M5')).toBeNull(); expect(breakTest('GBPUSD', 'M5')).toBeNull(); });
});
