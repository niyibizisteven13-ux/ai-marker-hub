// A lecturer's extra time for ONE student (an accommodation) must still work when it runs past the exam's own end time.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.TEACHER_KEY = 'tkey'; process.env.PEPPER = 'testpepper'; process.env.PUBLIC_URL = 'http://127.0.0.1:0'; process.env.VERIFY_RATE_PER_MIN = '1000';
const { app } = await import('../src/server.js');
const { migrate, pool, q } = await import('../src/db.js');
const { sweep } = await import('../src/sessions.js');
await migrate();
const server = app.listen(0); const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => { server.close(); pool.end(); });

const T = { Authorization: 'Bearer tkey', 'Content-Type': 'application/json' };
const call = async (path, { method = 'GET', headers = {}, body } = {}) => {
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text(); let json; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
};
const UA = 'Mozilla/5.0 MySEB/1.0 (desktop)';
const mk = (s, dev) => ({ 'X-MySEB-Key': s.token, 'X-MySEB-Client': 'desktop', 'X-MySEB-Device': dev, 'User-Agent': UA });

test('extra time for one student survives the exam end time; everyone else ends on time', async () => {
  const exam = (await call('/api/exams', { method: 'POST', headers: T, body: { title: 'Accommodation', durationMinutes: 60, leaveAction: 'pause' } })).json;
  const code = (await call(`/api/exams/${exam.id}/generate-code`, { method: 'POST', headers: T })).json;
  const join = async (name, dev) => (await call('/api/verify-code', { method: 'POST', body: { code: code.display, studentName: name, deviceId: dev, clientType: 'desktop', platform: 'win32' } })).json;
  const ana = await join('Ana', 'dev-ana-0001'); const ben = await join('Ben', 'dev-ben-0001');
  // The exam is scheduled to end in 5 minutes; both students are in it.
  await q(`UPDATE exams SET ends_at = now() + interval '5 minutes' WHERE id=$1`, [exam.id]);
  await q(`UPDATE exam_sessions SET preparing=false, auth_pending=false, deadline_at = now() + interval '5 minutes' WHERE exam_id=$1`, [exam.id]);
  // Ana gets 15 extra minutes (lecturer's accommodation).
  const ext = await call(`/api/exams/${exam.id}/extend`, { method: 'POST', headers: T, body: { minutes: 15, sessionId: ana.sessionId } });
  assert.equal(ext.json.changed, 1);
  // The exam's scheduled end passes.
  await q(`UPDATE exams SET ends_at = now() - interval '1 minute' WHERE id=$1`, [exam.id]);
  await q(`UPDATE exam_sessions SET deadline_at = deadline_at - interval '6 minutes' WHERE id=$2 OR exam_id=$1 AND id <> $2`, [exam.id, ana.sessionId]);
  // Ana's deadline is still ~14 minutes away, Ben's has passed.
  await sweep();
  const hbAna = await call('/api/heartbeat', { method: 'POST', headers: mk(ana, 'dev-ana-0001') });
  const hbBen = await call('/api/heartbeat', { method: 'POST', headers: mk(ben, 'dev-ben-0001') });
  assert.equal(hbBen.json.status, 'ENDED', 'Ben ran out of time');
  assert.notEqual(hbAna.json.status, 'ENDED', `Ana still has her extra time (got ${JSON.stringify(hbAna.json)})`);
  assert.ok(hbAna.json.remainingSeconds > 10 * 60);
});

test('the lecturer ending the exam still ends a student who has extra time', async () => {
  const exam = (await call('/api/exams', { method: 'POST', headers: T, body: { title: 'Manual end', durationMinutes: 60, leaveAction: 'pause' } })).json;
  const code = (await call(`/api/exams/${exam.id}/generate-code`, { method: 'POST', headers: T })).json;
  const cy = (await call('/api/verify-code', { method: 'POST', body: { code: code.display, studentName: 'Cy', deviceId: 'dev-cy-00001', clientType: 'desktop', platform: 'win32' } })).json;
  await q(`UPDATE exam_sessions SET preparing=false, auth_pending=false WHERE exam_id=$1`, [exam.id]);
  await call(`/api/exams/${exam.id}/extend`, { method: 'POST', headers: T, body: { minutes: 30, sessionId: cy.sessionId } });
  const before = await call('/api/heartbeat', { method: 'POST', headers: mk(cy, 'dev-cy-00001') });
  assert.notEqual(before.json.status, 'ENDED');
  assert.equal((await call(`/api/exams/${exam.id}/end`, { method: 'POST', headers: T })).status, 200);
  const after = await call('/api/heartbeat', { method: 'POST', headers: mk(cy, 'dev-cy-00001') });
  assert.equal(after.json.status, 'ENDED');
});
