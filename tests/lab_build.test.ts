import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { buildScene, type BuildEvent } from '../server/services/lab/build.js';
import { createLabRouter } from '../server/routes/labRoutes.js';

const plan = { title: 'Starship', camera: { pos: [7, 3, 8], target: [0, 0, 0] }, backdrop: 'gray', details: [{ id: 'd1', text: 'brushed titanium hull' }, { id: 'd2', text: 'glowing blue ion thrusters' }, { id: 'd3', text: 'detailed panel lines' }],
  groups: [{ name: 'Hull', brief: 'main hull', covers: ['d1'] }, { name: 'Engines', brief: 'two thrusters', covers: ['d2'] }] };
const scripted = (log: string[]) => ({
  async json(system: string, user: string) {
    if (system.startsWith('You plan')) { log.push('plan'); return plan; }
    if (system.startsWith('You finish')) { log.push('finish'); return { steps: [{ title: 'Hull', caption: 'c', highlight: ['hull0_a'] }], quiz: [{ q: 'q', options: ['a', 'b'], answer: 0 }] }; }
    const hull = /Assembly to build: Hull/.test(user); const eng = /Assembly to build: Engines/.test(user);
    log.push(hull ? 'hull' : eng ? 'engines' : 'gap');
    if (hull) return { parts: [{ id: 'hull0_a', kind: 'sphere', size: [1], scale: [1, 0.3, 3], color: '#999999', mirror: 'x', pos: [0.2, 0, 0], covers: ['d1'] }] };
    if (eng) return { parts: [{ id: 'eng1_a', kind: 'cylinder', size: [0.3, 1], color: '#4cc8ff', glow: 1, pos: [1, 0, -3], covers: ['d2'] }] };
    return { parts: [{ id: 'det2_a', kind: 'box', size: [1, 0.01, 0.02], color: '#111111', covers: ['d3'] }] };
  },
});

test('build: plans, builds each group, fills gaps, then finishes; previews grow', async () => {
  const log: string[] = []; const ev: BuildEvent[] = [];
  const out = await buildScene(scripted(log), 'a sleek starship', { emit: (e) => ev.push(e) });
  assert.ok(out); assert.deepEqual(log, ['plan', 'hull', 'engines', 'gap', 'finish']);
  assert.ok(out!.details.every((d) => d.done), 'every requested detail is built');
  const counts = ev.filter((e): e is Extract<BuildEvent, { type: 'preview' }> => e.type === 'preview').map((e) => e.parts);
  assert.deepEqual(counts, [2, 3, 4]); // hull + its mirror, then engine, then the panel line
  assert.equal(out!.scene.backdrop, '#808080'); assert.equal(out!.scene.steps.length, 1); assert.equal(out!.scene.quiz.length, 1);
  assert.ok(ev.some((e) => e.type === 'stage' && e.pct === 100));
});

test('build: gives up cleanly when the model cannot plan', async () => {
  assert.equal(await buildScene({ json: async () => ({ nope: 1 }) }, 'x'), null);
});

test('build route streams progress then the scene', async () => {
  const app = express(); app.use(express.json()); app.use((req, _r, n) => { (req as any).user = { userId: 'u' }; n(); });
  app.use('/api/lab', createLabRouter({ ai: scripted([]), meter: { allow: async () => true, charge: () => {} }, search: { configured: false, find: async () => [] } }));
  const srv = app.listen(0); const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/lab`;
  const r = await fetch(`${base}/build`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ topic: 'sleek starship', search: true }) });
  const lines = (await r.text()).trim().split('\n').map((l) => JSON.parse(l)); srv.close();
  assert.equal(r.headers.get('content-type')?.startsWith('application/x-ndjson'), true);
  assert.equal(lines.at(-1).type, 'done'); assert.equal(lines.at(-1).search, 'not_configured'); assert.ok(lines.some((l) => l.type === 'preview'));
  assert.ok(lines.at(-1).scene.parts.length >= 4);
});
