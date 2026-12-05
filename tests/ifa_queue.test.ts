import test from 'node:test';
import assert from 'node:assert/strict';
import { acquireIfa, tryAcquireIfa, ifaQueueState } from '../server/services/ai/providers/ifaCapacity.js';
import { recordIfaFastMetric, ifaMetricsSnapshot } from '../server/services/ai/providers/ifaMetrics.js';

const tick = () => new Promise((r) => setTimeout(r, 5));

test('the slot goes to waiters first come, first served', async () => {
  const first = tryAcquireIfa(); assert.ok(first);
  const order: string[] = [];
  const a = acquireIfa(undefined, 2000, 'a').then((r) => { order.push('a'); return r; });
  const b = acquireIfa(undefined, 2000, 'b').then((r) => { order.push('b'); return r; });
  await tick();
  assert.equal(ifaQueueState().waiting, 2);
  assert.equal(tryAcquireIfa(), null, 'a newcomer cannot jump the queue');
  first();
  const ra = await a; assert.ok(ra); assert.deepEqual(order, ['a']);
  ra();
  const rb = await b; assert.ok(rb); assert.deepEqual(order, ['a', 'b']);
  rb();
  assert.deepEqual(ifaQueueState(), { occupied: false, waiting: 0, max: 2 });
});

test('one waiting request per user, and the queue is bounded', async () => {
  const hold = tryAcquireIfa()!;
  const w1 = acquireIfa(undefined, 2000, 'u1');
  await tick();
  assert.equal(await acquireIfa(undefined, 2000, 'u1'), null, 'same user cannot queue twice');
  const w2 = acquireIfa(undefined, 2000, 'u2');
  await tick();
  assert.equal(await acquireIfa(undefined, 2000, 'u3'), null, 'queue full (2 waiters)');
  hold(); (await w1)!(); (await w2)!();
  assert.equal(ifaQueueState().waiting, 0);
});

test('a waiter that times out leaves the queue and does not block the next one', async () => {
  const hold = tryAcquireIfa()!;
  assert.equal(await acquireIfa(undefined, 30, 'slow'), null);
  assert.equal(ifaQueueState().waiting, 0);
  const next = acquireIfa(undefined, 2000, 'next'); await tick();
  hold(); const r = await next; assert.ok(r); r();
});

test('a client that disconnects while queued leaves immediately', async () => {
  const hold = tryAcquireIfa()!;
  const ctl = new AbortController();
  const waiting = acquireIfa(ctl.signal, 5000, 'gone');
  await tick(); assert.equal(ifaQueueState().waiting, 1);
  ctl.abort(new Error('client left'));
  await assert.rejects(waiting, /client left/);
  assert.equal(ifaQueueState().waiting, 0);
  hold();
  const r = tryAcquireIfa(); assert.ok(r, 'slot is free again'); r();
});

test('release is idempotent and an already-aborted request never takes the slot', async () => {
  const r = tryAcquireIfa()!; r(); r();
  assert.ok(tryAcquireIfa(), 'double release must not free someone else\'s slot');
  const ctl = new AbortController(); ctl.abort(new Error('aborted'));
  await assert.rejects(acquireIfa(ctl.signal, 100, 'x'), /aborted/);
});

test('metrics count outcomes and lanes without storing request content', () => {
  recordIfaFastMetric({ path: 'model', lane: 'main', outcome: 'ok', ok: true, queueMs: 10, firstMs: 1000, totalMs: 7000, inputTokens: 100, outputTokens: 31, generationMs: 6000 });
  recordIfaFastMetric({ path: 'model', lane: 'fast', outcome: 'ok', ok: true, queueMs: 0, firstMs: 200, totalMs: 900, inputTokens: 40, outputTokens: 12, generationMs: 700 });
  recordIfaFastMetric({ path: 'model', lane: 'main', outcome: 'busy', ok: false, queueMs: 15000, totalMs: 15000 });
  recordIfaFastMetric({ path: 'model', lane: 'main', outcome: 'cancelled', ok: false, queueMs: 5, totalMs: 300 });
  const snap = ifaMetricsSnapshot();
  assert.deepEqual(snap.outcomes, { ok: 2, error: 0, cancelled: 1, busy: 1, unavailable: 0 });
  assert.deepEqual(snap.lanes, { main: 1, fast: 1 }, 'lanes count successful model answers');
  assert.equal(snap.queueP95Ms, 15000);
  assert.equal(snap.generationTokensPerSecondP50, 5, 'two answers at 5.0 and 15.7 tokens/s: lower median');
  assert.ok(!JSON.stringify(snap).match(/prompt|content|user/i), 'numbers only');
});
