/**
 * Models write scenes loosely: ids with spaces, "#abc" colours, a size of 250, a label of 60 letters, a shape called "capsule".
 * Rejecting those throws away good work, so this tidies a raw scene BEFORE it is checked: names are made safe, numbers are clamped,
 * text is shortened, shapes are mapped to the nearest one we draw, and `mirror` builds the other half of a symmetric object.
 * It only ever makes values safer; parseScene still validates everything afterwards.
 */
const KIND: Record<string, string> = { capsule: 'cylinder', ellipsoid: 'sphere', spheroid: 'sphere', ball: 'sphere', cube: 'box', cuboid: 'box', block: 'box', wedge: 'box', prism: 'box', slab: 'box', pyramid: 'cone', disk: 'cylinder', disc: 'cylinder', tube_: 'tube', ring: 'torus', donut: 'torus', rectangle: 'plane', quad: 'plane', pipe: 'tube', cable: 'tube', hemisphere: 'sphere' };
const KINDS = new Set(['sphere', 'box', 'cylinder', 'cone', 'torus', 'tube', 'plane', 'image']);
const NAMED: Record<string, string> = { white: '#ffffff', black: '#111111', gray: '#808080', grey: '#808080', red: '#d94b4b', green: '#3fa66a', blue: '#4a7de0', yellow: '#e8c547', orange: '#e8893a', purple: '#8a5cd6', pink: '#e87aa6', brown: '#8a5a3a', cyan: '#4ce5d6', teal: '#2aa198', silver: '#b8bec6', gold: '#d4af37', titanium: '#9aa0a8' };

const num = (v: unknown, lo: number, hi: number, d: number) => { const x = typeof v === 'string' ? parseFloat(v) : v; return typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f]/g, '').slice(0, max) : undefined);
function vec(v: unknown, lim: number, d?: number[]): number[] | undefined {
  if (!Array.isArray(v)) return d; const a = v.slice(0, 3).map((x) => num(x, -lim, lim, 0)); while (a.length < 3) a.push(0); return a;
}
export function colour(v: unknown, d = '#9aa0a8'): string {
  if (typeof v !== 'string') return d; const s = v.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  if (/^[0-9a-f]{6}$/.test(s)) return `#${s}`;
  return NAMED[s] ?? d;
}

export function makeIds() {
  const map = new Map<string, string>(); const used = new Set<string>();
  const clean = (raw: unknown, fallback: string) => {
    const base = (typeof raw === 'string' || typeof raw === 'number' ? String(raw) : fallback).trim().replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 36) || fallback;
    return base;
  };
  return {
    /** Registers a part id (made safe and unique) and remembers what it was called before. */
    add(raw: unknown, fallback: string) { let id = clean(raw, fallback), k = 2; const orig = String(raw ?? ''); while (used.has(id)) id = `${clean(raw, fallback).slice(0, 34)}${k++}`; used.add(id); if (!map.has(orig)) map.set(orig, id); return id; },
    ref(raw: unknown) { const s = String(raw ?? ''); return map.get(s) ?? (used.has(clean(raw, '')) ? clean(raw, '') : undefined); },
    has: (id: string) => used.has(id),
  };
}

type Obj = Record<string, any>;
function mirrorPart(p: Obj, axis: 'x' | 'y' | 'z', id: string): Obj {
  const i = { x: 0, y: 1, z: 2 }[axis]; const m: Obj = { ...p, id, label: undefined };
  const flip = (a?: number[]) => a && a.map((x, k) => (k === i ? -x : x));
  m.pos = flip(p.pos) ?? undefined;
  if (p.path) m.path = p.path.map((q: number[]) => flip(q));
  if (p.rot) m.rot = p.rot.map((x: number, k: number) => (k === i ? x : -x));
  return m;
}

export function sanitizeScene(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const r = raw as Obj; const ids = makeIds();
  const out: Obj = { title: str(r.title, 80) || 'Untitled scene', topic: str(r.topic ?? r.subject, 60) ?? '', duration: num(r.duration, 1, 600, 6), hiddenLayers: [] as string[], sources: [] };
  if (r.stage && typeof r.stage === 'object') { const g = r.stage; out.stage = { top: colour(g.top ?? g.sky, '#cfe3f4'), bottom: colour(g.bottom ?? g.horizon, '#f4efe6'), floor: g.floor === undefined && g.ground === undefined ? undefined : colour(g.floor ?? g.ground, '#8a9a78'), light: ['warm', 'cool', 'neutral'].includes(g.light) ? g.light : 'neutral', fog: num(g.fog, 0, 1, 0.5) }; }
  if (r.backdrop) out.backdrop = colour(r.backdrop, '#6b6f75');
  if (r.turntable !== undefined) out.turntable = num(r.turntable, 0, 3, 0);
  else if (r.turntable === undefined && typeof r.autoRotate === 'boolean') out.turntable = r.autoRotate ? 1 : 0;
  if (r.camera && typeof r.camera === 'object') out.camera = { pos: vec(r.camera.pos, 200, [0, 0.5, 6]), target: vec(r.camera.target, 200, [0, 0, 0]) };

  const parts: Obj[] = [];
  for (const [ix, p] of (Array.isArray(r.parts) ? r.parts : []).entries()) {
    if (!p || typeof p !== 'object') continue;
    let kind = String(p.kind ?? p.type ?? p.shape ?? 'box').toLowerCase(); kind = KINDS.has(kind) ? kind : KIND[kind] ?? 'box';
    let path = Array.isArray(p.path) ? p.path.slice(0, 24).map((q: unknown) => vec(q, 200)).filter(Boolean) : undefined;
    if (path && path.length < 2) path = undefined;
    if (kind === 'tube' && !path) kind = 'cylinder';
    if (kind === 'image' && !p.asset) continue;
    const id = ids.add(p.id ?? p.name, `part${ix + 1}`);
    const size = Array.isArray(p.size) ? p.size.slice(0, 3).map((x: unknown) => num(x, 0.001, 200, 1)) : undefined;
    const q: Obj = { id, kind, color: colour(p.color), layer: str(p.layer, 30) || 'main', label: str(p.label, 40), info: str(p.info ?? p.description, 300) };
    if (kind === 'image') q.asset = String(p.asset).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
    if (size?.length) q.size = size;
    if (path && kind === 'tube') { q.path = path; q.radius = num(p.radius, 0.005, 10, 0.1); }
    q.pos = vec(p.pos ?? p.position, 200); q.rot = vec(p.rot ?? p.rotation, 7); q.scale = p.scale === undefined ? undefined : Array.isArray(p.scale) ? vec(p.scale, 50)!.map((x) => num(x, 0.01, 50, 1)) : [num(p.scale, 0.01, 50, 1), num(p.scale, 0.01, 50, 1), num(p.scale, 0.01, 50, 1)];
    if (p.opacity !== undefined) q.opacity = num(p.opacity, 0.05, 1, 1);
    if (p.glow !== undefined) q.glow = num(p.glow, 0, 1, 0);
    if (p.metal !== undefined) q.metal = num(p.metal, 0, 1, 0);
    if (p.rough !== undefined) q.rough = num(p.rough, 0, 1, 0.4);
    parts.push(q);
    const ax = typeof p.mirror === 'string' ? p.mirror.toLowerCase() : p.mirror === true ? 'x' : '';
    if (ax === 'x' || ax === 'y' || ax === 'z') parts.push(mirrorPart(q, ax, ids.add(`${id}_m`, `${id}_m`)));
  }
  out.parts = parts.slice(0, 150);
  const known = new Set<string>(out.parts.map((p: Obj) => p.id));

  out.tracks = (Array.isArray(r.tracks) ? r.tracks : []).slice(0, 80).flatMap((t: Obj) => {
    const target = ids.ref(t?.target); const prop = String(t?.prop ?? '');
    if (!target || !known.has(target) || !['scale', 'pos', 'rot', 'opacity', 'color'].includes(prop) || !Array.isArray(t.keys)) return [];
    const keys = t.keys.slice(0, 40).flatMap((k: Obj): Obj[] => {
      if (!k || typeof k !== 'object') return [];
      const tt = num(k.t, 0, 600, 0);
      if (prop === 'color') return [{ t: tt, v: colour(k.v, '#ffffff') }];
      const v = Array.isArray(k.v) ? k.v : [k.v]; const vv = prop === 'opacity' ? [num(v[0], 0, 1, 1)] : prop === 'scale' ? (v.length === 1 ? [v[0], v[0], v[0]] : v).slice(0, 3).map((x: unknown) => num(x, -200, 200, 1)) : vec(v, 200)!;
      return vv.length === (prop === 'opacity' ? 1 : 3) ? [{ t: tt, v: vv }] : [];
    });
    return keys.length ? [{ target, prop, keys }] : [];
  });
  out.motions = (Array.isArray(r.motions) ? r.motions : []).slice(0, 40).flatMap((m: Obj) => {
    const target = ids.ref(m?.target); if (!target || !known.has(target)) return [];
    const kind = m.kind === 'orbit' ? 'orbit' : 'spin';
    return [{ target, kind, axis: ['x', 'y', 'z'].includes(m.axis) ? m.axis : 'y', period: num(m.period, 0.5, 3600, 10), center: m.center ? vec(m.center, 200) : undefined, radius: m.radius === undefined ? undefined : num(m.radius, 0, 200, 1), phase: m.phase === undefined ? undefined : num(m.phase, 0, 7, 0) }];
  });
  out.flows = (Array.isArray(r.flows) ? r.flows : []).slice(0, 12).flatMap((f: Obj, i: number) => {
    const path = Array.isArray(f?.path) ? f.path.slice(0, 24).map((q: unknown) => vec(q, 200)).filter(Boolean) : []; if (path.length < 2) return [];
    const when = Array.isArray(f.when) && f.when.length === 2 ? [num(f.when[0], 0, 600, 0), num(f.when[1], 0, 600, 0)] : undefined;
    return [{ id: ids.add(f.id, `flow${i + 1}`).slice(0, 40), path, color: colour(f.color, '#4ce5d6'), count: Math.round(num(f.count, 1, 60, 10)), speed: num(f.speed, 0.02, 20, 1), size: num(f.size, 0.01, 1, 0.07), layer: str(f.layer, 30) || 'main', when }];
  });
  out.steps = (Array.isArray(r.steps) ? r.steps : []).slice(0, 20).flatMap((s: Obj) => {
    if (!s || typeof s !== 'object') return [];
    const hl = (Array.isArray(s.highlight) ? s.highlight : []).map((h: unknown) => ids.ref(h)).filter((h: string | undefined): h is string => !!h && known.has(h)).slice(0, 12);
    const cam = s.camera && typeof s.camera === 'object' && s.camera.pos ? { pos: vec(s.camera.pos, 200, [0, 0.5, 6]), target: vec(s.camera.target, 200, [0, 0, 0]) } : undefined;
    const win = Array.isArray(s.window) && s.window.length === 2 ? [num(s.window[0], 0, 600, 0), num(s.window[1], 0, 600, 0)] : undefined;
    return [{ title: str(s.title, 60) || 'Step', caption: str(s.caption, 420) ?? '', narration: str(s.narration, 700), seconds: num(s.seconds, 2, 60, 6), window: win, camera: cam, highlight: hl.length ? hl : undefined, layers: Array.isArray(s.layers) ? s.layers.slice(0, 12).map((l: unknown) => str(l, 30)).filter(Boolean) : undefined }];
  });
  out.quiz = (Array.isArray(r.quiz) ? r.quiz : []).slice(0, 6).flatMap((q: Obj) => {
    const options = (Array.isArray(q?.options) ? q.options : []).slice(0, 5).map((o: unknown) => str(String(o), 80)).filter(Boolean);
    if (!q?.q || options.length < 2) return [];
    return [{ q: str(q.q, 200), options, answer: Math.min(options.length - 1, Math.max(0, Math.round(num(q.answer, 0, 4, 0)))), explain: str(q.explain ?? q.why, 300) ?? '' }];
  });
  if (Array.isArray(r.hiddenLayers)) out.hiddenLayers = r.hiddenLayers.slice(0, 12).map((l: unknown) => str(l, 30)).filter(Boolean);
  if (r.background?.panorama) out.background = { panorama: String(r.background.panorama).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) };
  return out;
}
