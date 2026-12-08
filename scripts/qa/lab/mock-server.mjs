// Stand-in API for the 3D Lab QA. Port 3000. /api/lab/scene returns a small valid scene so the AI flow can be checked.
import http from 'node:http';
const scene = { title: 'Water pump', topic: 'Physics', duration: 4, parts: [
  { id: 'b', label: 'Body', kind: 'cylinder', size: [1, 2], pos: [0, 0, 0], color: '#4ce5d6', layer: 'Main', info: 'The pump body.' },
  { id: 'p', label: 'Piston', kind: 'box', size: [0.6, 0.4, 0.6], pos: [0, 0, 0], color: '#ffd166', layer: 'Main', info: 'Moves up and down.' } ],
  tracks: [{ target: 'p', prop: 'pos', keys: [{ t: 0, v: [0, -0.5, 0] }, { t: 2, v: [0, 0.5, 0] }, { t: 4, v: [0, -0.5, 0] }] }],
  steps: [{ title: 'Up', caption: 'The piston rises and draws water in.', seconds: 3, highlight: ['p'] }, { title: 'Down', caption: 'It falls and pushes water out.', seconds: 3 }],
  quiz: [{ q: 'What moves?', options: ['Piston', 'Body'], answer: 0, explain: 'The piston.' }] };
const calls = [];
http.createServer((req, res) => {
  const url = req.url.split('?')[0]; const json = (o, c = 200) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
    if (url === '/__calls') return json(calls);
    if (url === '/api/auth/refresh') return json({ accessToken: 't', expiresIn: 3600 });
    if (url === '/api/auth/me') return json({ user: { id: 'u1', name: 'Teacher', email: 't@example.org', role: 'INSTRUCTOR' } });
    if (url === '/api/billing/me') return json({ plan: 'PRO', planName: 'Pro', wallet: 0, subscription: null, usage: { day: { used: 1, limit: 475 } } });
    if (url === '/api/lab/scene') { calls.push(JSON.parse(body || '{}')); return json({ scene: { ...scene, sources: [{ title: 'Pumps explained', url: 'https://example.org/pumps' }] }, warnings: [], search: 'used' }); }
    if (url === '/api/lab/build') {
      calls.push(JSON.parse(body || '{}')); res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
      const det = [{ id: 'd1', text: 'steel body', done: false }, { id: 'd2', text: 'moving piston', done: false }];
      const evs = [{ type: 'stage', key: 'plan', label: 'Planning every detail', state: 'active', pct: 3 }, { type: 'details', details: det }, { type: 'stage', key: 'plan', label: 'Planning every detail', state: 'done', pct: 12 },
        { type: 'stage', key: 'g0', label: 'Building Body', state: 'active', pct: 20 }, { type: 'preview', scene: { ...scene, parts: [scene.parts[0]], tracks: [], steps: [], quiz: [] }, parts: 1 }, { type: 'details', details: [{ ...det[0], done: true }, det[1]] },
        { type: 'stage', key: 'g1', label: 'Building Piston', state: 'active', pct: 50 }, { type: 'preview', scene: { ...scene, tracks: [], steps: [], quiz: [] }, parts: 2 }, { type: 'details', details: det.map((d) => ({ ...d, done: true })) },
        { type: 'done', scene: { ...scene, sources: [{ title: 'Pumps explained', url: 'https://example.org/pumps' }] }, details: det.map((d) => ({ ...d, done: true })), search: 'used' }];
      let i = 0; const t = setInterval(() => { if (i >= evs.length) { clearInterval(t); return res.end(); } res.write(JSON.stringify(evs[i++]) + '\n'); }, 450); return;
    }
    json({});
  });
}).listen(3000, '127.0.0.1', () => console.log('lab mock on 3000'));
