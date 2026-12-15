import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Learning, buildDiary, buildRules, checkRules, describeKey, diagnose, keysOf, lessonOf, mfeOf, summarize, tournament, type Lesson, type TradeInput } from './learning.js';
import { CHAMPION, SEED_CHALLENGERS } from './shadow.js';
import type { Outlook, Quality } from './predict.js';

const DAY = 86_400_000, T0 = Date.UTC(2026, 11, 10, 10, 0);
const trade = (o: Partial<TradeInput> = {}): TradeInput => ({ direction: 'long', entry: 2400, stop: 2394, best: 2401, outcome: 'sl', r: -1.07, bars: 5, atr: 4, regime: 'trending', align: 'aligned', ...o });
let n = 0;
// Sessions, sides and regimes cycle, so a test that wants one condition to stand out has to set it: nothing else is lopsided by accident.
const SESS = ['Asia', 'London', 'New York'], REG = ['trending', 'ranging'];
const les = (o: Partial<Lesson> = {}): Lesson => ({ id: `l${n++}`, at: T0 + n * 3_600_000, symbol: 'XAUUSD', variant: 'loose', real: false, direction: n % 2 ? 'long' : 'short', outcome: 'sl', r: -1, bars: 4, mfeR: 0.1, session: SESS[n % 3]!, regime: REG[n % 2]!, align: 'aligned', base: true, causes: [], ...o });
const mix = (count: number, avg: (i: number) => number, o: Partial<Lesson> = {}) => Array.from({ length: count }, (_, i) => les({ r: avg(i), ...o }));
const Q = (verdict: Quality['verdict']): Quality => ({ verdict, auc: 0.6, testSize: 500, spread: 0.12, brier: 0.2, baseBrier: 0.24, text: 'x' });
const outlook = (buy: number, sell: number): Outlook => ({ buy: { chance: buy, expectedR: 0.1, base: 0.4 }, sell: { chance: sell, expectedR: 0.1, base: 0.4 }, lean: 'none', quality: { buy: Q('weak'), sell: Q('weak') } });

describe('why a trade lost', () => {
  it('names the measured causes of a loss, and gives a winner none', () => {
    expect(diagnose(trade({ best: 2405.5 }))).toContain('reversed_after_working'); expect(diagnose(trade({ bars: 1, best: 2400.5 }))).toContain('stopped_fast'); expect(diagnose(trade({ align: 'against' }))).toContain('against_trend'); expect(diagnose(trade({ align: 'mixed' }))).toContain('mixed_trend');
    expect(diagnose(trade({ outcome: 'timeout', r: -0.2, bars: 48 }))).toContain('no_follow_through'); expect(diagnose(trade({ stop: 2397 }))).toContain('tight_stop'); expect(diagnose(trade({ regime: 'volatile' }))).toContain('volatile_market');
    expect(diagnose(trade({ outcome: 'tp', r: 1.4 }))).toEqual([]); expect(diagnose(trade({ best: 2401, bars: 6 }))).toEqual([]);
  });
  it('measures how far a trade went its way, in R, for both sides', () => { expect(mfeOf(trade({ best: 2403 }))).toBe(0.5); expect(mfeOf({ direction: 'short', entry: 2400, stop: 2406, best: 2394 })).toBe(1); expect(mfeOf(trade({ best: undefined }))).toBe(0); expect(mfeOf(trade({ best: 2390 }))).toBe(0); });
  it('a lesson keeps the market\'s numbers only when it followed the model\'s own exits', () => {
    const m = { id: 'a', at: T0, symbol: 'XAUUSD', variant: 'loose', real: false, session: 'London', vec: [0.12345, -0.5] };
    expect(lessonOf(trade(), { ...m, base: true }).vec).toEqual([0.123, -0.5]); expect(lessonOf(trade(), { ...m, base: false }).vec).toBeUndefined(); expect(lessonOf(trade(), { ...m, base: true })).toMatchObject({ stopAtr: 1.5, mfeR: 0.17, causes: [] });
  });
});
describe('the numbers behind a rule', () => {
  it('averages, with a 90% interval that narrows with more trades', () => { const a = summarize(Array.from({ length: 30 }, (_, i) => (i % 2 ? 1.5 : -1))), b = summarize(Array.from({ length: 300 }, (_, i) => (i % 2 ? 1.5 : -1))); expect(a.avgR).toBe(0.25); expect(b.hi90 - b.lo90).toBeLessThan(a.hi90 - a.lo90); expect(summarize([])).toMatchObject({ n: 0, avgR: 0 }); expect(a.winRate).toBe(0.5); });
  it('lists the facts of a trade a rule can be about, alone and in sensible pairs, in words a person can read', () => {
    const k = keysOf({ direction: 'long', session: 'Asia', regime: 'ranging', align: 'against', symbol: 'BTCUSD' }); expect(k).toEqual(expect.arrayContaining(['dir:long', 'sess:Asia', 'regime:ranging', 'align:against', 'sym:BTCUSD', 'align:against+dir:long', 'sym:BTCUSD+sess:Asia'])); expect(keysOf({ direction: 'short', session: 'London', align: 'unknown', symbol: 'XAUUSD' })).not.toContain('align:unknown');
    expect(describeKey('align:against+dir:long')).toBe('against the higher-timeframe trend buys'); expect(describeKey('sess:Asia')).toBe('in the Asia session');
  });
});
describe('the rulebook', () => {
  it('makes a skip rule from a condition that keeps losing, the same way in the older and the newer half', () => {
    const rules = buildRules([...mix(60, (i) => (i % 5 === 0 ? 1.4 : -1), { align: 'against' }), ...mix(60, (i) => (i % 2 ? 1.4 : -1), { align: 'aligned' })], T0);
    const r = rules.find((x) => x.key === 'align:against')!; expect(r).toMatchObject({ kind: 'avoid', n: 60 }); expect(r.avgR).toBeLessThan(-0.3); expect(r.text).toMatch(/^Skip against the higher-timeframe trend: 60 trades averaged -0\.\d+R and won 20%/); expect(rules.some((x) => x.key === 'align:aligned')).toBe(false);
  });
  it('makes a favour rule from a condition that keeps winning', () => { const rules = buildRules(mix(60, (i) => (i % 3 === 0 ? -1 : 1.6), { session: 'London' }), T0); expect(rules.find((x) => x.key === 'sess:London')).toMatchObject({ kind: 'favour' }); });
  it('does not trust too few trades, one unlucky stretch, a thin result, or trades that did not follow the model\'s exits', () => {
    expect(buildRules(mix(20, () => -1, { align: 'against' }), T0)).toEqual([]);
    expect(buildRules([...mix(30, () => -1.2, { align: 'against' }), ...mix(30, () => 1.5, { align: 'against' })], T0).find((x) => x.key === 'align:against')).toBeUndefined();
    expect(buildRules(mix(60, (i) => [0.5, -0.5, 0.3, -0.35, 0][i % 5]!, { align: 'against' }), T0)).toEqual([]);
    expect(buildRules(mix(80, () => -1, { align: 'against', base: false }), T0)).toEqual([]);
  });
  it('keeps a pair only when its parts do not already say it, and never more than the limit', () => {
    const loser = mix(80, (i) => (i % 5 === 0 ? 1.2 : -1), { align: 'against', direction: 'long' }); const keys = buildRules(loser, T0).map((r) => r.key); expect(keys).not.toContain('align:against+dir:long'); expect(keys).toEqual(expect.arrayContaining(['align:against', 'dir:long']));
    expect(buildRules(Array.from({ length: 12 }, (_, s) => mix(60, (i) => (i % 5 === 0 ? 1.2 : -1), { symbol: `S${s}` })).flat(), T0, { maxRules: 3 })).toHaveLength(3);
  });
  it('blocks a trade a rule says to skip, sizes up one it favours, and ignores everything else', () => {
    const rules = buildRules([...mix(60, (i) => (i % 5 === 0 ? 1.4 : -1), { align: 'against' }), ...mix(60, (i) => (i % 3 === 0 ? -1 : 1.6), { session: 'Asia' })], T0);
    expect(checkRules(rules, { direction: 'long', session: 'London', regime: 'trending', align: 'against', symbol: 'XAUUSD' }).block?.key).toBe('align:against'); const fav = checkRules(rules, { direction: 'long', session: 'Asia', regime: 'trending', align: 'aligned', symbol: 'XAUUSD' }); expect(fav.block).toBeNull(); expect(fav.favoured.map((r) => r.key)).toContain('sess:Asia'); expect(fav.mult).toBe(1 + 0.25 * Math.min(2, fav.favoured.length)); expect(fav.mult).toBeGreaterThan(1);
    expect(checkRules(rules, { direction: 'long', session: 'London', regime: 'trending', align: 'mixed', symbol: 'XAUUSD' })).toMatchObject({ block: null, mult: 1 });
  });
});
describe('the tournament', () => {
  const rows = (id: string, rs: number[]) => rs.map((r, i) => les({ variant: id, r, at: T0 + i * 1000 }));
  const vs = SEED_CHALLENGERS.map((v) => ({ ...v }));
  it('promotes a challenger that clearly beats the champion\'s twin on enough trades, and only then', () => {
    const win = rows('wide', Array.from({ length: 50 }, (_, i) => (i % 3 === 0 ? -1 : 1.3))), twin = rows('twin', Array.from({ length: 50 }, (_, i) => (i % 2 ? 1 : -1.07)));
    expect(tournament(vs, [...win, ...twin], CHAMPION).promote?.id).toBe('wide'); expect(tournament(vs, [...rows('wide', win.map((l) => l.r).slice(0, 20)), ...twin], CHAMPION).promote).toBeNull();
    expect(tournament(vs, [...win, ...rows('twin', Array.from({ length: 50 }, (_, i) => (i % 3 === 0 ? -1 : 1.3)))], CHAMPION).promote).toBeNull();
  });
  it('retires a challenger that is confidently losing, but never the twin, the loose one or the control', () => {
    const bad = (id: string) => rows(id, Array.from({ length: 70 }, (_, i) => (i % 4 === 0 ? 1 : -1))); const res = tournament(vs, ['quick', 'twin', 'loose', 'control'].flatMap(bad), CHAMPION); expect(res.retire).toEqual(['quick']);
  });
});
describe('the diary', () => {
  it('says what finished, why trades lost, which rules changed and what happens tomorrow', () => {
    const day = [les({ real: true, variant: 'champion', r: -1.07, causes: ['against_trend'] }), les({ real: true, variant: 'champion', r: 1.4 }), les({ r: -1, causes: ['against_trend', 'stopped_fast'] }), les({ r: -1, causes: ['against_trend'] })];
    const after = buildRules([...mix(60, (i) => (i % 5 === 0 ? 1.4 : -1), { align: 'against' }), ...mix(60, (i) => [1, -1, 0.5, -0.5, 0][i % 5]!, { align: 'aligned' })], T0), d = buildDiary('2026-12-10', day, [], after, [{ at: T0, kind: 'promoted', text: 'The champion changed: "Wide stop" won.' }]);
    expect(d.headline).toBe('Learned something new today.'); expect(d.lines[0]).toBe('The demo account finished 2 trades: +0.33R (1 won).'); expect(d.lines.join('\n')).toMatch(/Why trades lost: 3 lost, most often because it went against the higher-timeframe trend \(3 of them\)/); expect(d.lines.join('\n')).toContain('New rule: Skip against the higher-timeframe trend'); expect(d.lines.join('\n')).toContain('The champion changed'); expect(d.lines.at(-1)).toBe('Tomorrow: it will skip against the higher-timeframe trend.');
    expect(buildDiary('2026-12-11', [], [], [], []).headline).toBe('Quiet day: nothing finished.');
  });
});
describe('the learning store', () => {
  const mk = () => { const d = mkdtempSync(join(tmpdir(), 'learn-')); let t = T0; return { d, file: join(d, 'l.json'), at: (x: number) => { t = x; }, make: () => new Learning(join(d, 'l.json'), () => t) }; };
  it('keeps lessons across a restart, ignores a duplicate, and hands the model its own results as heavier training rows', () => {
    const { d, make } = mk(), l = make(); l.add(les({ id: 'a', vec: [0.1, 0.2], base: true })); l.add(les({ id: 'a' })); l.add(les({ id: 'b', base: false, vec: undefined })); expect(l.lessons()).toHaveLength(2); const again = make(); expect(again.lessons()).toHaveLength(2);
    expect(again.liveRecords()).toEqual([expect.objectContaining({ id: 'live-a', weight: 3, vec: [0.1, 0.2], source: 'live' })]); again.rememberVec('o1', [1, 2]); expect(again.takeVec('o1')).toEqual([1, 2]); expect(again.takeVec('o1')).toBeUndefined(); rmSync(d, { recursive: true, force: true });
  });
  it('opens a shadow trade per variant that wants one (skipping a busy variant and a ruled-out one), and turns the finished ones into lessons', () => {
    const { d, make } = mk(), l = make(); l.add(les({ id: 'seed' })); const m = { symbol: 'XAUUSD', price: 2400, atr: 4, time: T0, outlook: outlook(0.5, 0.3), ctx: { session: 'London', regime: 'trending', bias: 'bullish' }, align: () => 'aligned' as const, rules: () => ({ block: null }) };
    const first = l.openShadows(m); expect(first.map((p) => p.variant).sort()).toEqual(['control', 'loose', 'quick', 'runner', 'tight', 'wide']); expect(l.openShadows(m)).toEqual([]);
    const done = l.advanceShadows('XAUUSD', { time: T0 + 900_000, open: 2400, high: 2411, low: 2399, close: 2410 }); expect(done.length).toBeGreaterThan(0); expect(l.lessons().filter((x) => !x.real).every((x) => x.id.startsWith('sh-') || x.id === 'seed')).toBe(true); expect(l.lessons().find((x) => x.id.startsWith('sh-loose'))).toMatchObject({ outcome: 'tp', real: false, base: true });
    const blocked = make(); blocked.openShadows({ ...m, time: T0 + 5 * 900_000, rules: () => ({ block: { key: 'x' } as never }) }); expect(blocked.shadows().some((p) => p.variant === 'twin')).toBe(false); expect(blocked.shadows().some((p) => p.variant === 'loose')).toBe(true); rmSync(d, { recursive: true, force: true });
  });
  it('promotes a better challenger, resets the twin, keeps the old champion as a challenger, adds mutants, and waits six hours before looking again', () => {
    const { d, make, at } = mk(), l = make();
    for (let i = 0; i < 50; i++) { l.add(les({ id: `w${i}`, variant: 'wide', r: i % 3 === 0 ? -1 : 1.3, at: T0 + i })); l.add(les({ id: `t${i}`, variant: 'twin', r: i % 2 ? 1 : -1.07, at: T0 + i })); }
    at(T0 + DAY); const ev = l.runTournament(); expect(ev.some((e) => e.kind === 'promoted')).toBe(true); expect(l.champion()).toMatchObject({ id: 'champion', stopAtr: 2, rr: 1.5 }); expect(l.variants().find((v) => v.id === 'twin')).toMatchObject({ stopAtr: 2 }); expect(l.variants().some((v) => v.id.startsWith('prev-'))).toBe(true); expect(l.variants().some((v) => v.id === 'wide')).toBe(false);
    expect(l.lessons().filter((x) => x.variant === 'twin')).toHaveLength(0); expect(l.lessons().filter((x) => x.variant === 'twin-old')).toHaveLength(50); expect(l.variants().length).toBeGreaterThanOrEqual(8); expect(l.runTournament()).toEqual([]); at(T0 + DAY + 7 * 3_600_000); expect(l.runTournament().every((e) => e.kind !== 'promoted')).toBe(true); expect(make().champion().stopAtr).toBe(2); rmSync(d, { recursive: true, force: true });
  });
  it('writes yesterday\'s diary entry when the day changes, once, and the rulebook follows the lessons', () => {
    const { d, make, at } = mk(), l = make(); at(T0); expect(l.maybeDiary()).toBeNull(); for (let i = 0; i < 60; i++) l.add(les({ id: `x${i}`, align: 'against', r: i % 5 === 0 ? 1.4 : -1, at: T0 + i * 60_000, real: i % 10 === 0 }));
    at(T0 + 2 * 3_600_000); expect(l.maybeDiary()).toBeNull(); at(T0 + DAY); const e = l.maybeDiary()!; expect(e.day).toBe('2026-12-10'); expect(e.lines.join('\n')).toContain('New rule: Skip against the higher-timeframe trend'); expect(l.rules().map((r) => r.key)).toContain('align:against'); expect(l.maybeDiary()).toBeNull(); expect(l.diary()).toHaveLength(1);
    expect(l.check({ direction: 'long', session: 'London', regime: 'trending', align: 'against', symbol: 'XAUUSD' }).block).not.toBeNull(); expect(l.summary()).toMatchObject({ lessons: 60, rules: expect.any(Array), causes: expect.any(Object) }); rmSync(d, { recursive: true, force: true });
  });
});
