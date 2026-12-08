// A tiny in-memory stand-in for the Bwenge server's public exam endpoints, for the browser resilience check. Port 3000.
import http from 'node:http';
const FORM = { id: 'F1', title: 'Entrepreneurship CAT', exam: { enabled: true, minutes: 30, camera: 'off', graceSeconds: 8, requireRoster: false, leaveAction: 'record', maxLeaves: 3, requireFullscreen: false },
  fields: [{ id: 'q1', type: 'text', label: 'Q1. Capital of Rwanda?' }, { id: 'q2', type: 'long_text', label: 'Q2. Explain two characteristics of an entrepreneur.' }] };
const sessions = new Map(); const submissions = []; let down = false; const log = [];
const view = (s) => ({ id: s.id, status: s.status, serverNow: Date.now(), remainingMs: 25 * 60_000, totalMs: 30 * 60_000, endsAt: Date.now() + 25 * 60_000, pause: null, camera: 'off', graceSeconds: 8, studentName: s.name, accommodations: null, leaves: 0, leaveAction: 'record', maxLeaves: 3, requireFullscreen: false });
http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  const json = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  let body = ''; req.on('data', (c) => (body += c));
  req.on('end', () => {
    const b = (() => { try { return JSON.parse(body || '{}'); } catch { return {}; } })();
    if (url === '/__stats') return json({ sessions: [...sessions.values()].map((s) => ({ id: s.id, status: s.status, draft: s.draft })), submissions, log });
    if (url === '/__down') { down = new URLSearchParams(req.url.split('?')[1] || '').get('on') === '1'; return json({ down }); }
    if (url === '/api/auth/refresh') return json({ error: 'no session' }, 401);
    if (url === '/api/auth/me') return json({ error: 'no session' }, 401);
    if (down && url.startsWith('/api/') && url !== '/__stats') { req.socket.destroy(); return; }   // the connection drops
    if (url === '/api/public/forms/F1') return json(FORM);
    if (url === '/api/form-exams/public/F1/start') {
      const id = `s${sessions.size + 1}`; const s = { id, secret: `secret-${id}`, name: b.name || 'Student', status: 'running', draft: null }; sessions.set(id, s);
      return json({ ...view(s), secret: s.secret }, 201);
    }
    const m = /^\/api\/form-exams\/public\/session\/([^/]+)(?:\/(\w+))?$/.exec(url);
    if (m) {
      const s = sessions.get(m[1]); const tok = req.headers['x-exam-token'];
      if (!s || tok !== s.secret) return json({ error: 'Test session not found.', code: 'NOT_FOUND' }, 404);
      if (!m[2]) return json(view(s));
      if (m[2] === 'event') return json(view(s));
      if (m[2] === 'draft') return json({ answers: s.draft?.answers ?? {}, savedAt: s.draft?.at ?? null });
      if (m[2] === 'answers') { if (s.status === 'submitted') return json({ error: 'done', code: 'ALREADY_SUBMITTED' }, 409); s.draft = { answers: b.answers, at: Date.now() }; log.push(['answers', Object.keys(b.answers).length]); return json({ savedAt: s.draft.at }); }
    }
    if (url === '/api/forms/F1/submit' && req.method === 'POST') {
      const sid = b.answers?._exam?.sid; const s = sessions.get(sid);
      if (!s) return json({ error: 'This test must be started first.' }, 403);
      if (s.status === 'submitted') return json({ error: 'You have already handed in this test.' }, 409);
      s.status = 'submitted'; submissions.push({ sid, answers: b.answers }); return json({ success: true, message: 'Your response has been recorded.' });
    }
    json({});
  });
}).listen(3000, '127.0.0.1', () => console.log('exam mock on 3000'));
