import test from 'node:test';
import assert from 'node:assert/strict';
import { acquireIfa, tryAcquireIfa, ifaQueueState } from '../server/services/ai/providers/ifaCapacity.js';
import { recordIfaSample, ifaMetricsSnapshot, resetIfaMetrics, percentile } from '../server/services/ai/providers/ifaMetrics.js';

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

test('percentiles and the rolling snapshot', () => {
  assert.equal(percentile([], 50), null);
  assert.equal(percentile([5, 1, 3, 2, 4], 50), 3);
  assert.equal(percentile(Array.from({ length: 100 }, (_, i) => i + 1), 95), 95);
  resetIfaMetrics();
  const now = Date.now();
  recordIfaSample({ at: now, outcome: 'ok', queueWaitMs: 0, ttftMs: 1000, totalMs: 7000, promptTokens: 100, completionTokens: 31 });
  recordIfaSample({ at: now, outcome: 'busy', queueWaitMs: 15000, ttftMs: null, totalMs: 15000, promptTokens: 0, completionTokens: 0 });
  recordIfaSample({ at: now - 7_200_000, outcome: 'ok', queueWaitMs: 0, ttftMs: 1, totalMs: 2, promptTokens: 1, completionTokens: 2 });
  const snap = ifaMetricsSnapshot(now, 3_600_000);
  assert.equal(snap.requests, 2, 'old samples are outside the window');
  assert.deepEqual(snap.outcomes, { ok: 1, error: 0, cancelled: 0, busy: 1, unavailable: 0 });
  assert.equal(snap.ttftMs.p50, 1000);
  assert.equal(Math.round(snap.generationTokensPerSecond.p50!), 5, '30 tokens over 6 s');
  assert.equal(snap.queueWaitMs.p95, 15000);
  assert.ok(!JSON.stringify(snap).match(/user|prompt text|content/i), 'numbers only');
  resetIfaMetrics();
});
