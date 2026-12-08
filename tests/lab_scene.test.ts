import test from 'node:test';
import assert from 'node:assert/strict';
import { cycleTime, flowPosition, layersOf, motionAt, parseScene, pathLength, pointOnPath, sampleTrack, stepAt, totalStorySeconds } from '../shared/labScene.ts';
import { BUILTIN_LIST, BUILTIN_SCENES } from '../shared/labScenes.ts';

const part = (over: object = {}) => ({ id: 'a', kind: 'sphere', size: [1], color: '#ff0000', ...over });
const scene = (over: object = {}) => ({ title: 'T', parts: [part()], ...over });

test('every built-in scene is valid and needed no repairs', () => {
  assert.deepEqual(BUILTIN_LIST.map((s) => s.topic).sort(), ['Architecture', 'Astronomy', 'Biology', 'Biology', 'Chemistry', 'Design']);
  for (const [name, s] of Object.entries(BUILTIN_SCENES)) {
    assert.ok(s.parts.length >= 6, name); assert.ok(s.steps.length >= 3, `${name} has a narrated story`); assert.ok(s.quiz.length >= 1, `${name} has a quiz`);
    assert.equal(new Set(s.parts.map((p) => p.id)).size, s.parts.length, `${name}: unique ids`);
    const steps = totalStorySeconds(s); assert.ok(steps >= 20 && steps <= 120, `${name}: story length ${steps}s`);
  }
});

test('the heart: blood flow lines up with the muscle contractions, and the layers are there', () => {
  const h = BUILTIN_SCENES.heart;
  assert.deepEqual(layersOf(h), ['Muscle', 'Vessels', 'Valves', 'Blood']);
  assert.deepEqual(h.hiddenLayers, ['Valves']);
  const squeeze = h.tracks.find((t) => t.target === 'lv' && t.prop === 'scale')!;
  const [from, to] = [Math.min(...squeeze.keys.filter((k) => (k.v as number[])[1] < 1).map((k) => k.t)), Math.max(...squeeze.keys.filter((k) => (k.v as number[])[1] < 1).map((k) => k.t))];
  const toAorta = h.flows.find((f) => f.id === 'f_lv_ao')!;
  assert.ok(toAorta.when![0] >= from - 0.6 && toAorta.when![0] <= from + 0.2, 'blood leaves the left ventricle as it starts to squeeze');
  assert.ok(toAorta.when![1] >= to - 0.2, 'and keeps going until it relaxes');
  const atria = h.tracks.find((t) => t.target === 'ra')!; assert.ok(Math.max(...atria.keys.map((k) => k.t).filter((t) => t < 2)) <= 1, 'the atria squeeze before the ventricles');
  for (const st of h.steps) for (const id of st.highlight ?? []) assert.ok(h.parts.some((p) => p.id === id), `step "${st.title}" highlights a real part`);
});

test('tracks: smooth between keys, repeat every cycle, colours blend, unsorted keys are fine', () => {
  const t = { target: 'a', prop: 'scale' as const, keys: [{ t: 4, v: [2, 2, 2] }, { t: 0, v: [1, 1, 1] }] };
  assert.deepEqual(sampleTrack(t, 0, 4), [1, 1, 1]); assert.deepEqual(sampleTrack(t, 2, 8), [1.5, 1.5, 1.5]);
  assert.deepEqual(sampleTrack(t, 10, 8), sampleTrack(t, 2, 8), 'repeats every cycle');
  assert.deepEqual(sampleTrack(t, 6, 8), [2, 2, 2], 'after the last key it holds the last value');
  const c = { target: 'a', prop: 'color' as const, keys: [{ t: 0, v: '#000000' }, { t: 2, v: '#ffffff' }] };
  assert.equal(sampleTrack(c, 1, 4), '#808080'); assert.equal(sampleTrack(c, 3, 4), '#ffffff');
  assert.deepEqual(sampleTrack({ target: 'a', prop: 'opacity', keys: [{ t: 1, v: [0.4] }] }, 0.2, 5), [0.4], 'one key is a constant');
});

test('cycle time follows the running clock, or loops inside a step\'s window', () => {
  const s = BUILTIN_SCENES.heart;
  assert.equal(cycleTime(s, undefined, 7.5, 0), 1.5);
  const win = { title: 'x', caption: '', seconds: 8, window: [1, 2.5] as [number, number] };
  assert.equal(cycleTime(s, win, 99, 0), 1); assert.equal(cycleTime(s, win, 99, 1.2), 2.2); assert.equal(cycleTime(s, win, 99, 1.5), 1, 'wraps back to the start of the window');
});

test('flows: continuous ones wrap round the path; timed ones appear only in their window and travel from start to end', () => {
  const f = { id: 'f', path: [[0, 0, 0], [4, 0, 0]] as [number, number, number][], color: '#ffffff', count: 4, speed: 1, size: 0.1, layer: 'x' };
  const u = flowPosition(f, 0, 2, pathLength(f.path))!; assert.ok(u >= 0 && u < 1);
  assert.ok(flowPosition(f, 1, 0, 4)! > flowPosition(f, 0, 0, 4)!, 'particles are spread along the path');
  const timed = { ...f, when: [1, 3] as [number, number] };
  assert.equal(flowPosition(timed, 0, 0.5, 4), null); assert.equal(flowPosition(timed, 0, 3.5, 4), null);
  assert.equal(flowPosition(timed, 0, 1, 4), 0); assert.ok(flowPosition(timed, 0, 2, 4)! > flowPosition(timed, 0, 1.5, 4)!);
  assert.equal(flowPosition(timed, 0, 2.5, 4), null, 'the first particle has arrived and is gone');
  assert.deepEqual(pointOnPath(f.path, 0), [0, 0, 0]); assert.deepEqual(pointOnPath(f.path, 0.5), [2, 0, 0]); assert.deepEqual(pointOnPath(f.path, 2), [4, 0, 0]);
});

test('orbits stay at their radius, and spin is an angle', () => {
  const m = { target: 'a', kind: 'orbit' as const, axis: 'y' as const, period: 10, radius: 5, center: [1, 0, 0] as [number, number, number] };
  for (const t of [0, 2.5, 7]) { const p = motionAt(m, t).pos!; assert.ok(Math.abs(Math.hypot(p[0] - 1, p[2]) - 5) < 1e-9); }
  assert.ok(Math.abs(motionAt({ ...m, kind: 'spin' }, 5).spin! - Math.PI) < 1e-9);
});

test('the story: which step is playing, and for how long', () => {
  const s = BUILTIN_SCENES.house; const first = s.steps[0].seconds;
  assert.deepEqual(stepAt(s, 0), { index: 0, within: 0 }); assert.equal(stepAt(s, first + 0.5)!.index, 1);
  assert.equal(stepAt(s, 9999)!.index, s.steps.length - 1);
});

test('a scene from the AI is checked: bad numbers, colours, duplicates and missing paths are refused with reasons', () => {
  assert.equal(parseScene(scene()).ok, true);
  for (const bad of [scene({ parts: [part({ color: 'red' })] }), scene({ parts: [part({ pos: [1, 2, 9999] })] }), scene({ parts: [part(), part()] }),
    scene({ parts: [part({ kind: 'tube' })] }), scene({ parts: [] }), scene({ parts: Array.from({ length: 151 }, (_, i) => part({ id: `p${i}` })) }), { title: 5 }, null, 'text']) {
    const r = parseScene(bad); assert.equal(r.ok, false); assert.ok(!r.ok && r.errors.length > 0);
  }
});

test('small slips are repaired and reported, not fatal', () => {
  const r = parseScene(scene({ tracks: [{ target: 'nope', prop: 'scale', keys: [{ t: 0, v: [1, 1, 1] }] }, { target: 'a', prop: 'scale', keys: [{ t: 0, v: [1, 1, 1] }] }, { target: 'a', prop: 'opacity', keys: [{ t: 0, v: [1, 2, 3] }] }],
    steps: [{ title: 's', caption: 'c', highlight: ['a', 'ghost'] }], quiz: [{ q: 'q', options: ['a', 'b'], answer: 4 }], hiddenLayers: ['ghostlayer'] }));
  assert.ok(r.ok); if (!r.ok) return;
  assert.equal(r.scene.tracks.length, 1, 'a track for a missing part and a malformed track are dropped');
  assert.deepEqual(r.scene.steps[0].highlight, ['a']); assert.equal(r.scene.quiz[0].answer, 0); assert.deepEqual(r.scene.hiddenLayers, []);
  assert.equal(r.warnings.length, 2);
});

test('text stays text: markup or script in labels is kept as plain strings for the renderer to show safely', () => {
  const r = parseScene(scene({ parts: [part({ label: '<img src=x onerror=alert(1)>', info: '<script>x</script>' })] }));
  assert.ok(r.ok); if (r.ok) assert.equal(r.scene.parts[0].label, '<img src=x onerror=alert(1)>', 'unchanged; it is only ever put into the page as text');
  assert.equal(parseScene(scene({ parts: [part({ label: 'x'.repeat(41) })] })).ok, false, 'but it is length-limited');
  const extra = parseScene(scene({ parts: [{ ...part(), onclick: 'alert(1)', __proto__: { polluted: true } }], evil: 'code' }));
  assert.ok(extra.ok); if (extra.ok) assert.equal((extra.scene as any).evil, undefined, 'unknown fields are dropped');
});
