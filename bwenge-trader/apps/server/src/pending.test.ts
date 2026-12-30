import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { BreakoutPlan } from './breakout.js';
import { createBroker } from './broker.js';
import { PaperBook } from './paper.js';
import { createPendingDesk, step, type Leg, type Setup, type Where } from './pending.js';

const T = Date.UTC(2026, 11, 9, 10), DAY_ACCOUNT = { broker: 'Example', server: 'Example-Demo', login: '987', demo: true, currency: 'USD', leverage: 500, balance: 10_000, equity: 10_000, margin: 0, free: 10_000 };
const plan = (o: Partial<BreakoutPlan> = {}): BreakoutPlan => ({ id: 'XAUUSD-M15-1', symbol: 'XAUUSD', ref: { kind: 'range', tf: 'M15', time: T - 7_200_000, end: T, bars: 8, high: 2403, low: 2400, quiet: 0.5 }, atr: 4, spread: 0.3, buffer: 0.6, legs: [{ side: 'buy', entry: 2404, stop: 2399, target: 2414 }, { side: 'sell', entry: 2399, stop: 2404, target: 2389 }], expires: T + 7_200_000, holdMs: 43_200_000, oco: true, mult: 1, why: 'A quiet range.', ...o });
const world = () => {
  const dir = mkdtempSync(join(tmpdir(), 'pend-')), c = { t: T }, now = () => c.t, notes: string[] = [], rule: { say: null | { percent: number; why: string }; asked: unknown[] } = { say: null, asked: [] }, told: Array<[string, string | undefined]> = [], setups: Setup[] = [];
  const book = new PaperBook(join(dir, 'p.json'), { now }), broker = createBroker({ file: join(dir, 'b.json'), calls: () => [], now }); let ok = true;
  const desk = createPendingDesk({ book, broker, setups, save: () => {}, now, real: () => ok, note: (_s, t) => notes.push(t), tell: (t, _b, _g, u) => told.push([t, u]), hold: (_d, mine, x) => { rule.asked.push({ mine, x }); return rule.say; } });
  /** The add-on, by hand: it says what the broker shows and hands back the lines it was given. */
  const key = broker.connect('ann'), at = { wait: [] as object[], open: [] as object[], done: [] as object[], did: [] as object[], demo: true, bot: true as boolean | undefined };
  const beat = (ms = 1_000) => { c.t += ms; const r = broker.sync(key, { account: { ...DAY_ACCOUNT, demo: at.demo }, mark: 'a'.repeat(24), trade: true, limits: { risk: 2, day: 5, open: 5 }, bot: at.bot, names: ['XAUUSDm'], quotes: [{ name: 'XAUUSDm', bid: 2411.35, ask: 2411.65, digits: 2, tick: 0.01, worth: 1, step: 0.01, least: 0.01, most: 50, gap: 0 }], wait: at.wait, open: at.open, done: at.done, did: at.did }); at.did = []; desk.sync(); return (r ?? '').split('\n').filter((l) => l.startsWith('P|')).map((l) => l.split('|')); };
  const start = () => { beat(); const id = broker.view('ann').accounts[0]!.id; broker.price('ann', id, 'XAUUSD'); beat(); beat(); const where: Where = { user: 'ann', account: id, label: 'Example ···987', demo: at.demo, currency: 'USD' }; return where; };
  return { rule, c, book, broker, desk, setups, notes, told, at, beat, start, paper: (p = plan(), more = {}) => desk.open(p, { mode: 'paper', percent: 1, maxPending: 4, maxSpread: 2, price: 2401.5, slip: 0.1, ...more }), real: (where: Where, p = plan(), more = {}) => desk.open(p, { mode: 'real', percent: 1, maxPending: 4, maxSpread: 2, price: 2401.5, where, ...more }), shut: () => { ok = false; } };
};
const states = (s: Setup | string) => (typeof s === 'string' ? s : s.legs.map((l) => l.state));

describe('waiting orders on paper money', () => {
  it('one fills at the market price with spread and slippage, the other is cancelled, and the target pays', () => {
    const w = world(), s = w.paper() as Setup; expect(states(s)).toEqual(['waiting', 'waiting']); expect(w.desk.waiting('paper')).toBe(2); w.desk.tick('XAUUSD', 2402, T + 1_000); expect(states(s)).toEqual(['waiting', 'waiting']);
    w.desk.tick('XAUUSD', 2404.5, T + 2_000); expect(states(s)).toEqual(['open', 'cancelled']); expect(s.legs[0]!.fill).toBeCloseTo(2404.5 + 0.15 + 0.1, 2); expect(w.desk.view('paper', () => 2408)[0]!.legs[0]!.now).toBeGreaterThan(0);
    w.desk.tick('XAUUSD', 2414.5, T + 3_000); expect(states(s)).toEqual(['closed', 'cancelled']); expect(s.legs[0]!.pnl).toBeGreaterThan(0); expect(w.book.snapshot('bot', () => 2414).balance).toBeCloseTo(10_000 + s.legs[0]!.pnl!, 2); expect(w.desk.score().trades).toBe(0); // the real account knows nothing of it
  });
  it('a gap over the stop loses more than planned, as it would for real', () => { const w = world(), s = w.paper() as Setup; w.desk.tick('XAUUSD', 2404.5, T + 1_000); w.desk.tick('XAUUSD', 2390, T + 2_000); expect(s.legs[0]!.state).toBe('closed'); expect(s.legs[0]!.pnl!).toBeLessThan(-s.legs[0]!.risk); });
  it('orders on their own both fill, and orders end when their time is up', () => {
    const w = world(), s = w.paper(plan({ oco: false })) as Setup; w.desk.tick('XAUUSD', 2404.5, T + 1_000); expect(states(s)).toEqual(['open', 'waiting']); w.desk.tick('XAUUSD', 2398, T + 2_000); expect(states(s)).toEqual(['closed', 'open']);
    const x = world(), e = x.paper() as Setup; x.desk.tick('XAUUSD', 2402, T + 7_200_001); expect(states(e)).toEqual(['expired', 'expired']); expect(x.book.snapshot('bot', () => 2402).balance).toBe(10_000);
  });
  it('the same range is never used twice, one setup a market, and the limit of waiting orders holds', () => {
    const w = world(); expect(w.paper(plan(), { maxPending: 1 })).toMatch(/limit is 1/); w.paper(); expect(w.paper()).toMatch(/already used/); expect(w.paper(plan({ id: 'b' }))).toMatch(/already placed/); expect(w.desk.cancel('paper', 'You took it off.')).toBe(2); expect(states(w.setups[0]!)).toEqual(['cancelled', 'cancelled']); expect(w.paper()).toMatch(/already used/); expect(w.book.account('bot').orders).toHaveLength(2);
  });
  it('never reaches the broker', () => { const w = world(); w.start(); w.paper(); w.desk.tick('XAUUSD', 2404.5, T + 60_000); expect(w.beat()).toEqual([]); });
});

describe('waiting orders at the broker', () => {
  const accept = (w: ReturnType<typeof world>, lines: string[][]) => { lines.forEach((l, i) => { const t = String(7001 + i); w.at.wait.push({ id: t, symbol: 'XAUUSDm', side: l[5] === 'B' ? 'long' : 'short', lots: Number(l[6]), price: Number(l[7]), sl: Number(l[8]), tp: Number(l[9]), until: T + 7_200_000, tag: l[11] }); w.at.did.push({ id: l[1], ok: true, sure: true, price: Number(l[7]), lots: Number(l[6]), text: 'ok', ticket: t }); }); };
  it('goes out once, moved to the broker\'s own price, and is only waiting when the broker says so', () => {
    const w = world(), where = w.start(), s = w.real(where) as Setup; expect(states(s)).toEqual(['sending', 'sending']); const lines = w.beat(); expect(lines).toHaveLength(2); expect(lines[0]!.slice(3, 6)).toEqual(['place', 'XAUUSDm', 'B']); expect(Number(lines[0]![7])).toBe(2414); expect(Number(lines[0]![6])).toBe(0.2); // 1% of 10,000 over 5.00
    expect(states(s)).toEqual(['sending', 'sending']); expect(w.beat()).toEqual([]); accept(w, lines); w.beat(); expect(states(s)).toEqual(['waiting', 'waiting']); expect(s.legs[0]!.ticket).toBe('7001'); expect(w.book.account('bot').orders).toHaveLength(0);
  });
  it('fills, cancels the other and closes only from what the broker reports, with the broker\'s money', () => {
    const w = world(), where = w.start(), s = w.real(where) as Setup, lines = w.beat(); accept(w, lines); w.beat(); w.desk.tick('XAUUSD', 2420, w.c.t); expect(states(s)).toEqual(['waiting', 'waiting']); // our own price means nothing here
    const [b] = w.at.wait.splice(0, 1) as Array<{ id: string; tag: string }>; w.at.open = [{ id: b!.id, symbol: 'XAUUSDm', side: 'long', lots: 0.2, entry: 2414.2, price: 2415, sl: 2409, tp: 2424, profit: 16, time: w.c.t, tag: b!.tag }]; w.beat(); expect(states(s)).toEqual(['open', 'waiting'].map((x, i) => (i ? 'removing' : x))); expect(s.legs[0]!.fill).toBe(2414.2);
    const off = w.beat(); expect(off).toHaveLength(1); expect(off[0]!.slice(3, 4)).toEqual(['remove']); expect(off[0]![10]).toBe('7002'); w.at.wait = []; w.beat(); w.beat(7_000); w.beat(7_000); expect(states(s)).toEqual(['open', 'cancelled']); expect(s.legs[1]!.note).toMatch(/other order filled/);
    expect(w.desk.view('real', () => 1)[0]!.legs[0]!.now).toBe(16); w.at.open = []; w.at.done = [{ id: b!.id, symbol: 'XAUUSDm', side: 'long', lots: 0.2, net: 195.4, time: w.c.t, tag: b!.tag }]; w.beat(); expect(states(s)).toEqual(['closed', 'cancelled']); expect(w.desk.score()).toMatchObject({ trades: 1, wins: 1, net: 195.4 }); expect(w.told.at(-1)![1]).toBe('ann'); expect(w.book.snapshot('bot', () => 2415).balance).toBe(10_000);
  });
  it('an answer that never comes is looked for and never sent again', () => {
    const w = world(), where = w.start(), s = w.real(where, plan({ legs: [plan().legs[0]!], oco: false })) as Setup, lines = w.beat(); expect(lines).toHaveLength(1); for (let i = 0; i < 28; i++) expect(w.beat()).toEqual([]); expect(states(s)).toEqual(['unsure']); expect(w.desk.busy('XAUUSD', 'real')).toBe(true);
    const found = world(), wh = found.start(), f = found.real(wh, plan({ legs: [plan().legs[0]!], oco: false })) as Setup, l = found.beat(); for (let i = 0; i < 28; i++) found.beat(); accept(found, l); found.at.did = []; found.beat(); expect(states(f)).toEqual(['waiting']); expect(f.legs[0]!.ticket).toBe('7001');
    for (let i = 0; i < 60; i++) expect(w.beat()).toEqual([]); expect(states(s)).toEqual(['cancelled']); expect(s.legs[0]!.note).toMatch(/no such order/);
  });
  it('a missing snapshot is not a cancelled order', () => { const w = world(), where = w.start(), s = w.real(where) as Setup; accept(w, w.beat()); w.beat(); const keep = w.at.wait; w.at.wait = []; w.beat(); expect(states(s)).toEqual(['waiting', 'waiting']); w.at.wait = keep; w.beat(); expect(s.legs[0]!.gone).toBeUndefined(); w.c.t += 600_000; w.desk.sync(); expect(states(s)).toEqual(['waiting', 'waiting']); });
  it('says no when the switch, the account or the price is not right', () => {
    const w = world(), where = w.start(); expect(w.real(where, plan(), { price: 2300 })).toMatch(/too far/); expect(w.real(where, plan(), { maxSpread: 0.1 })).toMatch(/spread/); w.at.bot = false; w.beat(); expect(w.real(where)).toMatch(/AllowBot/); w.at.bot = undefined; w.beat(); expect(w.real(where)).toMatch(/Download the add-on again/); w.at.bot = true; w.at.demo = false; w.beat(); expect(w.real(where)).toMatch(/accept the risk/); w.broker.agree('ann'); w.shut(); expect(w.real(where)).toMatch(/not open on this server/); expect(w.setups).toHaveLength(0); expect(w.beat()).toEqual([]);
  });
  it('the risk manager can hold a real order back or make it smaller, and never touches paper', () => {
    const w = world(), where = w.start(), usual = w.real(where) as Setup, lots = usual.legs[0]!.lots; w.paper(); expect(w.rule.asked).toHaveLength(1); expect(w.rule.asked[0]).toMatchObject({ mine: [], x: { symbol: 'XAUUSD', sides: ['long', 'short'], percent: 1 } });
    const no = world(), a = no.start(); no.rule.say = { percent: 0, why: 'The day’s loss limit is reached.' }; expect(no.real(a)).toBe('Risk manager: The day’s loss limit is reached.'); expect(no.beat()).toEqual([]); expect(no.setups).toHaveLength(0);
    const less = world(), b = less.start(); less.rule.say = { percent: 0.5, why: '' }; const s = less.real(b, plan(), { lots: 5 }) as Setup; expect(s.legs[0]!.lots).toBeCloseTo(lots / 2, 2); expect(s.legs[0]!.risk).toBeLessThanOrEqual(50); expect(less.beat()).toHaveLength(2);
    const mine = less.desk.mine(b.account); expect(mine).toHaveLength(2); expect(mine[0]!.risk + mine[1]!.risk).toBeCloseTo(Math.max(...s.legs.map((l) => l.risk)), 2); // one takes the other off, so one risk
  });
  it('fast: the next orders may wait beside open trades, never beside other waiting ones, and count for less in the day', () => {
    const w = world(), where = w.start(), s = w.real(where, plan({ part: 0.25 })) as Setup; expect(w.desk.full('XAUUSD', 'real', 3)).toBe(true); s.legs[0]!.state = 'open'; s.legs[1]!.state = 'cancelled'; expect(w.desk.full('XAUUSD', 'real', 3)).toBe(false); expect(w.desk.full('XAUUSD', 'real')).toBe(true); expect(w.desk.side('XAUUSD', 'real')).toBe('buy');
    Object.assign(s.legs[0]!, { state: 'closed', pnl: -s.legs[0]!.risk, endedAt: s.at }); expect(w.desk.todayR()).toBe(-0.25);
  });
  it('an order refused by the broker ends there', () => { const w = world(), where = w.start(), s = w.real(where) as Setup; for (const l of w.beat()) w.at.did.push({ id: l[1], ok: false, sure: true, price: 0, lots: 0, text: 'Not enough free margin.' }); w.beat(); expect(states(s)).toEqual(['refused', 'refused']); expect(w.desk.busy('XAUUSD', 'real')).toBe(false); });
  it('cancelling takes the waiting ones off at the broker and never touches paper', () => { const w = world(), where = w.start(); w.paper(); const s = w.real(where) as Setup; accept(w, w.beat()); w.beat(); expect(w.desk.cancel('real', 'The account was switched.')).toBe(2); expect(w.beat().map((l) => l[3])).toEqual(['remove', 'remove']); expect(states(s)).toEqual(['removing', 'removing']); expect(states(w.setups[0]!)).toEqual(['waiting', 'waiting']); });
  it('a finished order never comes back', () => { const l = { state: 'closed' } as Leg; expect(step(l, 'open')).toBe(false); expect(step(l, 'waiting')).toBe(false); expect(l.state).toBe('closed'); });
});
