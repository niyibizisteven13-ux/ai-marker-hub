import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { prisma } from '../server/db.js';
import { getJwtSecret } from '../server/auth/secrets.js';
import formRoutes from '../server/routes/formRoutes.js';
import nodemailer from 'nodemailer';
import { EmailService } from '../server/services/EmailService.js';
import { gradeQuiz, quizRecord } from '../server/services/forms/quiz.js';

const quiz = (key5: string) => ({ title: 'CAT', isQuiz: true, assessment: { aiMarking: false }, fields: [
  { id: 'q1', type: 'radio', label: 'Capital of Rwanda?', points: 2, options: ['Huye', 'Kigali'], correctAnswer: 'Kigali' },
  { id: 'q5', type: 'radio', label: 'Largest lake?', points: 3, options: ['Kivu', 'Muhazi'], correctAnswer: key5 },
] });
const submit = (formId: string, answers: Record<string, unknown>, schema: any) => {
  const data: any = { ...answers }; data._quiz = quizRecord(gradeQuiz(schema, data)!, schema.assessment);
  return (prisma as any).formSubmission.create({ data: { formId, data: JSON.stringify(data) } });
};

test('re-marking over HTTP: preview shows the effect and changes nothing; apply needs confirmation and a reason; only the owner may', async () => {
  const owner = `lect-${randomUUID().slice(0, 8)}`, other = `lect-${randomUUID().slice(0, 8)}`;
  for (const id of [owner, other]) await (prisma as any).user.create({ data: { id, email: `${id}@example.org`, passwordHash: 'x' } }).catch(() => undefined);
  const wrong = quiz('Muhazi');
  const form = await (prisma as any).applicationForm.create({ data: { id: randomUUID(), userId: owner, title: 'CAT', schema: JSON.stringify(wrong) } });
  const ids = [
    (await submit(form.id, { q1: 'Kigali', q5: 'Muhazi' }, wrong)).id,   // right by the wrong key
    (await submit(form.id, { q1: 'Kigali', q5: 'Kivu' }, wrong)).id,     // wrong by the wrong key
  ];
  // the lecturer corrects the key
  await (prisma as any).applicationForm.update({ where: { id: form.id }, data: { schema: JSON.stringify(quiz('Kivu')) } });

  const app = express(); app.use(express.json()); app.use('/api/forms', formRoutes);
  const srv = app.listen(0); const base = `http://127.0.0.1:${(srv.address() as any).port}/api/forms/${form.id}/regrade`;
  const auth = (uid: string) => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ userId: uid }, getJwtSecret(), { algorithm: 'HS256', issuer: 'bwenge', audience: 'bwenge-web', expiresIn: 60 })}` });
  const stored = async () => (await Promise.all(ids.map((id) => (prisma as any).formSubmission.findUnique({ where: { id } })))).map((r: any) => JSON.parse(r.data));
  try {
    assert.equal((await fetch(`${base}/preview`, { method: 'POST', headers: auth(other) })).status, 404, 'another lecturer: the form looks like it does not exist');
    assert.equal((await fetch(`${base}/preview`, { method: 'POST' })).status, 401, 'no sign-in');

    const p = await (await fetch(`${base}/preview`, { method: 'POST', headers: auth(owner) })).json();
    assert.equal(p.success, true); assert.deepEqual([p.total, p.raised, p.lowered, p.affected], [2, 1, 1, 2]);
    assert.deepEqual(p.byQuestion, [{ id: 'q5', title: 'Largest lake?', raised: 1, lowered: 1 }]);
    assert.deepEqual((await stored()).map((d: any) => d._quiz.score), [5, 2], 'preview changed nothing');

    const no1 = await fetch(`${base}/apply`, { method: 'POST', headers: auth(owner), body: JSON.stringify({ reason: 'wrong key' }) });
    const no2 = await fetch(`${base}/apply`, { method: 'POST', headers: auth(owner), body: JSON.stringify({ confirm: true }) });
    assert.deepEqual([no1.status, no2.status], [400, 400], 'confirmation and a reason are both required');
    assert.equal((await fetch(`${base}/apply`, { method: 'POST', headers: auth(other), body: JSON.stringify({ confirm: true, reason: 'x' }) })).status, 404);
    assert.deepEqual((await stored()).map((d: any) => d._quiz.score), [5, 2], 'still nothing changed');

    const done = await (await fetch(`${base}/apply`, { method: 'POST', headers: auth(owner), body: JSON.stringify({ confirm: true, reason: 'Question 5 key was wrong' }) })).json();
    assert.deepEqual([done.success, done.changed], [true, 2]);
    const after = await stored();
    assert.deepEqual(after.map((d: any) => d._quiz.score), [2, 5], 'the marks now follow the corrected key');
    assert.equal(after[0]._quizHistory[0].previous.score, 5, 'the original mark is kept');
    assert.equal(after[0]._quizHistory[0].reason, 'Question 5 key was wrong');
    const again = await (await fetch(`${base}/apply`, { method: 'POST', headers: auth(owner), body: JSON.stringify({ confirm: true, reason: 'again' }) })).json();
    assert.equal(again.changed, 0, 'repeating does nothing');
  } finally { srv.close(); }
});

test('a form that is not a quiz cannot be marked again', async () => {
  const owner = `lect-${randomUUID().slice(0, 8)}`;
  await (prisma as any).user.create({ data: { id: owner, email: `${owner}@example.org`, passwordHash: 'x' } }).catch(() => undefined);
  const plain = await (prisma as any).applicationForm.create({ data: { id: randomUUID(), userId: owner, title: 'Survey', schema: JSON.stringify({ title: 'Survey', fields: [] }) } });
  const app = express(); app.use(express.json()); app.use('/api/forms', formRoutes); const srv = app.listen(0);
  try {
    const r = await fetch(`http://127.0.0.1:${(srv.address() as any).port}/api/forms/${plain.id}/regrade/preview`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ userId: owner }, getJwtSecret(), { algorithm: 'HS256', issuer: 'bwenge', audience: 'bwenge-web', expiresIn: 60 })}` } });
    assert.equal(r.status, 409);
  } finally { srv.close(); }
});

test('notify: students whose mark changed are emailed only when the lecturer asks, and the lecturer is told how many', async () => {
  const owner = `lect-${randomUUID().slice(0, 8)}`;
  await (prisma as any).user.create({ data: { id: owner, email: `${owner}@example.org`, passwordHash: 'x' } }).catch(() => undefined);
  const wrong = quiz('Muhazi');
  const form = await (prisma as any).applicationForm.create({ data: { id: randomUUID(), userId: owner, title: 'CAT', schema: JSON.stringify(wrong) } });
  const add = async (answers: Record<string, unknown>, email?: string) => {
    const data: any = { ...answers, ...(email ? { _respondentEmail: email } : {}) }; data._quiz = quizRecord(gradeQuiz(wrong, data)!, wrong.assessment);
    return (prisma as any).formSubmission.create({ data: { formId: form.id, data: JSON.stringify(data) } });
  };
  await add({ q1: 'Kigali', q5: 'Muhazi' }, 'aline@example.org');   // 5 -> 2
  await add({ q1: 'Kigali', q5: 'Kivu' }, 'eric@example.org');      // 2 -> 5
  await add({ q1: 'Kigali', q5: 'Kivu' });                           // 2 -> 5, no email
  await (prisma as any).applicationForm.update({ where: { id: form.id }, data: { schema: JSON.stringify(quiz('Kivu')) } });

  const mails: Array<{ to: string; subject: string; text: string }> = [];
  const transport = nodemailer.createTransport({ jsonTransport: true });
  const realSend = transport.sendMail.bind(transport);
  (transport as any).sendMail = async (m: any) => { mails.push({ to: String(m.to), subject: String(m.subject), text: String(m.text) }); return realSend(m); };
  EmailService.setTestTransport(transport);
  const app = express(); app.use(express.json()); app.use('/api/forms', formRoutes);
  const srv = app.listen(0); const base = `http://127.0.0.1:${(srv.address() as any).port}/api/forms/${form.id}/regrade`;
  const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ userId: owner }, getJwtSecret(), { algorithm: 'HS256', issuer: 'bwenge', audience: 'bwenge-web', expiresIn: 60 })}` };
  try {
    const r = await (await fetch(`${base}/apply`, { method: 'POST', headers: H, body: JSON.stringify({ confirm: true, reason: 'key fix', notify: true }) })).json();
    assert.deepEqual([r.success, r.changed], [true, 3]);
    assert.deepEqual(r.notices, { sent: 2, failed: 0, withoutEmail: 1, unchangedScore: 0, skippedOverLimit: 0 });
    assert.deepEqual(mails.map((m) => m.to).sort(), ['aline@example.org', 'eric@example.org']);
    const aline = mails.find((m) => m.to === 'aline@example.org')!;
    assert.match(aline.text, /was 5 out of 5\. It is now 2 out of 5\./); assert.doesNotMatch(aline.text + aline.subject, /key fix/, 'the lecturer\'s reason is not sent');
    assert.equal(r.changes, undefined, 'the response does not list students\' emails');
  } finally { srv.close(); EmailService.setTestTransport(null); }

  // without the option nothing is sent
  const before = mails.length;
  const form2 = await (prisma as any).applicationForm.create({ data: { id: randomUUID(), userId: owner, title: 'CAT2', schema: JSON.stringify(wrong) } });
  const d2: any = { q1: 'Kigali', q5: 'Muhazi', _respondentEmail: 'zed@example.org' }; d2._quiz = quizRecord(gradeQuiz(wrong, d2)!, wrong.assessment);
  await (prisma as any).formSubmission.create({ data: { formId: form2.id, data: JSON.stringify(d2) } });
  await (prisma as any).applicationForm.update({ where: { id: form2.id }, data: { schema: JSON.stringify(quiz('Kivu')) } });
  EmailService.setTestTransport(transport);
  const srv2 = app.listen(0);
  try {
    const r2 = await (await fetch(`http://127.0.0.1:${(srv2.address() as any).port}/api/forms/${form2.id}/regrade/apply`, { method: 'POST', headers: H, body: JSON.stringify({ confirm: true, reason: 'fix' }) })).json();
    assert.equal(r2.changed, 1); assert.equal(r2.notices, undefined); assert.equal(mails.length, before, 'no email unless asked');
  } finally { srv2.close(); EmailService.setTestTransport(null); }
});
