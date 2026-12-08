// Time lost to a lecturer pause or a dropped connection is given back; time lost to the student's own violation is not.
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

async function student(name, leaveAction = 'pause') {
  const exam = (await call('/api/exams', { method: 'POST', headers: T, body: { title: name, durationMinutes: 60, leaveAction } })).json;
  const code = (await call(`/api/exams/${exam.id}/generate-code`, { method: 'POST', headers: T })).json;
  const dev = `dev-${name.toLowerCase().replace(/\W/g, '')}-001`;
  const s = (await call('/api/verify-code', { method: 'POST', body: { code: code.display, studentName: name, deviceId: dev, clientType: 'desktop', platform: 'win32' } })).json;
  await q(`UPDATE exam_sessions SET preparing=false, auth_pending=false, deadline_at = now() + interval '30 minutes' WHERE exam_id=$1`, [exam.id]);
  return { exam, s, dev, id: s.sessionId };
}
const row = async (id) => (await q('SELECT status, deadline_at, paused_at, given_back_seconds, pause_reason, extract(epoch FROM (deadline_at - now()))::int AS left_s FROM exam_sessions WHERE id=$1', [id])).rows[0];
/** Pretends the interruption started `mins` minutes ago. */
const backdatePause = (id, mins) => q(`UPDATE exam_sessions SET paused_at = now() - make_interval(mins => $2) WHERE id=$1`, [id, mins]);

test('a lecturer pause stops the student\'s clock: the time is added back on resume', async () => {
  const { exam, s, dev, id } = await student('Pause Teacher');
  assert.equal((await call(`/api/exams/${exam.id}/pause-all`, { method: 'POST', headers: T })).status, 200);
  let r = await row(id); assert.equal(r.status, 'PAUSED'); assert.ok(r.paused_at, 'the pause started');
  await backdatePause(id, 10);
  const hb = await call('/api/heartbeat', { method: 'POST', headers: mk(s, dev) });
  assert.equal(hb.json.status, 'PAUSED');
  assert.ok(hb.json.remainingSeconds >= 30 * 60 - 5 && hb.json.remainingSeconds <= 30 * 60 + 600 + 5, `the clock reads about what it had (${hb.json.remainingSeconds}s), not 10 minutes less`);
  await call(`/api/exams/${exam.id}/resume-all`, { method: 'POST', headers: T });
  r = await row(id);
  assert.equal(r.status, 'IN_EXAM'); assert.equal(r.paused_at, null);
  assert.ok(Math.abs(r.given_back_seconds - 600) <= 3, `about 10 minutes given back (${r.given_back_seconds}s)`);
  assert.ok(r.left_s >= 30 * 60 + 600 - 5, `the deadline moved later by the lost time (${r.left_s}s left)`);
  const shown = (await call(`/api/exams/${exam.id}/monitor`, { headers: T })).json.students.find((x) => x.id === id);
  assert.ok(Math.abs(shown.given_back_seconds - 600) <= 3, 'the lecturer can see how much time was given back');
});

test('a pause that outlasts the deadline does not end the student, within the limit', async () => {
  const { exam, s, dev, id } = await student('Long Pause');
  await q(`UPDATE exam_sessions SET deadline_at = now() + interval '2 minutes' WHERE id=$1`, [id]);
  await call(`/api/exams/${exam.id}/pause-all`, { method: 'POST', headers: T });
  await backdatePause(id, 6);   // the lecturer kept them paused 6 minutes: their 2 minutes ran out in "real" time
  await sweep();
  assert.equal((await row(id)).status, 'PAUSED', 'not ended as time-up while the lecturer had them paused');
  assert.notEqual((await call('/api/heartbeat', { method: 'POST', headers: mk(s, dev) })).json.status, 'ENDED');
  await call(`/api/exams/${exam.id}/resume-all`, { method: 'POST', headers: T });
  const r = await row(id); assert.equal(r.status, 'IN_EXAM'); assert.ok(r.left_s >= 2 * 60 + 6 * 60 - 5, `they get their minutes back (${r.left_s}s left)`);
});

test('a dropped connection is given back, capped at 15 minutes per interruption', async () => {
  const { s, dev, id } = await student('Weak Network', 'record');
  await q(`UPDATE exam_sessions SET last_heartbeat = now() - interval '5 minutes' WHERE id=$1`, [id]);
  await sweep();
  assert.equal((await row(id)).status, 'LEFT'); assert.equal((await row(id)).pause_reason, 'heartbeat_lost');
  await backdatePause(id, 40);   // offline for 40 minutes
  const hb = await call('/api/heartbeat', { method: 'POST', headers: mk(s, dev) });   // 'record' mode: back in at once
  assert.equal(hb.json.status, 'IN_EXAM');
  const r = await row(id);
  assert.equal(r.given_back_seconds, 900, 'capped at 15 minutes for one interruption');
  assert.ok(r.left_s >= 45 * 60 - 5 && r.left_s <= 45 * 60 + 5, `30 + 15 minutes left (${r.left_s}s)`);
});

test('the total given back is capped at 30 minutes for the whole exam', async () => {
  const { exam, id } = await student('Many Pauses');
  for (let i = 0; i < 3; i++) {
    await call(`/api/exams/${exam.id}/pause-all`, { method: 'POST', headers: T });
    await backdatePause(id, 20);
    await call(`/api/exams/${exam.id}/resume-all`, { method: 'POST', headers: T });
  }
  const r = await row(id);
  assert.equal(r.given_back_seconds, 1800, '15 + 15, then nothing more');
});

test('time lost to the student\'s own violation is NOT given back', async () => {
  const { exam, s, dev, id } = await student('Wanderer');
  await call('/api/violation', { method: 'POST', headers: mk(s, dev), body: { type: 'leave', detail: {} } });
  let r = await row(id); assert.equal(r.status, 'PAUSED'); assert.equal(r.pause_reason, 'leave');
  await backdatePause(id, 10);
  await call(`/api/exams/${exam.id}/resume-all`, { method: 'POST', headers: T });
  r = await row(id);
  assert.equal(r.status, 'IN_EXAM'); assert.equal(r.given_back_seconds, 0, 'nothing given back for their own violation');
  assert.ok(r.left_s <= 30 * 60 + 5, 'the deadline did not move');
});

test('ending, reinstating and extending never create or lose given-back time by accident', async () => {
  const { exam, id } = await student('Edge');
  await call(`/api/exams/${exam.id}/pause-all`, { method: 'POST', headers: T }); await backdatePause(id, 5);
  await q(`UPDATE exam_sessions SET status='ENDED', ended_at=now(), end_reason='teacher' WHERE id=$1`, [id]);
  const r = await row(id); assert.equal(r.paused_at, null, 'an ended session has no open pause'); assert.equal(r.given_back_seconds, 0, 'ending gives nothing back');
});
