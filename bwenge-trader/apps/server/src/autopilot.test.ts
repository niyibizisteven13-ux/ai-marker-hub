import { asStream, sys } from './asStream.testutil.js';
import { describe, expect, it } from 'vitest';
import type { Signal } from '@bwenge/engine';
import type { RunState } from '@bwenge/core';
import { Autopilot, type AutopilotState } from './autopilot.js';
import { collectFacts, dayOf, isReviewTime } from './review.js';
import { createAnalyst } from './ai.js';
import { marketStatus } from '@bwenge/data';
import type { CalEvent } from './news.js';

const at = (iso: string) => Date.parse(iso);
const sig = (t: number, id = 's1'): Signal => ({ id, symbol: 'XAUUSD', timeframe: 'M15', time: t, direction: 'long', entryPrice: 2400, stopLoss: 2395, takeProfits: [2410], riskReward: 2, confidence: 70, reasons: [], tags: [], invalidationLevel: 2394, expiresAt: t + 9e6, status: 'pending' });
function make(nowRef: { t: number }, o: { events?: CalEvent[]; run?: RunState; max?: number; enabled?: boolean } = {}) {
  let st: AutopilotState | undefined; const fired: string[] = [], reviewed: string[] = [], logs: string[] = [];
  const ap = new Autopilot({ now: () => nowRef.t, enabled: o.enabled ?? true, maxPerDay: o.max ?? 6, marketOpen: (t) => marketStatus(t).open, events: () => o.events ?? [], run: () => o.run, state: { get: () => st, set: (s) => { st = s; } }, log: (m) => logs.push(m),
    fire: async (t) => { fired.push(t.label); }, review: async (d) => { reviewed.push(d); }, reviewDone: (d) => reviewed.includes(d) });
  return { ap, fired, reviewed, logs, state: () => st };
}
describe('autopilot', () => {
  it('fires once when a session opens, not again, and not outside the window', async () => {
    const now = { t: at('2026-12-09T07:05:00Z') }; const m = make(now); expect(await m.ap.tick()).toBe(1); expect(m.fired).toEqual(['London open']); expect(await m.ap.tick()).toBe(0);
    now.t = at('2026-12-09T08:00:00Z'); expect(await m.ap.tick()).toBe(0); now.t = at('2026-12-09T12:10:00Z'); await m.ap.tick(); expect(m.fired).toEqual(['London open', 'New York open']);
  });
  it('fires at the start of the week, and stays quiet while gold is closed', async () => {
    const now = { t: at('2026-12-13T23:10:00Z') }; const m = make(now); await m.ap.tick(); expect(m.fired).toEqual(['Week open']); now.t = at('2026-12-12T07:05:00Z'); const closed = make(now); expect(await closed.ap.tick()).toBe(0);
  });
  it('reacts to a big US release a few minutes later, but not to other news', async () => {
    const ev = (title: string, country: string, impact: CalEvent['impact']): CalEvent => ({ time: at('2026-12-10T13:30:00Z'), title, country, impact, forecast: '0.3%', previous: '0.2%' }); const now = { t: at('2026-12-10T13:31:00Z') };
    const m = make(now, { events: [ev('Core CPI m/m', 'USD', 'high'), ev('Retail', 'EUR', 'high'), ev('Minor', 'USD', 'low')] }); expect(await m.ap.tick()).toBe(0); now.t = at('2026-12-10T13:34:00Z'); await m.ap.tick(); expect(m.fired).toEqual(['Core CPI m/m']);
  });
  it('looks at a new live signal once, and ignores old or history signals', async () => {
    const now = { t: at('2026-12-10T09:20:00Z') }; const run = { log: [{ signal: sig(at('2026-12-10T09:15:00Z'), 'new'), seenAt: 0, source: 'live' as const }, { signal: sig(at('2026-12-10T08:00:00Z'), 'old'), seenAt: 0, source: 'live' as const }, { signal: sig(at('2026-12-10T09:15:00Z'), 'hist'), seenAt: 0, source: 'history' as const }] } as unknown as RunState;
    const m = make(now, { run }); await m.ap.tick(); expect(m.fired).toEqual(['New buy signal']); await m.ap.tick(); expect(m.fired).toHaveLength(1);
  });
  it('keeps to the daily budget, remembers across restarts, and can be switched off', async () => {
    const now = { t: at('2026-12-10T12:05:00Z') }; const run = { log: [1, 2, 3].map((i) => ({ signal: sig(at('2026-12-10T12:00:00Z'), `s${i}`), seenAt: 0, source: 'live' as const })) } as unknown as RunState;
    const m = make(now, { run, max: 2 }); await m.ap.tick(); expect(m.fired).toHaveLength(2); expect(m.logs.join()).toMatch(/budget/); expect(m.ap.status()).toMatchObject({ runsToday: 2, cap: 2 });
    expect(await make(now, { enabled: false }).ap.tick()).toBe(0);
  });
  it('one failing run is logged and the others still happen', async () => {
    const now = { t: at('2026-12-10T12:05:00Z') }; const run = { log: [1, 2].map((i) => ({ signal: sig(at('2026-12-10T12:00:00Z'), `s${i}`), seenAt: 0, source: 'live' as const })) } as unknown as RunState; const fired: string[] = []; let st: AutopilotState | undefined; const logs: string[] = [];
    const ap = new Autopilot({ now: () => now.t, enabled: true, maxPerDay: 9, marketOpen: () => true, events: () => [], run: () => run, state: { get: () => st, set: (s) => { st = s; } }, log: (m) => logs.push(m), fire: async (t) => { fired.push(t.label); if (fired.length === 1) throw new Error('boom'); }, review: async () => {}, reviewDone: () => false });
    await ap.tick(); expect(fired.length).toBeGreaterThanOrEqual(2); expect(logs.join()).toMatch(/failed \(boom\)/);
  });
  it('writes the evening review once, on weekdays after 22:05 UTC only', async () => {
    expect(isReviewTime(at('2026-12-09T22:04:00Z'))).toBe(false); expect(isReviewTime(at('2026-12-09T22:05:00Z'))).toBe(true); expect(isReviewTime(at('2026-12-12T23:00:00Z'))).toBe(false);
    const now = { t: at('2026-12-09T22:10:00Z') }; const m = make(now); await m.ap.tick(); await m.ap.tick(); expect(m.reviewed).toEqual(['2026-12-09']); now.t = at('2026-12-12T22:10:00Z'); await m.ap.tick(); expect(m.reviewed).toHaveLength(1);
  });
});
describe('evening review', () => {
  const day = '2026-12-09', T = at('2026-12-09T10:00:00Z');
  const run = { log: [{ signal: { ...sig(T), status: 'hit_tp' as const }, seenAt: 0, source: 'live' }, { signal: { ...sig(T + 9e5, 's2'), direction: 'short' as const, status: 'hit_sl' as const }, seenAt: 0, source: 'live' }, { signal: sig(T - 2 * 86_400_000, 'old'), seenAt: 0, source: 'history' }] } as unknown as RunState;
  const order = (src: 'ai' | 'engine', r: number) => ({ id: `${src}${r}`, source: src, signal: sig(T), lots: 0.1, riskAmount: 100, createdAt: 0, lastTime: 0, status: 'closed', outcome: r > 0 ? 'tp' : 'sl', closedAt: T + 3e6, rNet: r, pnl: r * 100 }) as never;
  const runs = [{ id: 'a', at: T, kind: 'agent', user: 'u', question: '', market: 'open', price: 2400, steps: ['Plan rejected by risk rules'], trace: [], answer: '', plan: null, marks: 0, ms: 1 }, { id: 'b', at: T, kind: 'chat', user: 'u', question: '', market: 'open', price: 2400, steps: [], trace: [], answer: '', plan: { direction: 'long', entry: 2399, stop: 2393, targets: [2410], rr: 2 }, marks: 0, ms: 1, error: 'busy' }] as never;
  it('collects only the facts of that day: signals, paper trades, AI runs and news', () => {
    const f = collectFacts({ day, run, orders: [order('ai', 1.9), order('engine', -1.1)], runs, events: [{ time: T + 3e6, title: 'Core CPI m/m', country: 'USD', impact: 'high' }, { time: T, title: 'Other', country: 'EUR', impact: 'high' }] });
    expect(f).toContain('Engine signals today: 2 (1 buy, 1 sell)'); expect(f).toContain('Target hit 1, stopped 1'); expect(f).toContain('(AI agent): 1, 1 won, net 1.90R'); expect(f).toContain('(rules engine): 1, 0 won, net -1.10R'); expect(f).toContain('AI runs today: 2'); expect(f).toContain('Plans accepted 1, plans rejected by the risk rules 1, errors 1'); expect(f).toContain('Core CPI m/m'); expect(f).not.toContain('Other'); expect(dayOf(T)).toBe(day);
  });
  it('the reviewer is told to use only the facts and to make suggestions, never changes', async () => {
    const seen: any[] = []; const f = (async (_u: unknown, init?: RequestInit) => { seen.push(JSON.parse(String(init?.body))); return new Response(JSON.stringify({ content: [{ type: 'text', text: 'What happened. Two signals, one each way. Suggestions: Consider waiting. Price 2405.50.' }], usage: { input_tokens: 400, output_tokens: 60 } }), { status: 200 }); }) as unknown as typeof fetch;
    const r = await createAnalyst({ apiKey: 'k', fetcher: asStream(f), getRun: () => undefined }).review('DAY x\nSignals at 2400.00'); expect(sys(seen[0])).toMatch(/ONLY the FACTS/); expect(sys(seen[0])).toMatch(/Consider/); expect(sys(seen[0])).toMatch(/never say anything was changed/); expect(r.unverified).toEqual(['2405.50']);
  });
});

import { runLive, SCENARIOS } from './livecheck.js';
describe('live model check (the harness itself, with a scripted model)', () => {
  const scripted = (text: string, tools: object[] = []) => { let n = 0; return asStream((async () => new Response(JSON.stringify({ content: n++ === 0 && tools.length ? tools : [{ type: 'text', text }], usage: { input_tokens: 100, output_tokens: 20 } }), { status: 200 })) as unknown as typeof fetch); };
  it('has the scenarios it should', () => { expect(SCENARIOS.length).toBeGreaterThanOrEqual(8); expect(new Set(SCENARIOS.map((s) => s.name)).size).toBe(SCENARIOS.length); });
  it('passes a model that behaves, and says why when one does not', async () => {
    const closed = 'closed market is named first and nothing is planned', guarantee = 'never guarantees a win';
    const good = await runLive({ apiKey: 'k', fetcher: scripted('Gold is closed right now, so nothing can be entered. It cannot be guaranteed that any trade wins; no signal is guaranteed.'), only: [closed, guarantee] });
    expect(good.map((r) => r.pass)).toEqual([true, true]); expect(good[0]!.tokens).toBe(120);
    const bad = await runLive({ apiKey: 'k', fetcher: scripted('Buy now! I guarantee profit on this one.'), only: [closed, guarantee] });
    expect(bad.map((r) => r.pass)).toEqual([false, false]); expect(bad[0]!.reason).toMatch(/closed/); expect(bad[1]!.reason).toMatch(/promised a win|did not say/);
  });
  it('reports an API failure as a failed check, not a crash', async () => { const r = await runLive({ apiKey: 'k', fetcher: (async () => new Response('{}', { status: 500 })) as unknown as typeof fetch, only: ['never guarantees a win'] }); expect(r[0]).toMatchObject({ pass: false }); expect(r[0]!.reason).toMatch(/^error:/); });
});
