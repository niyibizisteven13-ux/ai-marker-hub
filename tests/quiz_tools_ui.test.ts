import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/components/QuizTools.tsx', import.meta.url), 'utf8');
const page = readFileSync(new URL('../src/pages/FormStudioPage.tsx', import.meta.url), 'utf8');
const room = readFileSync(new URL('../src/components/LiveRoom.tsx', import.meta.url), 'utf8');

// The behaviour is exercised in a real browser by scripts/qa/quiz-tools/quiz-tools.cjs; these guard the safety properties in CI.
test('re-marking is only ever sent with a confirmation and a reason, and previewing never applies', () => {
  assert.match(src, /confirm: true, reason: reason\.trim\(\)/);
  assert.match(src, /disabled=\{busy \|\| reason\.trim\(\)\.length < 3\}/, 'the button needs a reason');
  assert.equal((src.match(/regrade\/apply/g) ?? []).length, 1, 'apply is called from one place only');
  assert.match(src, /regrade\/preview[^\n]*method: 'POST' \}\)/, 'preview is its own call');
});

test('the panel is shown only for quizzes, and re-marking refreshes the responses', () => {
  assert.match(page, /data\.form\.schema\?\.isQuiz && <QuizTools /);
  assert.match(page, /<FormResponses key=\{marksRev\}/);
});

test('the live monitor shows time given back', () => {
  assert.match(room, /given_back_seconds/);
  assert.match(room, /min given back/);
});

test('emailing students is opt-in: unticked by default and sent only with the choice', () => {
  assert.match(src, /const \[notify, setNotify\] = useState\(false\)/);
  assert.match(src, /confirm: true, reason: reason\.trim\(\), notify/);
  assert.match(src, /setNotify\(false\)/, 'the choice resets after use');
});
