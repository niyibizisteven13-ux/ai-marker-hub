import test from 'node:test';
import assert from 'node:assert/strict';
import { moderationSample, unitHash } from '../server/services/exams/marking.ts';
import type { SchemeQuestion } from '../server/services/exams/scheme.ts';
import type { AiQuestionMark } from '../server/services/exams/types.ts';

const q = (id: string) => ({ id }) as SchemeQuestion;
const mark = (over: Partial<AiQuestionMark> = {}) => ({ awardedMarks: 2, answerFound: true, reviewFlags: [], ...over }) as unknown as AiQuestionMark;
const QS = ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6'].map(q);
const ALL = Object.fromEntries(QS.map((x) => [x.id, mark()]));

test('moderation sampling is off unless a rate is set', () => {
  assert.deepEqual(moderationSample(QS, ALL, 'run', {}), []);
  assert.deepEqual(moderationSample(QS, ALL, 'run', { EXAM_MODERATION_RATE: '0' }), []);
  assert.deepEqual(moderationSample(QS, ALL, 'run', { EXAM_MODERATION_RATE: '1', EXAM_MODERATION_MAX: '0' }), []);
});

test('at rate 1 it samples confident answers, capped per script', () => {
  const s = moderationSample(QS, ALL, 'run', { EXAM_MODERATION_RATE: '1' });
  assert.deepEqual(s.map((x) => x.id), ['Q1', 'Q2'], 'default cap of 2');
  assert.equal(moderationSample(QS, ALL, 'run', { EXAM_MODERATION_RATE: '1', EXAM_MODERATION_MAX: '4' }).length, 4);
});

test('answers that were not marked, not found, unreadable, failed or already double-marked are never sampled', () => {
  const marks = {
    Q1: mark({ awardedMarks: null }), Q2: mark({ answerFound: false }),
    Q3: mark({ reviewFlags: [{ code: 'unreadable_handwriting', severity: 'high', detail: '' }] as any }),
    Q4: mark({ reviewFlags: [{ code: 'marking_failed', severity: 'high', detail: '' }] as any }),
    Q5: mark({ secondOpinion: { awardedMarks: 2, agreed: true } }), Q6: mark(),
  };
  assert.deepEqual(moderationSample(QS, marks, 'run', { EXAM_MODERATION_RATE: '1', EXAM_MODERATION_MAX: '6' }).map((x) => x.id), ['Q6']);
});

test('the sample is repeatable for a run and differs between runs', () => {
  const env = { EXAM_MODERATION_RATE: '0.5', EXAM_MODERATION_MAX: '6' };
  const a = moderationSample(QS, ALL, 'run-A', env).map((x) => x.id);
  assert.deepEqual(moderationSample(QS, ALL, 'run-A', env).map((x) => x.id), a);
  const others = ['run-B', 'run-C', 'run-D', 'run-E'].map((k) => moderationSample(QS, ALL, k, env).map((x) => x.id).join());
  assert.ok(new Set([a.join(), ...others]).size > 1, 'different runs sample different answers');
});

test('the hash is uniform enough that the rate means what it says', () => {
  let hits = 0; const n = 4000;
  for (let i = 0; i < n; i++) if (unitHash(`run-${i}:Q1`) < 0.1) hits++;
  assert.ok(hits > n * 0.08 && hits < n * 0.12, `${hits} of ${n} at rate 0.1`);
  assert.ok(unitHash('x') >= 0 && unitHash('x') < 1);
});
