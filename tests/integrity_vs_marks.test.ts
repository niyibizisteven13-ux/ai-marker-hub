import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeQuiz } from '../server/services/forms/quiz.ts';
import { planRegrade } from '../server/services/forms/regrade.ts';
import { analyzeItems } from '../server/services/forms/itemAnalysis.ts';

// Marks and integrity are separate: whatever was recorded about a student's behaviour must never change their academic marks.
const schema = { isQuiz: true, fields: [
  { id: 'q1', type: 'radio', label: 'Capital?', points: 2, options: ['Huye', 'Kigali'], correctAnswer: 'Kigali' },
  { id: 'q2', type: 'radio', label: 'Lake?', points: 3, options: ['Kivu', 'Muhazi'], correctAnswer: 'Kivu' } ] };
const answers = { q1: 'Kigali', q2: 'Kivu' };
const worst = { _exam: { faceLost: 9, multipleFaces: 3, cameraProblems: 4, tabHidden: 20, pauses: 5, ended: true, endReason: 'leave_limit' },
  _integrity: { flags: [{ code: 'tab_hidden', level: 'review', message: 'left the page 20 times' }] }, _flags: ['suspicious'], _disqualified: true };

test('integrity records never change the marks', () => {
  const clean = gradeQuiz(schema, answers)!, flagged = gradeQuiz(schema, { ...answers, ...worst })!;
  assert.deepEqual([flagged.score, flagged.maxScore, flagged.percent], [clean.score, clean.maxScore, clean.percent]);
  assert.deepEqual(flagged.items.map((i) => i.earned), clean.items.map((i) => i.earned));
});

test('a stopped or flagged student keeps their marks when re-marked and in the analysis', () => {
  const row = (extra: object) => ({ id: 'x', data: JSON.stringify({ ...answers, ...extra, _quiz: { score: 5, maxScore: 5, percent: 100, correct: ['q1', 'q2'] } }) });
  const plan = planRegrade(schema, [row({}), row(worst)]);
  assert.deepEqual([plan.unchanged, plan.rows.length], [2, 0], 'nothing changes for either');
  const a = analyzeItems(schema, [row({}), row(worst)]);
  assert.equal(a.test.mean, 5, 'both count with full marks');
});
