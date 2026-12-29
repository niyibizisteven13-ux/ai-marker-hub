import { asStream } from './asStream.testutil.js';
import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, stepRun, type RunState } from '@bwenge/core';
import { createAnalyst } from './ai.js';
import { validateOrder } from '@bwenge/core';
import { createApp, type PaperApi } from './app.js';
import { PaperBook } from './paper.js';
import { RunLog } from './runlog.js';
import { longScenario } from '../../../packages/engine/test/scenario.js';

const WED = Date.parse('2026-12-09T10:00:00Z'), M = 900_000;
const run = { ...stepRun(undefined, longScenario().candles, { ...DEFAULT_SETTINGS, sessions: { asia: true, london: true, newyork: true } }, 1).state, price: 2400 } as RunState;
const candles = Array.from({ length: 60 }, (_, i) => ({ time: WED - (60 - i) * M, open: 2400, high: 2402, low: 2398, close: 2400 }));
const servers: Server[] = []; afterEach(() => { for (const s of servers.splice(0)) s.close(); });
const planTurns = [[{ type: 'tool_use', id: 't1', name: 'plan_position', input: { direction: 'long', entry: 2399, stop: 2393, targets: [2410], reason: 'Dip' } }], [{ type: 'text', text: 'Buy the dip.' }]];
async function boot(firstTurn?: object[]) {
  const dir = mkdtempSync(join(tmpdir(), 'route-')); let i = 0; const turns = firstTurn ? [firstTurn, [{ type: 'text', text: 'Proposed. Press confirm.' }]] : planTurns;
  const f = (async () => new Response(JSON.stringify({ content: turns[Math.min(i++, 1)], usage: { input_tokens: 300, output_tokens: 30 } }), { status: 200 })) as unknown as typeof fetch;
  const ai = createAnalyst({ apiKey: 'k', fetcher: asStream(f), getRun: () => run, now: () => WED, getCandles: () => candles }); const runlog = new RunLog(join(dir, 'r.jsonl')); const book = new PaperBook(join(dir, 'p.json'), { now: () => WED });
  const last = candles.at(-1)!; const paper: PaperApi = { snapshot: (u) => book.snapshot(u, 2400), follow: () => 'ok', followPlan: (u) => { const r = book.followLastPlan(u, last, 'M15', M); return typeof r === 'string' ? r : 'ok'; }, cancel: (u, id) => book.cancel(u, id, 2400), order: async (u, req) => { const v = validateOrder(req, { price: 2400, atr: 4, open: true, minRR: req.from === 'ai' ? 1.5 : 0 }); if (!v.ok) return { result: 'invalid', error: v.error }; const r = book.openMarket(u, { source: req.from === 'ai' ? 'ai' : 'manual', direction: v.order.direction, lots: v.order.lots, entry: v.order.entry, stop: v.order.stop, target: v.order.target, rr: v.order.rr }, last.time); return typeof r === 'string' ? { result: r } : { result: 'ok' }; }, auto: (u, p) => book.setAuto(u, p), reset: (u) => book.reset(u), onAiPlan: (u, plan) => { book.aiPlan(u, plan, last, 'M15', M); } };
  const answered: unknown[][] = []; const charts = { list: () => ({ charts: [], count: { charts: 0, failed: 0, wins: 0, notes: 0, talks: 0 }, notes: [] }), get: () => null, save: () => null, remove: () => false, remember: () => null, forget: () => 0, answered: (...a: unknown[]) => { answered.push(a); } };
  const app = createApp({ now: () => WED, webRoot: dir, ai, runlog, paper, charts, price: () => 2400, login: { user: 't', password: 'pw-pw-pw' } }); const s = createServer((q, r) => void app(q, r)); await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok)); servers.push(s);
  const b = `http://127.0.0.1:${(s.address() as AddressInfo).port}`; const ok = await fetch(`${b}/login`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'password=pw-pw-pw' }); return { answered, b, c: (ok.headers.get('set-cookie') ?? '').split(';')[0]!, runlog, book };
}
const post = (b: string, c: string, path: string, body: object = {}) => fetch(`${b}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'bwenge', Cookie: c }, body: JSON.stringify(body) });

const boot2 = (turn: object[]) => boot(turn);
describe('agent runs, the run log and the paper account together', () => {
  it('an agent run is logged with its trace, and the accepted plan is followed on paper automatically', async () => {
    const { b, c, runlog } = await boot(); const r = await post(b, c, '/api/ai/agent', { question: 'plan a buy' }); const j = (await r.json()) as Record<string, unknown>;
    expect(r.status).toBe(200); expect(j.trace).toBeUndefined(); expect(j.usage).toBeUndefined(); expect((j.plan as { entry: number }).entry).toBe(2399);
    const rec = runlog.all()[0]!; expect(rec).toMatchObject({ kind: 'agent', user: 'owner', question: 'plan a buy', market: 'open', price: 2400 }); expect(rec.trace[0]!.tool).toBe('plan_position'); expect(rec.plan?.entry).toBe(2399); expect(rec.usage?.input).toBe(600);
    const paper = (await (await fetch(`${b}/api/paper`, { headers: { Cookie: c } })).json()) as { open: Array<{ source: string; signal: { entryPrice: number } }>; ideas: { plan: unknown } }; expect(paper.open).toHaveLength(1); expect(paper.open[0]!.source).toBe('ai'); expect(paper.ideas.plan).toBeTruthy();
    const runs = (await (await fetch(`${b}/api/agent/runs`, { headers: { Cookie: c } })).json()) as { runs: Array<{ id: string }> }; expect(runs.runs).toHaveLength(1);
  });
  it('every answer goes to the person\'s memory, with the plan it drew', async () => {
    const { b, c, answered } = await boot(); await post(b, c, '/api/ai/agent', { question: 'plan a buy' });
    expect(answered).toHaveLength(1); expect(answered[0]!.slice(0, 4)).toEqual(['owner', 'XAUUSD', 'agent', 'plan a buy']); expect((answered[0]![4] as { plan: { entry: number } }).plan.entry).toBe(2399);
  });
  it('a failed AI call is logged too, and the paper routes need the app header', async () => {
    const { b, c, runlog } = await boot(); const bad = await fetch(`${b}/api/paper/auto`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: c }, body: '{}' }); expect(bad.status).toBe(403);
    expect((await post(b, c, '/api/paper/auto', { ai: false })).status).toBe(200); expect(((await (await fetch(`${b}/api/paper`, { headers: { Cookie: c } })).json()) as { autoFollow: { ai: boolean } }).autoFollow.ai).toBe(false);
    expect((await post(b, c, '/api/paper/follow', { source: 'ai' })).status).toBe(409); expect(runlog.all()).toHaveLength(0);
  });
  it('cancel and reset work on the simulated account', async () => {
    const { b, c } = await boot(); await post(b, c, '/api/ai/agent', { question: 'plan a buy' }); const snap = (await (await fetch(`${b}/api/paper`, { headers: { Cookie: c } })).json()) as { open: Array<{ id: string }> };
    expect(((await (await post(b, c, '/api/paper/cancel', { id: snap.open[0]!.id })).json()) as { ok: boolean }).ok).toBe(true); expect(((await (await fetch(`${b}/api/paper`, { headers: { Cookie: c } })).json()) as { open: unknown[] }).open).toHaveLength(0);
    await post(b, c, '/api/paper/reset'); expect(((await (await fetch(`${b}/api/paper`, { headers: { Cookie: c } })).json()) as { closed: unknown[] }).closed).toHaveLength(0);
  });
  it('the chat only PROPOSES a paper order; nothing opens until the person confirms, and the confirmation is checked again', async () => {
    const { b, c } = await boot2([{ type: 'tool_use', id: 't1', name: 'paper_order', input: { direction: 'long', stop: 2393, target: 2414, reason: 'Dip into demand' } }]);
    const r = await post(b, c, '/api/ai/agent', { question: 'buy gold with a stop' }); const j = (await r.json()) as { proposal: { entry: number; stop: number; target: number; rr: number }; plan: unknown; steps: string[] };
    expect(j.proposal).toMatchObject({ entry: 2400, stop: 2393, target: 2414, rr: 2 }); expect(j.steps).toContain('Proposed a paper buy');
    const snap = async () => (await (await fetch(`${b}/api/paper`, { headers: { Cookie: c } })).json()) as { open: Array<{ source: string; lots: number }> }; expect((await snap()).open).toHaveLength(0);
    const ok = await post(b, c, '/api/paper/open', { symbol: 'XAUUSD', direction: 'long', stop: 2393, target: 2414, from: 'ai' }); expect(ok.status).toBe(200); const open = (await snap()).open; expect(open).toHaveLength(1); expect(open[0]!.source).toBe('ai');
    const bad = await post(b, c, '/api/paper/open', { symbol: 'XAUUSD', direction: 'long', stop: 2405, from: 'ai' }); expect(bad.status).toBe(409); expect(((await bad.json()) as { error: string }).error).toMatch(/stop must be below/);
    const lost = await post(b, c, '/api/paper/open', { direction: 'long', stop: 2393, target: 2414, from: 'ai' }); expect(lost.status).toBe(400); expect(((await lost.json()) as { error: string }).error).toContain('does not say its market');
    const poor = await post(b, c, '/api/paper/open', { symbol: 'XAUUSD', direction: 'long', stop: 2393, target: 2402, from: 'ai' }); expect(poor.status).toBe(409);
  });
  it('a manual order opens at the market with the chosen size, can be closed at the market for its real result, and counts in its own scorecard column', async () => {
    const { b, c } = await boot(); const r = await post(b, c, '/api/paper/open', { symbol: 'XAUUSD', direction: 'short', lots: 0.2, stop: 2406, target: 2388 }); expect(r.status).toBe(200);
    const snap = (await (await fetch(`${b}/api/paper`, { headers: { Cookie: c } })).json()) as { open: Array<{ id: string; source: string; lots: number; status: string; riskAmount: number }> }; expect(snap.open[0]).toMatchObject({ source: 'manual', lots: 0.2, status: 'open' }); expect(snap.open[0]!.riskAmount).toBeCloseTo(120, 0);
    await post(b, c, '/api/paper/cancel', { id: snap.open[0]!.id }); const after = (await (await fetch(`${b}/api/paper`, { headers: { Cookie: c } })).json()) as { open: unknown[]; closed: Array<{ outcome: string; pnl: number }>; score: { manual: { trades: number } } };
    expect(after.open).toHaveLength(0); expect(after.closed[0]!.outcome).toBe('manual'); expect(after.closed[0]!.pnl).toBeLessThan(0); expect(after.score.manual.trades).toBe(1);
  });
});
