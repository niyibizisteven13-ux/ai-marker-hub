import { describe, expect, it } from 'vitest';
import { faultsOf, only, sentenceGate, type Fault } from './answerCheck.js';
import { CASES, factsAt, snapshot } from './askSnapshots.js';
import { sayFacts } from './marketFacts.js';

const silver = factsAt(snapshot('rally'), 'M5'), gold = factsAt(snapshot('nonews'), 'M5'), coin = factsAt(snapshot('breakout'), 'M5'), kinds = (t: string, x = silver) => [...new Set(faultsOf(t, x).map((f) => f.kind))];
describe('the check on every answer', () => {
  it('rejects what was said about Silver', () => {
    const bad: Array<[string, Fault]> = [
      ['The 4-hour trend is down, so I stay short.', 'trend'], ['Short, because the day, 4 hours and hour point down.', 'trend'], ['Silver is mostly falling.', 'trend'], ['The overall trend is down.', 'trend'], ['The market is mostly falling today.', 'trend'],
      ['Short, weak: Silver', 'verdict'], ['My own view is short.', 'verdict'], ['I would sell here.', 'verdict'], ['I lean long for now.', 'verdict'], ['You should buy now.', 'verdict'],
      ['Sell at 41.96 with a stop at 42.28.', 'setup'], ['A good entry is 41.80.', 'setup'], ['If a 5-minute candle closes above 42.237, the buy side starts.', 'setup'],
      ['Silver rallied because of strong industrial demand.', 'reason'], ['It jumped after the Fed cut rates.', 'reason'], ['The rise is driven by investors looking for safety.', 'reason'],
    ];
    for (const [t, k] of bad) expect(kinds(t), t).toContain(k);
  });
  it('rejects a trend that turns within one answer', () => { expect(kinds('The 4-hour trend is up. The hour looks strong. Still, the 4-hour trend is down.')).toEqual(['trend']); });
  it('lets the truth through', () => {
    for (const t of ['The day trend is down, but the 4-hour trend is up.', 'Today it is up 4.2%.', 'The longer trends do not agree, so there is no clear direction.', 'There is no trade now.', 'I found no confirmed reason for the move.', 'Your stop limits what you can lose.', 'A stop loss closes a trade at a price you chose.', 'Wait until the day and the 4-hour trend agree.', 'The 1-hour and 15-minute trends are up, while the 5-minute trend is down.'])
      expect(faultsOf(t, silver), t).toEqual([]);
  });
  it('holds a Buy verdict too', () => { expect(kinds('There is no trade here, stay out.', coin)).toContain('verdict'); expect(kinds('I would sell here.', coin)).toContain('verdict'); expect(kinds('The tested method says buy.', coin)).toEqual([]); });
  it('no news means no reason', () => { expect(kinds('Gold rose after news from the Middle East.', gold)).toContain('reason'); expect(kinds('Gold is up today, and no source confirms why.', gold)).toEqual([]); });
  it('what code writes passes its own check', () => { for (const n of CASES) for (const tf of ['M5', 'M15', 'H1', 'H4'] as const) { const x = factsAt(snapshot(n), tf), t = sayFacts(x, { why: true }); expect(faultsOf(t, x).filter((f) => f.kind !== 'setup'), `${n} ${tf}`).toEqual([]); } });
  it('stops at the first wrong sentence, before it is on the screen', () => {
    let seen = ''; const g = sentenceGate(silver, (t) => { seen += t; }); for (const p of ['The day trend is ', 'down. The 4-ho', 'ur trend is down', ' too. So sell ', 'now.']) g.push(p); g.end();
    expect(seen.trim()).toBe('The day trend is down.'); expect(g.bad[0]!.kind).toBe('trend');
  });
  it('takes lines out of other texts that do not fit', () => { expect(only('- Volume: 0.7 times the usual day\n- 4-hour trend: down\n- I would sell here', silver)).toBe('- Volume: 0.7 times the usual day'); });
});
