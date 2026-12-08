import { z } from 'zod';

/**
 * The 3D Lab's scene format. A scene is DATA, never code: shapes, colours, labels, animation tracks, flowing particles and a
 * narrated sequence of steps. The AI writes one of these for any topic, the server checks it against this schema (every number
 * is bounded, every id and colour is validated, no text becomes markup), and the browser draws it. A scene can therefore never
 * run anything: the worst a bad one can do is look wrong.
 *
 * Animation is a pure function of time (`sceneAt`), so scrubbing, slow motion and video export all see exactly the same picture.
 */

export type Vec3 = [number, number, number];
const n = (min: number, max: number) => z.number().min(min).max(max);
const vec3 = z.tuple([n(-200, 200), n(-200, 200), n(-200, 200)]) as unknown as z.ZodType<Vec3>;
const pair = z.tuple([n(0, 600), n(0, 600)]) as unknown as z.ZodType<[number, number]>;
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const ident = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
const txt = (max: number) => z.string().max(max);

export const PartSchema = z.object({
  id: ident,
  kind: z.enum(['sphere', 'box', 'cylinder', 'cone', 'torus', 'tube', 'plane', 'image']),
  /** An 'image' part shows a REAL photograph the teacher uploaded, by id. Scenes never carry web addresses, so a scene cannot reach out to anywhere. */
  asset: ident.optional(),
  /** sphere [radius] · box [w,h,d] · cylinder [radius,height] · cone [radius,height] · torus [radius,tube] · plane or image [w,h]. Tubes use `path` and `radius`. */
  size: z.array(n(0.001, 200)).max(3).optional(),
  path: z.array(vec3).min(2).max(24).optional(),
  radius: n(0.005, 10).optional(),
  pos: vec3.optional(),
  rot: (z.tuple([n(-7, 7), n(-7, 7), n(-7, 7)]) as unknown as z.ZodType<Vec3>).optional(),
  scale: (z.tuple([n(0.01, 50), n(0.01, 50), n(0.01, 50)]) as unknown as z.ZodType<Vec3>).optional(),
  color: hex,
  opacity: n(0.05, 1).optional(),
  glow: n(0, 1).optional(),
  /** Surface: metal 0 to 1 (1 = bare metal), rough 0 to 1 (0 = mirror, 1 = matte). */
  metal: n(0, 1).optional(),
  rough: n(0, 1).optional(),
  layer: txt(30).default('main'),
  label: txt(40).optional(),
  info: txt(300).optional(),
});
export type Part = z.infer<typeof PartSchema>;

/** A track changes ONE property of ONE part over the loop. scale / pos / rot are RELATIVE to the part's own value (1 and 0 mean "unchanged"). */
export const TrackSchema = z.object({
  target: ident,
  prop: z.enum(['scale', 'pos', 'rot', 'opacity', 'color']),
  keys: z.array(z.object({ t: n(0, 600), v: z.union([z.array(n(-200, 200)).min(1).max(3), hex]) })).min(1).max(40),
});
export type Track = z.infer<typeof TrackSchema>;

/** Constant motion: a part turning on its own axis, or travelling round a centre (planets, electrons). */
export const MotionSchema = z.object({
  target: ident,
  kind: z.enum(['spin', 'orbit']),
  axis: z.enum(['x', 'y', 'z']).default('y'),
  period: n(0.5, 3600),
  center: vec3.optional(),
  radius: n(0, 200).optional(),
  phase: n(0, 7).optional(),
});
export type Motion = z.infer<typeof MotionSchema>;

/** Little moving dots along a path (blood, current, water, air). With `when` they only move during that part of the loop. */
export const FlowSchema = z.object({
  id: ident,
  path: z.array(vec3).min(2).max(24),
  color: hex,
  count: z.number().int().min(1).max(60).default(10),
  speed: n(0.02, 20).default(1),
  size: n(0.01, 1).default(0.07),
  layer: txt(30).default('main'),
  when: pair.optional(),
});
export type Flow = z.infer<typeof FlowSchema>;

export const StepSchema = z.object({
  title: txt(60),
  caption: txt(420),
  /** What is read aloud for this step; the caption is used when this is left out. */
  narration: txt(700).optional(),
  seconds: n(2, 60).default(6),
  /** While this step plays, the animation loops inside this part of the cycle (slow focus on one phase). */
  window: pair.optional(),
  camera: z.object({ pos: vec3, target: vec3 }).optional(),
  highlight: z.array(ident).max(12).optional(),
  /** Layers shown during this step; leave out to keep the current ones. */
  layers: z.array(txt(30)).max(12).optional(),
});
export type Step = z.infer<typeof StepSchema>;

export const QuizSchema = z.object({ q: txt(200), options: z.array(txt(80)).min(2).max(5), answer: z.number().int().min(0).max(4), explain: txt(300).default('') });
export type Quiz = z.infer<typeof QuizSchema>;

export const SceneSchema = z.object({
  title: txt(80),
  topic: txt(60).default(''),
  /** Length in seconds of one animation cycle (tracks and flows repeat every cycle). */
  duration: n(1, 600).default(6),
  camera: z.object({ pos: vec3, target: vec3 }).default({ pos: [0, 0.5, 6], target: [0, 0, 0] }),
  /** Layers hidden when the scene opens. */
  hiddenLayers: z.array(txt(30)).max(12).default([]),
  /** A designed setting behind the subject: sky/backdrop gradient, a ground that fades into fog, a soft contact shadow and the light's mood. */
  stage: z.object({ top: hex, bottom: hex, floor: hex.optional(), light: z.enum(['warm', 'cool', 'neutral']).default('neutral'), fog: n(0, 1).default(0.5) }).optional(),
  /** A solid backdrop colour behind the scene (for product-style views). */
  backdrop: hex.optional(),
  /** Slow automatic turning of the view, 0 = off. Good for showing an object from every side. */
  turntable: n(0, 3).default(0),
  /** A real 360° photograph (by uploaded id) that surrounds the scene, so it can be explored in VR. */
  background: z.object({ panorama: ident }).optional(),
  /** Where the facts came from, set by the server after a web search (never by the model). */
  sources: z.array(z.object({ title: txt(140), url: z.string().url().regex(/^https:\/\//).max(400) })).max(8).default([]),
  parts: z.array(PartSchema).min(1).max(150),
  tracks: z.array(TrackSchema).max(80).default([]),
  motions: z.array(MotionSchema).max(40).default([]),
  flows: z.array(FlowSchema).max(12).default([]),
  steps: z.array(StepSchema).max(20).default([]),
  quiz: z.array(QuizSchema).max(6).default([]),
});
export type Scene = z.infer<typeof SceneSchema>;

export interface ParsedScene { ok: true; scene: Scene; warnings: string[] }
export interface BadScene { ok: false; errors: string[] }

/**
 * Checks a scene from any source (the AI, a saved file) and tidies it. Hard problems (wrong types, out-of-range numbers, too many parts)
 * reject it with a short list of reasons; soft ones (a track or highlight naming a part that does not exist, a quiz answer out of range)
 * are repaired and reported, so one slip does not throw away an otherwise good scene.
 */
export function parseScene(raw: unknown): ParsedScene | BadScene {
  const r = SceneSchema.safeParse(raw);
  if (!r.success) return { ok: false, errors: r.error.issues.slice(0, 8).map((i) => `${i.path.join('.') || 'scene'}: ${i.message}`) };
  const scene = r.data; const warnings: string[] = [];
  const ids = new Set<string>(); const dupes = new Set<string>();
  for (const p of scene.parts) { if (ids.has(p.id)) dupes.add(p.id); ids.add(p.id); }
  if (dupes.size) return { ok: false, errors: [`parts: duplicate ids ${[...dupes].slice(0, 5).join(', ')}`] };
  for (const p of scene.parts) {
    if (p.kind === 'tube' && !p.path) return { ok: false, errors: [`part ${p.id}: a tube needs a path`] };
    if (p.kind === 'image' && !p.asset) return { ok: false, errors: [`part ${p.id}: an image needs the id of an uploaded photo`] };
    if (p.kind !== 'tube' && p.kind !== 'plane' && p.kind !== 'image' && !p.size?.length) p.size = defaultSize(p.kind);
    if ((p.kind === 'image' || p.kind === 'plane') && !p.size?.length) p.size = [2, 1.5];
  }
  const before = scene.tracks.length;
  scene.tracks = scene.tracks.filter((t) => ids.has(t.target) && trackValid(t));
  scene.motions = scene.motions.filter((m) => ids.has(m.target));
  if (scene.tracks.length < before) warnings.push(`${before - scene.tracks.length} animation track(s) pointed at missing parts and were dropped`);
  for (const s of scene.steps) if (s.highlight) s.highlight = s.highlight.filter((h) => ids.has(h));
  for (const q of scene.quiz) if (q.answer >= q.options.length) { q.answer = 0; warnings.push('a quiz answer was out of range'); }
  for (const f of scene.flows) if (f.when && f.when[1] <= f.when[0]) delete f.when;
  for (const s of scene.steps) if (s.window && s.window[1] <= s.window[0]) delete s.window;
  const names = new Set(scene.parts.map((p) => p.layer));
  scene.hiddenLayers = scene.hiddenLayers.filter((l) => names.has(l));
  return { ok: true, scene, warnings };
}

const defaultSize = (k: Part['kind']): number[] => (k === 'sphere' ? [1] : k === 'box' ? [1, 1, 1] : k === 'torus' ? [1, 0.15] : [0.5, 1]);
const trackValid = (t: Track) => t.keys.every((k) => (t.prop === 'color' ? typeof k.v === 'string' : Array.isArray(k.v) && k.v.length === (t.prop === 'opacity' ? 1 : 3)));

/** All the layer names in a scene, in the order they first appear. */
export const layersOf = (s: Scene): string[] => [...new Set(s.parts.concat().map((p) => p.layer).concat(s.flows.map((f) => f.layer)))];

/* ------------------------------------------------------------------ animation maths (pure) */

const smooth = (x: number) => x * x * (3 - 2 * x);
const lerp = (a: number, b: number, x: number) => a + (b - a) * x;
const rgb = (h: string): Vec3 => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const toHex = (c: Vec3) => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;

/** The value of a track at cycle time `t` (seconds). Smooth between keys, repeating every `duration`. */
export function sampleTrack(track: Track, t: number, duration: number): number[] | string {
  const keys = [...track.keys].sort((a, b) => a.t - b.t);
  const time = duration > 0 ? ((t % duration) + duration) % duration : 0;
  if (time <= keys[0].t) return keys[0].v;
  const last = keys[keys.length - 1];
  if (time >= last.t) return last.v;
  let i = 0; while (i < keys.length - 2 && time > keys[i + 1].t) i++;
  const a = keys[i], b = keys[i + 1];
  const x = smooth((time - a.t) / Math.max(1e-6, b.t - a.t));
  if (typeof a.v === 'string' && typeof b.v === 'string') { const ca = rgb(a.v), cb = rgb(b.v); return toHex([lerp(ca[0], cb[0], x), lerp(ca[1], cb[1], x), lerp(ca[2], cb[2], x)]); }
  const av = a.v, bv = b.v;
  if (Array.isArray(av) && Array.isArray(bv)) return av.map((v, k) => lerp(v, bv[k] ?? v, x));
  return a.v;
}

/** The cycle time to show: inside the step's window when it has one, otherwise the running clock. */
export function cycleTime(scene: Scene, step: Step | undefined, clock: number, stepElapsed: number): number {
  if (step?.window && step.window[1] > step.window[0]) { const [a, b] = step.window; return a + (((stepElapsed % (b - a)) + (b - a)) % (b - a)); }
  return ((clock % scene.duration) + scene.duration) % scene.duration;
}

/** Where a flow's particle `index` is along its path (0..1), or null when it is not shown at this moment. */
export function flowPosition(flow: Flow, index: number, t: number, pathLength: number): number | null {
  const count = flow.count;
  if (flow.when) {
    const [a, b] = flow.when;
    if (t < a || t > b) return null;
    const spread = 0.6, p = ((t - a) / (b - a)) * (1 + spread) - (index / count) * spread;
    return p < 0 || p > 1 ? null : p;
  }
  const u = (t * flow.speed) / Math.max(0.05, pathLength) + index / count;
  return u - Math.floor(u);
}

export const pathLength = (path: Vec3[]): number => path.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - path[i][0], p[1] - path[i][1], p[2] - path[i][2]), 0);

/** The point at fraction u (0..1) along a polyline. */
export function pointOnPath(path: Vec3[], u: number): Vec3 {
  const total = pathLength(path); let want = Math.max(0, Math.min(1, u)) * total;
  for (let i = 1; i < path.length; i++) {
    const seg = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1], path[i][2] - path[i - 1][2]);
    if (want <= seg || i === path.length - 1) { const x = seg > 0 ? Math.min(1, want / seg) : 0; return [lerp(path[i - 1][0], path[i][0], x), lerp(path[i - 1][1], path[i][1], x), lerp(path[i - 1][2], path[i][2], x)]; }
    want -= seg;
  }
  return path[path.length - 1];
}

/** Position of an orbiting or spinning part at time `t` (seconds on the running clock). */
export function motionAt(m: Motion, t: number): { pos?: Vec3; spin?: number } {
  const angle = (t / m.period) * Math.PI * 2 + (m.phase ?? 0);
  if (m.kind === 'spin') return { spin: angle };
  const c = m.center ?? [0, 0, 0], r = m.radius ?? 1;
  const cos = Math.cos(angle) * r, sin = Math.sin(angle) * r;
  return { pos: m.axis === 'y' ? [c[0] + cos, c[1], c[2] + sin] : m.axis === 'x' ? [c[0], c[1] + cos, c[2] + sin] : [c[0] + cos, c[1] + sin, c[2]] };
}

export const totalStorySeconds = (s: Scene): number => s.steps.reduce((sum, st) => sum + st.seconds, 0);

/** Which step is playing after `elapsed` seconds of the story, and how long it has been on. */
export function stepAt(s: Scene, elapsed: number): { index: number; within: number } | null {
  if (!s.steps.length) return null;
  let left = Math.max(0, elapsed);
  for (let i = 0; i < s.steps.length; i++) { if (left < s.steps[i].seconds) return { index: i, within: left }; left -= s.steps[i].seconds; }
  return { index: s.steps.length - 1, within: s.steps[s.steps.length - 1].seconds };
}
