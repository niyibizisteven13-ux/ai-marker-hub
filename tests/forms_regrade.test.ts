import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeQuiz, quizRecord } from '../server/services/forms/quiz.ts';
import { planRegrade, applyRegrade, type RegradeDb } from '../server/services/forms/regrade.ts';

const form = (key5: string) => ({ isQuiz: true, fields: [
  { id: 'q1', type: 'radio', label: 'Capital of Rwanda?', points: 2, options: ['Huye', 'Kigali'], correctAnswer: 'Kigali' },
  { id: 'q5', type: 'radio', label: 'Largest lake?', points: 3, options: ['Kivu', 'Muhazi', 'Ruhondo'], correctAnswer: key5 },
] });
/** A response stored the way the server stores it: answers plus the mark computed when it arrived. */
const stored = (id: string, schema: any, answers: Record<string, unknown>, extra: any = {}) => {
  const data: any = { ...answers, ...extra };
  data._quiz = quizRecord(gradeQuiz(schema, data)!, schema.assessment);
  return { id, data: JSON.stringify({ ...data, _exam: { studentName: `Student ${id}` } }) };
};
const OLD = form('Muhazi');   // the lecturer mistakenly keyed Muhazi
const NEW = form('Kivu');     // the correct key
const class_ = () => [
  stored('a', OLD, { q1: 'Kigali', q5: 'Muhazi' }),   // was right by the wrong key: will LOSE q5
  stored('b', OLD, { q1: 'Kigali', q5: 'Kivu' }),     // was wrong, is now right: will GAIN q5
  stored('c', OLD, { q1: 'Huye', q5: 'Ruhondo' }),    // wrong either way
  stored('d', OLD, { q1: 'Kigali', q5: 'Kivu' }),     // gains
];

test('preview: who gains, who loses, who is unaffected, and per question', () => {
  const plan = planRegrade(NEW, class_());
  assert.equal(plan.total, 4); assert.equal(plan.marked, 4);
  assert.equal(plan.raised, 2); assert.equal(plan.lowered, 1); assert.equal(plan.unchanged, 1);
  assert.deepEqual(plan.byQuestion, { q5: { raised: 2, lowered: 1 } });
  const a = plan.rows.find((r) => r.submissionId === 'a')!;
  assert.deepEqual([a.before?.score, a.after.score], [5, 2]);
  assert.equal(a.respondent, 'Student a');
  const b = plan.rows.find((r) => r.submissionId === 'b')!; assert.deepEqual([b.before?.score, b.after.score], [2, 5]);
  assert.ok(!plan.rows.some((r) => r.submissionId === 'c'), 'an unaffected student is not listed');
});

test('preview changes nothing and a key that did not change affects nobody', () => {
  const rows = class_(); const before = JSON.stringify(rows);
  planRegrade(NEW, rows); assert.equal(JSON.stringify(rows), before);
  const same = planRegrade(OLD, class_());
  assert.deepEqual([same.raised, same.lowered, same.unchanged, same.rows.length], [0, 0, 4, 0]);
});

/** A tiny in-memory stand-in for the database table, with the same "update only if unchanged" behaviour. */
function fakeDb(rows: Array<{ id: string; data: string }>, hook?: () => void): RegradeDb & { rows: typeof rows } {
  return { rows, formSubmission: {
    async findMany({ take = 500, cursor, skip = 0 }: any) { const sorted = [...rows].sort((x, y) => x.id.localeCompare(y.id)); const at = cursor ? sorted.findIndex((r) => r.id === cursor.id) + skip : 0; return sorted.slice(at, at + take).map((r) => ({ ...r })); },
    async updateMany({ where, data }: any) { hook?.(); const r = rows.find((x) => x.id === where.id && x.data === where.data); if (!r) return { count: 0 }; r.data = data.data; return { count: 1 }; },
  } };
}

test('apply: marks are rewritten, the original is kept in the history with who, when and why', async () => {
  const db = fakeDb(class_());
  const out = await applyRegrade(db, 'F1', NEW, { by: 'lecturer-1', reason: 'Q5 key was wrong' }, () => new Date('2026-12-08T12:00:00Z'));
  assert.deepEqual([out.changed, out.skipped, out.total, out.changes.length], [3, 0, 4, 3]);
  const a = JSON.parse(db.rows.find((r) => r.id === 'a')!.data);
  assert.equal(a._quiz.score, 2); assert.equal(a._quizHistory.length, 1);
  assert.equal(a._quizHistory[0].previous.score, 5, 'the original mark is preserved');
  assert.deepEqual([a._quizHistory[0].by, a._quizHistory[0].reason, a._quizHistory[0].at], ['lecturer-1', 'Q5 key was wrong', '2026-12-08T12:00:00.000Z']);
  assert.equal(a._exam.studentName, 'Student a', 'nothing else in the response is touched');
  assert.equal(JSON.parse(db.rows.find((r) => r.id === 'c')!.data)._quizHistory, undefined, 'an unaffected response is not rewritten');
});

test('apply is safe to repeat and never double-counts', async () => {
  const db = fakeDb(class_());
  await applyRegrade(db, 'F1', NEW, { by: 'l', reason: 'fix' });
  const again = await applyRegrade(db, 'F1', NEW, { by: 'l', reason: 'fix again' });
  assert.equal(again.changed, 0);
  assert.equal(JSON.parse(db.rows.find((r) => r.id === 'a')!.data)._quizHistory.length, 1, 'no second history entry');
});

test('a reason is required, and a response changed meanwhile is skipped, not overwritten', async () => {
  await assert.rejects(applyRegrade(fakeDb(class_()), 'F1', NEW, { by: 'l', reason: '   ' }), /reason/i);
  const rows = class_();
  const db = fakeDb(rows, () => { const r = rows.find((x) => x.id === 'a')!; if (!r.data.includes('"late":1')) r.data = r.data.replace('{', '{"late":1,'); });
  const out = await applyRegrade(db, 'F1', NEW, { by: 'l', reason: 'fix' });
  assert.ok(out.skipped >= 1, 'a response that changed under us is left for a retry');
  assert.equal(JSON.parse(rows.find((r) => r.id === 'a')!.data)._quiz.score, 5, 'it was not overwritten with stale marks');
});

test('written marks already given by AI or the lecturer survive a key correction', async () => {
  const schema: any = { isQuiz: true, assessment: { aiMarking: true }, fields: [{ id: 'q1', type: 'radio', label: 'Capital?', points: 2, options: ['Huye', 'Kigali'], correctAnswer: 'Huye' }, { id: 'q2', type: 'long_text', label: 'Explain', points: 4 }] };
  const row = stored('w', schema, { q1: 'Kigali', q2: 'An essay' }, { _written: { q2: { marks: 3, by: 'lecturer', feedback: 'good' } } });
  const fixed = { ...schema, fields: [{ ...schema.fields[0], correctAnswer: 'Kigali' }, schema.fields[1]] };
  const db = fakeDb([row]);
  await applyRegrade(db, 'F1', fixed, { by: 'l', reason: 'Q1 key' });
  const d = JSON.parse(db.rows[0].data);
  assert.equal(d._quiz.score, 5, '2 for the corrected key + the lecturer\'s 3 for the essay');
  assert.deepEqual(d._written.q2, { marks: 3, by: 'lecturer', feedback: 'good' });
});

test('unreadable responses are counted, not crashed on, and a non-quiz changes nothing', async () => {
  const plan = planRegrade(NEW, [{ id: 'x', data: 'not json' }, ...class_()]);
  assert.equal(plan.unreadable, 1);
  assert.equal(planRegrade({ title: 'plain form', fields: [] }, class_()).marked, 0);
  const db = fakeDb([{ id: 'x', data: 'not json' }]);
  const un = await applyRegrade(db, 'F1', NEW, { by: 'l', reason: 'r' });
  assert.deepEqual([un.changed, un.skipped, un.total, un.changes], [0, 1, 1, []]);
});

test('many responses are processed in batches', async () => {
  const rows = Array.from({ length: 1203 }, (_, i) => stored(`r${String(i).padStart(5, '0')}`, OLD, { q1: 'Kigali', q5: 'Muhazi' }));
  const db = fakeDb(rows);
  const out = await applyRegrade(db, 'F1', NEW, { by: 'l', reason: 'big class' });
  assert.deepEqual([out.total, out.changed], [1203, 1203]);
});

test('apply reports who changed, with their email only when it is a real address', async () => {
  const rows = [
    stored('a', OLD, { q1: 'Kigali', q5: 'Muhazi' }, { _respondentEmail: 'aline@example.org' }),
    stored('b', OLD, { q1: 'Kigali', q5: 'Kivu' }, { _respondentEmail: 'not an address <x>' }),
  ];
  const out = await applyRegrade(fakeDb(rows), 'F1', NEW, { by: 'l', reason: 'fix' });
  const a = out.changes.find((c) => c.id === 'a')!, b = out.changes.find((c) => c.id === 'b')!;
  assert.deepEqual([a.email, a.before?.score, a.after.score], ['aline@example.org', 5, 2]);
  assert.equal(b.email, null, 'a malformed address is never used');
});
