import test from 'node:test';
import assert from 'node:assert/strict';
import { checkQuiz } from '../server/services/forms/quizCheck.ts';
import { gradeQuiz } from '../server/services/forms/quiz.ts';

const q = (over: any) => ({ id: 'q1', type: 'radio', label: 'Capital of Rwanda?', points: 2, options: ['Huye', 'Kigali', 'Musanze', 'Rubavu'], correctAnswer: 'Kigali', ...over });
const quiz = (...fields: any[]) => ({ isQuiz: true, fields });
const codes = (s: any) => checkQuiz(s).issues.map((i) => i.code);

test('a correct quiz has no issues', () => {
  const r = checkQuiz(quiz(q({}), q({ id: 'q2', label: 'Two primes', type: 'checkbox', options: ['2', '3', '4'], correctAnswer: ['2', '3'] }), q({ id: 'q3', label: 'Sum', type: 'number', correctAnswer: '4', options: [] })));
  assert.deepEqual(r.issues, []); assert.equal(r.ok, true); assert.equal(r.marked, 3); assert.equal(r.totalPoints, 6);
});

test('a key that matches no option is an error, and it is exactly the case where marking gives everyone zero', () => {
  const s = quiz(q({ options: ['Huye', 'Kigali City', 'Musanze'], correctAnswer: 'Kigali' }));
  const r = checkQuiz(s);
  assert.deepEqual(r.issues.map((i) => i.code), ['key_not_in_options']); assert.equal(r.ok, false);
  assert.equal(gradeQuiz(s, { q1: 'Kigali City' })?.score, 0, 'marking really does give 0 here');
});

test('option order and capitals do not matter; the key is matched by wording, never by position', () => {
  assert.deepEqual(codes(quiz(q({ options: ['Rubavu', 'KIGALI', 'huye'], correctAnswer: 'Kigali' }))), []);
  assert.equal(gradeQuiz(quiz(q({ options: ['Kigali', 'Rubavu', 'Huye', 'Musanze'] })), { q1: 'Kigali' })?.score, 2);
});

test('checkbox keys: every correct answer must be an option', () => {
  assert.deepEqual(codes(quiz(q({ type: 'checkbox', options: ['2', '3', '4'], correctAnswer: ['2', '3', '5'] }))), ['key_partly_not_in_options']);
  assert.deepEqual(codes(quiz(q({ type: 'checkbox', options: ['2', '3'], correctAnswer: ['7', '9'] }))), ['key_not_in_options']);
});

test('missing keys, missing points, duplicates and several accepted options are reported with the right severity', () => {
  assert.deepEqual(checkQuiz(quiz(q({ correctAnswer: '' }))).issues.map((i) => [i.code, i.severity]), [['key_missing', 'error'], ['no_marked_questions', 'error']]);
  assert.deepEqual(codes(quiz(q({ points: 0 }))), ['points_missing', 'no_marked_questions']);
  assert.ok(codes(quiz(q({ options: ['Kigali', 'kigali ', 'Huye'] }))).includes('duplicate_options'));
  assert.ok(codes(quiz(q({}), q({ id: 'q2' }))).includes('duplicate_question'));
  assert.ok(codes(quiz(q({ correctAnswer: 'Kigali|Huye' }))).includes('key_matches_several_options'));
  assert.ok(codes(quiz(q({ label: '' }))).includes('question_empty'));
  assert.ok(codes(quiz(q({ type: 'number', options: [], correctAnswer: 'four' }))).includes('number_key_not_numeric'));
});

test('written questions: need no key when marked by AI or the lecturer; are flagged when nobody marks them', () => {
  const essay = { id: 'q9', type: 'long_text', label: 'Explain', points: 5 };
  assert.deepEqual(codes({ isQuiz: true, assessment: { aiMarking: true }, fields: [q({}), essay] }), []);
  assert.deepEqual(codes({ isQuiz: true, assessment: { manualWritten: true }, fields: [q({}), essay] }), []);
  assert.deepEqual(codes(quiz(q({}), essay)), [], 'by default written answers are marked by AI');
  const off = { isQuiz: true, assessment: { aiMarking: false }, fields: [q({}), essay] };
  assert.deepEqual(codes(off), ['written_not_marked']);
  assert.equal(checkQuiz(off).totalPoints, 2, 'an unmarked written question is not counted, as in marking');
  assert.equal(gradeQuiz(off, { q1: 'Kigali', q9: 'text' })?.maxScore, 2, 'marking leaves it out too');
});

test('the check agrees with marking: a quiz it passes can score full marks', () => {
  const s = quiz(q({}), q({ id: 'q2', label: 'Pick two', type: 'checkbox', options: ['a', 'b', 'c'], correctAnswer: ['a', 'c'] }));
  assert.equal(checkQuiz(s).ok, true);
  const g = gradeQuiz(s, { q1: 'Kigali', q2: ['c', 'a'] });
  assert.equal(g?.score, g?.maxScore, 'full marks are reachable, whatever the order of ticks');
  assert.equal(g?.maxScore, checkQuiz(s).totalPoints, 'the check\'s total equals marking\'s total');
});

test('empty or non-quiz input does not crash', () => {
  assert.equal(checkQuiz(null).ok, true); assert.equal(checkQuiz({}).questions, 0); assert.equal(checkQuiz({ isQuiz: true, fields: [] }).issues.length, 0);
});
