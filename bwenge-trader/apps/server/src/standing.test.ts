import { describe, expect, it } from 'vitest'; import { mkdtempSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { emptyRun, type RunState } from '@bwenge/core'; import { type Candle } from '@bwenge/engine';
import { chooseSide, createStanding, follow, recordOf, type Call } from './standing.js'; import { setsOf } from './marketLab.js'; import { createAnalyst } from './ai.js'; import { createLite } from './lite.js'; import { route } from './liteAgent.js';
const HOUR = 3_600_000, M5 = HOUR / 12, T0 = Date.UTC(2026, 0, 5), at = { symbol: 'XAUUSD' as const, price: 2400 };
/** A market with waves, `step` up or down an hour. */
const walk = (hours: number, step: (h: number) => number): Candle[] => { let p = 2000; const way = Array.from({ length: hours + 1 }, (_, h) => (p += step(h)) + Math.sin((h / 24) * 2 * Math.PI) * 6 + Math.sin((h / 240) * 2 * Math.PI) * 45); return way.slice(1).flatMap((to, h) => Array.from({ length: 12 }, (_, k) => { const from = way[h]!, n = (i: number) => from + ((to - from) * i) / 12 + Math.sin((h * 12 + i) * 1.7) * 0.15, open = n(k), close = n(k + 1); return { time: T0 + h * HOUR + k * M5, open, close, high: Math.max(open, close) + 0.1, low: Math.min(open, close) - 0.1, volume: 1 }; })); };
const call = (x: Partial<Call> = {}): Call => ({ symbol: 'XAUUSD', side: 'long', strength: 'strong', at: 0, entry: 100, stop: 98, target: 104, cost: 0.1, seen: 0, ...x }), bar = (i: number, low: number, high: number, close = (low + high) / 2, open = close): Candle => ({ time: i * 900_000, open, high, low, close, volume: 1 });
function watch(c: Candle[], open = true) {
  let t = c.at(-1)!.time + M5, isOpen = open; const file = join(mkdtempSync(join(tmpdir(), 'st-')), 's.json'), upto = () => c.filter((x) => x.time + M5 <= t), make = () => createStanding({ file, ids: () => ['XAUUSD'], sets: () => setsOf(upto()) as never, days: async () => (setsOf(upto()) as { D1: Candle[] }).D1, open: () => isOpen, now: () => t });
  return { file, make, go: (ms: number) => { t = ms; }, now: () => t, shut: () => { isOpen = false; } };
}
describe('its own side', () => {
  it('is chosen from the big charts: strong when the week agrees, weak without it, none when day and 4 hours differ', () => {
    expect(chooseSide({ W1: 'up', D1: 'up', H4: 'up' })).toEqual({ side: 'long', strength: 'strong' }); expect(chooseSide({ W1: 'up', D1: 'down', H4: 'down' })).toEqual({ side: 'short', strength: 'weak' });
    expect(chooseSide({ W1: 'up', D1: 'up', H4: 'down' }).side).toBe('wait'); expect(chooseSide({ D1: 'range', H4: 'range' }).side).toBe('wait'); expect(chooseSide({}).side).toBe('wait');
  });
  it('a call ends at the stop, at the target or after five days, costs in, and the stop counts first', () => {
    const now = 1e9; expect(follow(call(), [bar(0, 99, 101), bar(1, 99, 104.5)], 900_000, now).r).toBe(1.9); expect(follow(call(), [bar(0, 97, 105)], 900_000, now).r).toBe(-1.1); expect(follow(call(), [bar(0, 95, 97, 96, 96)], 900_000, now).r).toBe(-2.1);
    expect(follow(call({ side: 'short', stop: 102, target: 96 }), [bar(0, 95.5, 101)], 900_000, now).r).toBe(1.9); const late = follow(call(), Array.from({ length: 481 }, (_, i) => bar(i, 100, 102, 101)), 900_000, now); expect(late.end).toBeDefined(); expect(late.r).toBeCloseTo(0.4);
    const half = follow(call(), [bar(0, 99, 101), bar(1, 99, 105)], 900_000, 900_000); expect(half.end).toBeUndefined(); expect(half.seen).toBe(900_000);
  });
  it('the record counts closed calls only', () => { expect(recordOf([call(), call({ r: 1.9, end: 1 }), call({ r: -1.1, end: 1 })])).toEqual({ n: 2, won: 1, r: expect.closeTo(0.4) }); });
});
describe('the watch', () => {
  it('has looked before anyone asks, takes the side of a rise, goes on paper and keeps it after a restart', async () => {
    const w = watch(walk(2400, () => 0.3)), s = w.make(); expect(s.told('XAUUSD')).toBeNull(); await s.tick(); const t = s.told('XAUUSD')!; expect(t.side).toBe('long'); expect(t.fact).toMatch(/LONG/); expect(t.fact).toContain('not a live signal'); expect(t.say).toMatch(/on paper from/); expect(t.say).toContain('too few to judge');
    expect(s.calls()).toHaveLength(1); await s.tick(); expect(s.calls()).toHaveLength(1); const again = w.make(); expect(again.told('XAUUSD')!.side).toBe('long'); expect(again.calls()).toHaveLength(1); expect(JSON.parse(readFileSync(w.file, 'utf8')).views.XAUUSD.side).toBe('long');
  });
  it('goes short as freely as long', async () => { const w = watch(walk(2400, () => -0.3)), s = w.make(); w.go(T0 + 2290 * HOUR); await s.tick(); expect(s.told('XAUUSD')!.side).toBe('short'); const c = s.calls()[0]!; expect(c.stop).toBeGreaterThan(c.entry); expect(c.target).toBeLessThan(c.entry); });
  it('writes down what changed, and says nothing from an old look', async () => {
    const c = walk(2600, (h) => (h < 2400 ? 0.3 : -1.5)), w = watch(c), s = w.make(); w.go(T0 + 2390 * HOUR); await s.tick(); expect(s.told('XAUUSD')!.side).toBe('long'); for (let h = 2394; h <= 2520; h += 6) { w.go(T0 + h * HOUR); await s.tick(); }
    const t = s.told('XAUUSD')!; expect(t.side).not.toBe('long'); expect(t.fact).toMatch(/Changed: /); expect(s.calls().filter((x) => x.end && x.side === 'long').some((x) => x.r! < 0)).toBe(true); w.go(w.now() + 2 * HOUR); expect(s.told('XAUUSD')).toBeNull();
  });
  it('a closed market keeps the last view and gets no new trade', async () => { const w = watch(walk(2400, () => 0.3)), s = w.make(); await s.tick(); w.shut(); w.go(w.now() + 30 * HOUR); await s.tick(); const t = s.told('XAUUSD')!; expect(t.fact).toContain('closed now'); expect(s.calls()).toHaveLength(1); });
  it('does not wait for slow daily prices: it looks at once, and goes on paper when they are there', async () => {
    const c = walk(2400, () => 0.3), t = c.at(-1)!.time + M5, all = setsOf(c) as { D1: Candle[] }; let come: (d: Candle[]) => void = () => {}; const s = createStanding({ file: join(mkdtempSync(join(tmpdir(), 'st-')), 's.json'), ids: () => ['XAUUSD'], sets: () => all as never, days: () => new Promise((r) => { come = r; }), open: () => true, now: () => t });
    await s.tick(); expect(s.told('XAUUSD')).not.toBeNull(); expect(s.calls()).toHaveLength(0); come(all.D1); await new Promise((r) => setTimeout(r, 5)); await s.tick(); expect(s.calls()).toHaveLength(1);
  });
  it('asks for no daily prices of a market the board has not filled yet, and joins old days to the newest ones', async () => {
    let asked = 0; const day = (i: number, close: number): Candle => ({ time: T0 + i * 24 * HOUR, open: close, high: close, low: close, close, volume: 1 }), s = createStanding({ file: join(mkdtempSync(join(tmpdir(), 'st-')), 's.json'), ids: () => ['XAUUSD'], sets: () => undefined, days: async () => { asked++; return []; }, open: () => true }); await s.tick(); expect(asked).toBe(0);
    const c = walk(2400, () => 0.3), all = setsOf(c) as never as { M15: Candle[] }, k = createStanding({ file: join(mkdtempSync(join(tmpdir(), 'st-')), 's.json'), ids: () => ['XAUUSD'], sets: () => all as never, days: async () => [0, 1, 2, 3].map((i) => day(i, 1)), open: () => true, now: () => c.at(-1)!.time + M5 }); await k.tick(); expect(k.full('XAUUSD', { D1: [day(2, 9), day(3, 9), day(4, 9)] } as never).D1!.map((x) => x.close)).toEqual([1, 1, 1, 9, 9]);
  });
  it('never places an order: it knows nothing that could', () => { const src = readFileSync(join(process.cwd(), 'src/standing.ts'), 'utf8'); expect(src).not.toMatch(/broker|ctrader|pending\.js|paper\.js|fetch\(/i); });
});
describe('asked', () => {
  it('questions about its own watch go straight to its notes', () => { for (const q of ['are you long or short on gold', 'what have you been watching', 'what changed on bitcoin']) expect([q, route(q, at)?.jobs[0]?.tool]).toEqual([q, 'my_watch']); expect(route('what does long or short mean', at)?.jobs[0]?.tool).not.toBe('my_watch'); });
  const run = { ...emptyRun('M15'), updatedAt: T0, price: 2400, trends: { H4: 'up', H1: 'up', M15: 'range' }, bias: 'up' } as unknown as RunState, own = { side: 'long' as const, line: 'Long, because the day points up.', fact: 'YOUR OWN WATCH of Gold.\n- Your side: LONG.', say: '**Long: Gold**\nThe day points up.' };
  it('the model gets its side with the facts, and is told to give it', async () => {
    let sent = ''; const lite = createLite({ url: 'http://x', perDay: 9, checkMs: 1e9, fetcher: (async (u: string, i?: { body?: string }) => { if (!String(u).includes('/chat/')) return new Response('{"total_slots":1}'); sent = i!.body!; return new Response('data: {"choices":[{"delta":{"content":"I am long on gold. "}}]}\n\ndata: [DONE]\n\n'); }) as unknown as typeof fetch }), ai = createAnalyst({ apiKey: 'none', getRun: () => run, now: () => T0 + 60 * HOUR, getWatch: () => own }); await lite.check();
    const r = await ai.lite(lite, 'which side of gold do you like', [], 'XAUUSD', 'ann', { sees: () => true }); lite.stop(); expect(r.answer).toContain('long'); expect(sent).toContain('Your side: LONG'); expect(sent).toContain('give that side and why'); expect(sent).not.toContain('There is no trade to suggest');
  });
  it('a signal they have not opened is not given away through the watch', async () => {
    let sent = ''; const shut = { ...run, log: [{ signal: { id: 's1', status: 'pending', time: T0, direction: 'long', entryPrice: 2399, stopLoss: 2390, invalidationLevel: 2390, takeProfits: [2410], riskReward: 1.5, confidence: 70, tags: [], reasons: [] } }] } as unknown as RunState, lite = createLite({ url: 'http://x', perDay: 9, checkMs: 1e9, fetcher: (async (u: string, i?: { body?: string }) => { if (!String(u).includes('/chat/')) return new Response('{"total_slots":1}'); sent = i!.body!; return new Response('data: {"choices":[{"delta":{"content":"Open the signal in the list. "}}]}\n\ndata: [DONE]\n\n'); }) as unknown as typeof fetch }), ai = createAnalyst({ apiKey: 'none', getRun: () => shut, now: () => T0 + 60 * HOUR, getWatch: () => own }); await lite.check();
    await ai.lite(lite, 'which side of gold do you like', [], 'XAUUSD', 'ann', { sees: () => false }); lite.stop(); expect(sent).not.toContain('Your side: LONG');
  });
});
