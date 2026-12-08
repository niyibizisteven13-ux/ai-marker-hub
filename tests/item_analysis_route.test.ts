import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { prisma } from '../server/db.js';
import { getJwtSecret } from '../server/auth/secrets.js';
import formRoutes from '../server/routes/formRoutes.js';

test('item analysis over HTTP: the owner gets it, others and visitors do not, and a non-quiz is refused', async () => {
  const owner = `lect-${randomUUID().slice(0, 8)}`, other = `lect-${randomUUID().slice(0, 8)}`;
  for (const id of [owner, other]) await (prisma as any).user.create({ data: { id, email: `${id}@example.org`, passwordHash: 'x' } }).catch(() => undefined);
  const schema = { title: 'CAT', isQuiz: true, fields: [
    { id: 'q1', type: 'radio', label: 'Capital of Rwanda?', points: 1, options: ['Huye', 'Kigali'], correctAnswer: 'Kigali' },
    { id: 'q2', type: 'radio', label: 'Largest lake?', points: 1, options: ['Kivu', 'Muhazi'], correctAnswer: 'Kivu' },
  ] };
  const form = await (prisma as any).applicationForm.create({ data: { id: randomUUID(), userId: owner, title: 'CAT', schema: JSON.stringify(schema) } });
  for (const a of [{ q1: 'Kigali', q2: 'Kivu' }, { q1: 'Kigali', q2: 'Muhazi' }, { q1: 'Huye', q2: 'Muhazi' }]) await (prisma as any).formSubmission.create({ data: { formId: form.id, data: JSON.stringify(a) } });
  const plain = await (prisma as any).applicationForm.create({ data: { id: randomUUID(), userId: owner, title: 'Survey', schema: JSON.stringify({ title: 'Survey', fields: [] }) } });
  const app = express(); app.use(express.json()); app.use('/api/forms', formRoutes);
  const srv = app.listen(0); const base = `http://127.0.0.1:${(srv.address() as any).port}/api/forms`;
  const bearer = (uid: string) => ({ Authorization: `Bearer ${jwt.sign({ userId: uid }, getJwtSecret(), { algorithm: 'HS256', issuer: 'bwenge', audience: 'bwenge-web', expiresIn: 60 })}` });
  try {
    const ok = await (await fetch(`${base}/${form.id}/item-analysis`, { headers: bearer(owner) })).json();
    assert.equal(ok.success, true); assert.equal(ok.test.students, 3); assert.equal(ok.test.maxScore, 2);
    assert.deepEqual(ok.items.map((i: any) => [i.id, i.difficulty]), [['q1', 0.667], ['q2', 0.333]]);
    assert.equal((await fetch(`${base}/${form.id}/item-analysis`, { headers: bearer(other) })).status, 404, 'another lecturer: looks like it does not exist');
    assert.equal((await fetch(`${base}/${form.id}/item-analysis`)).status, 401);
    assert.equal((await fetch(`${base}/${plain.id}/item-analysis`, { headers: bearer(owner) })).status, 409);
  } finally { srv.close(); }
});
