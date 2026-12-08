import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createFormExamService, ExamError } from '../server/services/formExam/service.js';
import { normalizeExam } from '../shared/examRules.js';

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'formexam-draft-'));
test.after(() => fs.rm(dir, { recursive: true, force: true }));
let clock = 5_000_000;
const MIN = 60_000;
const forms: Record<string, any> = {};
const mk = (exam: any = {}) => { const id = randomUUID(); forms[id] = { ownerId: 'lec1', title: 'CAT', exam: normalizeExam({ enabled: true, minutes: 30, camera: 'off', ...exam }) }; return id; };
const svc = createFormExamService({ dir, now: () => clock, forms: async (id) => forms[id] ?? null });
const rejects = (p: Promise<unknown>, code: string) => assert.rejects(p, (e: any) => e instanceof ExamError && e.code === code, code);

test('answers are saved on the server and come back after the student loses their page', async () => {
  const f = mk();
  const s = await svc.start(f, { studentId: 'S1', name: 'Ana' });
  assert.deepEqual((await svc.getDraft(s.id, s.secret)).answers, {}, 'nothing saved yet');
  clock += MIN;
  const saved = await svc.saveDraft(s.id, s.secret, { q1: 'B', q2: ['x', 'y'], q3: 'My essay…' });
  assert.equal(saved.savedAt, clock);
  const back = await svc.getDraft(s.id, s.secret);
  assert.deepEqual(back.answers, { q1: 'B', q2: ['x', 'y'], q3: 'My essay…' });
  assert.equal(back.savedAt, clock);
  // a newer save replaces the older one
  clock += MIN; await svc.saveDraft(s.id, s.secret, { q1: 'C' });
  assert.deepEqual((await svc.getDraft(s.id, s.secret)).answers, { q1: 'C' });
});

test('saving never changes the clock, the status or the events', async () => {
  const f = mk();
  const s = await svc.start(f, { studentId: 'S2', name: 'Ben' });
  clock += 2 * MIN;
  const before = await svc.state(s.id, s.secret);
  await svc.saveDraft(s.id, s.secret, { q1: 'A' });
  const after = await svc.state(s.id, s.secret);
  assert.equal(after.status, before.status); assert.equal(after.remainingMs, before.remainingMs); assert.equal(after.leaves, before.leaves);
});

test('only the student\'s own secret can save or read, and another session cannot', async () => {
  const f = mk();
  const a = await svc.start(f, { studentId: 'S3', name: 'Cy' });
  const b = await svc.start(f, { studentId: 'S4', name: 'Di' });
  await rejects(svc.saveDraft(a.id, 'wrong-secret', { q1: 'A' }), 'NOT_FOUND');
  await rejects(svc.saveDraft(a.id, b.secret, { q1: 'A' }), 'NOT_FOUND');
  await rejects(svc.getDraft(a.id, undefined), 'NOT_FOUND');
  await svc.saveDraft(a.id, a.secret, { q1: 'A' });
  assert.deepEqual((await svc.getDraft(b.id, b.secret)).answers, {}, 'the other student sees nothing of it');
});

test('a student stopped by the leave rule keeps the answers they had written', async () => {
  const f = mk({ leaveAction: 'end', maxLeaves: 1 });
  const s = await svc.start(f, { studentId: 'S5', name: 'Eli' });
  await svc.saveDraft(s.id, s.secret, { q1: 'kept' });
  await svc.event(s.id, s.secret, { type: 'tab_hidden' }); await svc.event(s.id, s.secret, { type: 'tab_hidden' });
  assert.equal((await svc.state(s.id, s.secret)).status, 'ended', 'the lecturer\'s rule ended the session');
  assert.deepEqual((await svc.getDraft(s.id, s.secret)).answers, { q1: 'kept' }, 'the answers are still there');
  await svc.saveDraft(s.id, s.secret, { q1: 'kept', q2: 'typed just before' });
  assert.equal(((await svc.getDraft(s.id, s.secret)).answers as any).q2, 'typed just before');
});

test('after submission nothing more is saved; bad or oversized input is refused', async () => {
  const f = mk();
  const s = await svc.start(f, { studentId: 'S6', name: 'Fay' });
  await rejects(svc.saveDraft(s.id, s.secret, null), 'BAD_DRAFT');
  await rejects(svc.saveDraft(s.id, s.secret, ['a']), 'BAD_DRAFT');
  await rejects(svc.saveDraft(s.id, s.secret, { q1: 'x'.repeat(250_000) }), 'DRAFT_TOO_LARGE');
  const strange = await svc.saveDraft(s.id, s.secret, { q1: 'ok', _quiz: { score: 99 }, ['k'.repeat(200)]: 'long key' });
  assert.ok(strange.savedAt);
  assert.deepEqual((await svc.getDraft(s.id, s.secret)).answers, { q1: 'ok' }, 'private keys and oversized keys are dropped');
  await svc.markSubmitted(s.id);
  await rejects(svc.saveDraft(s.id, s.secret, { q1: 'too late' }), 'ALREADY_SUBMITTED');
  assert.deepEqual((await svc.getDraft(s.id, s.secret)).answers, { q1: 'ok' }, 'the saved answers are unchanged');
});
