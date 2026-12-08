import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { createLabRouter, cleanSources, type LabSearch } from '../server/routes/labRoutes.js';
import { BUILTIN_SCENES } from '../shared/labScenes.js';

const okMeter = { allow: async () => true, charge: () => {} };
async function boot(deps: Parameters<typeof createLabRouter>[0]) {
  const app = express(); app.use(express.json());
  app.use((req, _r, next) => { (req as any).user = { userId: 'u1' }; next(); });
  app.use('/api/lab', createLabRouter(deps));
  const srv = app.listen(0); const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/lab`;
  return { base, close: () => srv.close() };
}
const post = (base: string, body: unknown) => fetch(`${base}/scene`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, json: await r.json() as any }));

test('lab: returns a valid scene and sets sources itself', async () => {
  const search: LabSearch = { configured: true, find: async () => [{ title: 'Heart', url: 'https://example.org/h', snippet: 'x' }, { title: 'bad', url: 'http://insecure.test', snippet: 'y' }] };
  const evil = { ...BUILTIN_SCENES.heart, sources: [{ title: 'evil', url: 'https://evil.test' }] };
  const s = await boot({ ai: { json: async () => evil }, meter: okMeter, search });
  const r = await post(s.base, { topic: 'how the heart pumps', search: true }); s.close();
  assert.equal(r.status, 200); assert.equal(r.json.search, 'used');
  assert.deepEqual(r.json.scene.sources.map((x: any) => x.url), ['https://example.org/h']);
});

test('lab: retries once with the errors, then gives up honestly', async () => {
  let calls = 0;
  const s = await boot({ ai: { json: async () => { calls++; return { title: 'x' }; } }, meter: okMeter, search: { configured: false, find: async () => [] } });
  const r = await post(s.base, { topic: 'anything' }); s.close();
  assert.equal(r.status, 422); assert.equal(calls, 2);
});

test('lab: says when search is not configured and still answers', async () => {
  const s = await boot({ ai: { json: async () => BUILTIN_SCENES.solar }, meter: okMeter, search: { configured: false, find: async () => [] } });
  const r = await post(s.base, { topic: 'solar system', search: true }); s.close();
  assert.equal(r.status, 200); assert.equal(r.json.search, 'not_configured');
});

test('lab: photos must be ones the person uploaded', async () => {
  const sc: any = { ...BUILTIN_SCENES.house, background: { panorama: 'nope' }, parts: [...BUILTIN_SCENES.house.parts, { id: 'ph', label: 'p', kind: 'image', asset: 'other', size: [2, 1], pos: [0, 0, 0], rot: [0, 0, 0], color: '#ffffff', opacity: 1, layer: 'Photos', info: '' }] };
  const s = await boot({ ai: { json: async () => sc }, meter: okMeter, search: { configured: false, find: async () => [] } });
  const r = await post(s.base, { topic: 'house plan', assets: [{ id: 'mine', name: 'x' }] }); s.close();
  assert.equal(r.status, 200);
  assert.ok(!r.json.scene.parts.some((p: any) => p.kind === 'image')); assert.equal(r.json.scene.background, undefined);
});

test('lab: short topic, no credits, and cleanSources', async () => {
  const s = await boot({ ai: { json: async () => BUILTIN_SCENES.water }, meter: { allow: async (res) => { res.status(402).json({ error: 'credits' }); return false; }, charge: () => {} } });
  assert.equal((await post(s.base, { topic: 'a' })).status, 400);
  assert.equal((await post(s.base, { topic: 'water cycle' })).status, 402); s.close();
  assert.deepEqual(cleanSources([{ title: 'a', url: 'javascript:alert(1)' }, { title: 'b', url: 'https://u:p@x.test' }, { title: 'c<d>', url: 'https://ok.test/p' }]).map((x) => x.title), ['cd']);
});
