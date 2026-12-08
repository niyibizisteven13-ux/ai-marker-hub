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
    json({});
  });
}).listen(3000, '127.0.0.1', () => console.log('lab mock on 3000'));
