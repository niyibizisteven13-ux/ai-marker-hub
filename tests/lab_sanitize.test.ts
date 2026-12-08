import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeScene, colour } from '../shared/labSanitize.js';
import { parseScene } from '../shared/labScene.js';

const sloppy = {
  title: 'Sleek starship — brushed titanium and matte gray armour plating with glowing ion thrusters', topic: 'Spacecraft design for hard surface modelling study', backdrop: 'grey', turntable: 0.5,
  parts: [
    { id: 'hull body', kind: 'ellipsoid', size: [900, 1, 3], pos: [0, 0, 0], scale: [1, 0.3, 3], color: 'titanium', label: 'A very long label that goes well beyond the forty characters allowed' },
    { id: 'wing.R', kind: 'wedge', size: [3, 0.1, 2], pos: [1.5, 0, -1], rot: [0, 0.4, 9], color: '#444', mirror: 'x' },
    { id: 'thruster', kind: 'capsule', size: [0.3, 1], pos: [0.6, 0, -3], color: '4ce5d6', glow: 5, mirror: true },
    { id: 'pipe', kind: 'tube', color: 'red' },
    { id: 'photo', kind: 'image', color: '#fff' },
  ],
  tracks: [{ target: 'hull body', prop: 'scale', keys: [{ t: 0, v: 1 }, { t: 3, v: [1.05, 1, 1] }] }, { target: 'ghost', prop: 'pos', keys: [{ t: 0, v: [0, 0, 0] }] }],
  steps: [{ title: 'Hull', caption: 'x', highlight: ['hull body', 'nothing', 'wing.R_m'], camera: { pos: [5, 2, 5] } }],
  quiz: [{ q: 'Which?', options: ['a', 'b'], answer: 7, why: 'because' }],
};

test('sanitize: a sloppy scene is repaired, not rejected', () => {
  const r = parseScene(sanitizeScene(sloppy));
  assert.equal(r.ok, true); if (r.ok !== true) return;
  const ids = r.scene.parts.map((p) => p.id);
  assert.ok(ids.includes('hull_body') && ids.includes('wing_R') && ids.includes('wing_R_m') && ids.includes('thruster_m'));
  assert.ok(!ids.includes('photo'), 'an image with no uploaded photo is dropped');
  assert.equal(r.scene.parts.find((p) => p.id === 'pipe')!.kind, 'cylinder', 'a tube with no path becomes a cylinder');
  assert.equal(r.scene.parts[0].kind, 'sphere'); assert.ok(r.scene.parts[0].size![0] <= 200); assert.ok(r.scene.parts[0].label!.length <= 40);
  assert.equal(r.scene.backdrop, '#808080'); assert.equal(r.scene.turntable, 0.5);
  assert.equal(r.scene.tracks.length, 1); assert.deepEqual(r.scene.steps[0].highlight, ['hull_body', 'wing_R_m']);
  assert.equal(r.scene.quiz[0].answer, 1);
});

test('sanitize: mirror flips position and keeps symmetry', () => {
  const r = parseScene(sanitizeScene(sloppy)); if (r.ok !== true) throw new Error('bad');
  const a = r.scene.parts.find((p) => p.id === 'wing_R')!, b = r.scene.parts.find((p) => p.id === 'wing_R_m')!;
  assert.equal(b.pos![0], -a.pos![0]); assert.equal(b.pos![2], a.pos![2]); assert.equal(b.label, undefined);
});

test('sanitize: hostile and odd input stays safe', () => {
  assert.equal(sanitizeScene(null), null);
  const r = parseScene(sanitizeScene({ title: '<img src=x onerror=alert(1)>', parts: Array.from({ length: 400 }, (_, i) => ({ id: `p${i}`, kind: 'box', color: 'nonsense' })), flows: [{ path: [[0, 0, 0]] }] }));
  assert.equal(r.ok, true); if (r.ok !== true) return;
  assert.equal(r.scene.parts.length, 150); assert.equal(r.scene.flows.length, 0); assert.equal(r.scene.parts[0].color, '#9aa0a8');
  assert.equal(colour('#abc'), '#aabbcc'); assert.equal(colour('javascript:1'), '#9aa0a8');
});

test('sanitize: a designed stage is kept and cleaned', () => {
  const r = parseScene(sanitizeScene({ title: 'x', parts: [{ id: 'a', kind: 'sphere', color: '#fff' }], stage: { sky: 'blue', horizon: '#fff', ground: 'green', light: 'golden', fog: 4 } }));
  assert.equal(r.ok, true); if (r.ok !== true) return;
  assert.deepEqual(r.scene.stage, { top: '#4a7de0', bottom: '#ffffff', floor: '#3fa66a', light: 'neutral', fog: 1 });
});
