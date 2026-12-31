import test from 'node:test';
import assert from 'node:assert/strict';
import { attentionOf, hardestQuestion, summarizePercents, totalsOf, type ExamRow } from '../src/pages/dashboardMath.ts';

const ex = (o: Partial<ExamRow>): ExamRow => ({ examId: 'e', title: 'T', updatedAt: '2026-01-01T00:00:00Z', candidates: 0, marked: 0, released: 0, needsReview: 0, externalAi: false, ...o });

test('totals add up across exams and never go negative', () => {
  const t = totalsOf([ex({ candidates: 48, marked: 31, released: 12, needsReview: 6 }), ex({ candidates: 22, marked: 22, released: 22 }), ex({ candidates: 35 })]);
  assert.deepEqual(t, { candidates: 105, marked: 53, released: 34, review: 6, waiting: 52 });
  assert.equal(totalsOf([ex({ candidates: 3, marked: 5 })]).waiting, 0, 'more marked than scripts cannot make a negative backlog');
  assert.deepEqual(totalsOf([]), { candidates: 0, marked: 0, released: 0, review: 0, waiting: 0 });
});
test('only exams with something to do need attention', () => {
  const rows = attentionOf([ex({ examId: 'a', candidates: 48, marked: 31, released: 12, needsReview: 6 }), ex({ examId: 'b', candidates: 22, marked: 22, released: 22 }), ex({ examId: 'c', candidates: 35 })]);
  assert.deepEqual(rows.map((r) => [r.e.examId, r.waiting, r.ready]), [['a', 17, 13], ['c', 35, 0]]);
});
test('average, median and highest come from percents, and an empty class has none', () => {
  assert.deepEqual(summarizePercents([40, 60, 80, 100]), { mean: 70, median: 70, max: 100 });
  assert.deepEqual(summarizePercents([50, 90, 10]), { mean: 50, median: 50, max: 90 });
  assert.equal(summarizePercents([]), null);
  assert.deepEqual(summarizePercents([NaN, 50]), { mean: 50, median: 50, max: 50 });
});
test('the hardest question is the one with the lowest average, among marked questions only', () => {
  const q = hardestQuestion([{ number: '1', marked: 10, meanPercent: 81 }, { number: '2', marked: 10, meanPercent: 42 }, { number: '3', marked: 0, meanPercent: 10 }, { number: '4', marked: 9, meanPercent: null }]);
  assert.equal(q?.number, '2');
  assert.equal(hardestQuestion([]), undefined);
});
