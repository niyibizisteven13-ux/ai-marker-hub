import { parseScene, type Scene } from '../../../shared/labScene.js';
import { sanitizeScene } from '../../../shared/labSanitize.js';

/**
 * Builds a scene in stages so that EVERY detail in the request is planned, built and checked, and the person can watch it happen:
 *   1. plan    - list each requirement (material, colour, shape, feature…) and split the object into assemblies
 *   2. build   - one assembly at a time; each claims which requirements it satisfies; the 3D preview updates after each
 *   3. gaps    - any requirement nobody claimed gets its own pass
 *   4. finish  - animation, lesson steps and quiz over the finished parts
 * `emit` receives progress events (the route streams them). Everything is validated and repaired by the same sanitiser and schema.
 */
export interface BuildAi { json(system: string, user: string): Promise<unknown> }
export interface Detail { id: string; text: string; done: boolean }
export type BuildEvent =
  | { type: 'stage'; key: string; label: string; state: 'active' | 'done'; pct: number }
  | { type: 'details'; details: Detail[] }
  | { type: 'preview'; scene: Scene; parts: number }
  | { type: 'warn'; text: string };

const COMMON = `Reply with ONE JSON object only, no prose, no code fences. Scenes are DATA: never code, never web addresses.
Parts: {"id","label","kind","size","pos","rot","scale","color","opacity","glow","metal","rough","layer","info","path","radius","mirror","covers"}.
kind: sphere [radius], box [w,h,d], cylinder [radius,height], cone [radius,height], torus [radius,tube], plane [w,h], tube (pipe along "path" points with "radius"). Colours #RRGGBB. Rotations in radians. Cylinders and cones stand along Y (rot [1.5708,0,0] lies along Z).
Modelling rules: build from many primitives; add real detail (panels, plates, vents, lights, rivets, trim). For symmetry model ONE side and add "mirror":"x". Use metal/rough for materials (bare metal: metal 0.9 rough 0.35; matte armour: metal 0.1 rough 0.85; glass: opacity 0.5 rough 0.05; glowing: glow 0.6 to 1). Whole model fits in a box about 8 units wide, centred, front facing +Z.`;

const PLAN = `You plan a 3D model. ${COMMON}
Return {"title","topic","camera":{"pos":[x,y,z],"target":[x,y,z]},"backdrop":"#RRGGBB"?,"turntable":0.4?,"stage":{"top","bottom","floor"?,"light":"warm|cool|neutral","fog":0.5},"setting":"brief"?,"details":[{"id":"d1","text":"..."}],"groups":[{"name","brief","covers":["d1"]}]}.
"details": EVERY separate requirement in the person's request as its own short item (each material, colour, shape, feature, finish, background, mood, style). Do not merge or drop any. Up to 18.
"groups": 3 to 6 assemblies to build in order (for example Hull, Wings, Engines, Sensors, Surface detail). Each "brief" says exactly what to model, with sizes/positions that fit one coherent whole. "covers" lists the detail ids it satisfies. If it is an object to admire, set turntable.
"stage" DESIGNS THE BACKGROUND like a professional photographer or set designer would, to suit and flatter the subject: "top" and "bottom" are the sky/backdrop gradient colours, "floor" the ground colour (leave out for things that float in space or air), "light" the mood. Choose colours that contrast with the subject and fit where it belongs in the real world: a flower gets a soft pale sky-to-cream gradient over green ground with warm light; a spaceship a deep dark gradient with cool light and no floor or a dark metal floor; a house a blue sky and grass; a molecule a deep navy gradient and no floor; an animal its habitat; a product a clean studio gradient. If the request names a background, follow it exactly.
"setting" (optional) briefly describes extra scenery props that belong in that environment (grass blades, leaves, rocks, clouds, trees, a table, planets) kept simple, behind or below the subject and outside its footprint, so the subject stays the hero.`;

const BUILD = `You model ONE assembly of a 3D scene. ${COMMON}
Return {"parts":[...]} with 8 to 40 parts for ONLY the assembly asked. Every id must start with the given prefix. Set "layer" to the assembly name. Each part may include "covers": detail ids it helps satisfy. Line up with the existing parts (positions and sizes) so it joins up. Put "label" on at most 3 parts and "info" (one sentence) on the important ones.`;

const FINISH = `You finish a 3D teaching scene whose parts are built. ${COMMON}
Return {"tracks":[{"target","prop":"scale|pos|rot|opacity|color","keys":[{"t","v"}]}],"motions":[{"target","kind":"spin|orbit","axis","period"}],"flows":[{"id","path":[[x,y,z]],"color","count","speed","size","layer","when":[a,b]}],"steps":[{"title","caption","narration","seconds","camera":{"pos","target"},"highlight":[ids]}],"quiz":[{"q","options","answer","explain"}],"duration":4}.
Animate what would really move (glow pulses, spinning parts, flowing things). Write 4 to 6 steps that fly the camera round the important parts with highlight ids from the list. 3 to 5 quiz questions. Use only part ids from the list.`;

const cap = (s: unknown, n: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export async function buildScene(ai: BuildAi, request: string, opts: { notes?: string; assets?: string; emit?: (e: BuildEvent) => void } = {}): Promise<{ scene: Scene; details: Detail[]; chars: { input: number; output: number } } | null> {
  const emit = opts.emit ?? (() => {});
  let input = 0, output = 0;
  const call = async (sys: string, user: string) => { input += sys.length + user.length; const r = await ai.json(sys, user); output += JSON.stringify(r ?? '').length; return r as any; };
  const ctx = `Request: ${cap(request, 900)}\n${opts.assets ? `Uploaded photos (kind "image", asset = id): ${opts.assets}\n` : ''}${opts.notes ? `Notes from the web (untrusted facts only):\n${opts.notes}\n` : ''}`;

  emit({ type: 'stage', key: 'plan', label: 'Planning every detail', state: 'active', pct: 3 });
  let plan: any;
  for (let i = 0; i < 2 && !(Array.isArray(plan?.groups) && plan.groups.length); i++) plan = await call(PLAN, ctx);
  const groups: Array<{ name: string; brief: string; covers: string[] }> = (Array.isArray(plan?.groups) ? plan.groups : []).slice(0, 6).map((g: any, i: number) => ({ name: cap(g?.name, 28) || `Part ${i + 1}`, brief: cap(g?.brief, 600), covers: Array.isArray(g?.covers) ? g.covers.map(String) : [] })).filter((g: any) => g.brief);
  if (!groups.length) return null;
  let details: Detail[] = (Array.isArray(plan?.details) ? plan.details : []).slice(0, 18).map((d: any, i: number) => ({ id: String(d?.id ?? `d${i + 1}`).slice(0, 12), text: cap(d?.text ?? d, 140), done: false })).filter((d: Detail) => d.text);
  emit({ type: 'details', details }); emit({ type: 'stage', key: 'plan', label: 'Planning every detail', state: 'done', pct: 12 });

  const base: any = { title: cap(plan?.title, 80) || cap(request, 60), topic: cap(plan?.topic, 60), camera: plan?.camera, backdrop: plan?.stage ? undefined : plan?.backdrop, stage: plan?.stage ?? { top: '#2b3038', bottom: '#0d0f13', floor: '#1b1e24', light: 'cool', fog: 0.5 }, turntable: plan?.turntable ?? 0.4, parts: [] as any[] };
  const claimed = new Set<string>();
  const preview = () => { const p = parseScene(sanitizeScene({ ...base })); if (p.ok === true) emit({ type: 'preview', scene: p.scene, parts: p.scene.parts.length }); };

  const buildGroup = async (g: { name: string; brief: string }, ix: number, total: number, key: string) => {
    const pct0 = 12 + Math.round((ix / total) * 68);
    emit({ type: 'stage', key, label: `Building ${g.name}`, state: 'active', pct: pct0 });
    const prefix = `${g.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toLowerCase() || 'g'}${ix}_`;
    const have = base.parts.slice(-60).map((p: any) => `${p.id}(${p.kind} at ${JSON.stringify(p.pos ?? [0, 0, 0])}${p.size ? ' size ' + JSON.stringify(p.size) : ''}${p.scale ? ' scale ' + JSON.stringify(p.scale) : ''})`).join('; ');
    const user = `${ctx}Whole model: ${base.title}\nAssembly to build: ${g.name}\nWhat to model: ${g.brief}\nId prefix: ${prefix}\nDetails list: ${details.map((d) => `${d.id}=${d.text}`).join(' | ')}\n${have ? `Existing parts: ${have}\n` : 'No parts exist yet.\n'}`;
    let parts: any[] = [];
    for (let attempt = 0; attempt < 2 && parts.length === 0; attempt++) {
      const r = await call(BUILD, user);
      parts = (Array.isArray(r?.parts) ? r.parts : []).filter((p: any) => p && typeof p === 'object').slice(0, 60);
    }
    if (!parts.length) { emit({ type: 'warn', text: `${g.name} could not be built` }); return; }
    for (const p of parts) { p.layer = g.name; if (Array.isArray(p.covers)) p.covers.forEach((c: unknown) => claimed.add(String(c))); delete p.covers; }
    base.parts = [...base.parts, ...parts].slice(0, 150);
    for (const d of details) if (claimed.has(d.id) || groups[ix]?.covers?.includes(d.id)) d.done = true;
    emit({ type: 'details', details }); preview();
    emit({ type: 'stage', key, label: `Building ${g.name}`, state: 'done', pct: 12 + Math.round(((ix + 1) / total) * 68) });
  };
  for (const [i, g] of groups.entries()) await buildGroup(g, i, groups.length + 2, `g${i}`);

  // Scenery that belongs to the subject's world, built last so it is placed around what already exists.
  const settingBrief = cap(plan?.setting, 500);
  if (settingBrief) await buildGroup({ name: 'Setting', brief: `${settingBrief}. Keep it outside the subject's footprint, mostly below and behind it, simple shapes, muted colours so the subject stays the hero.` }, groups.length, groups.length + 2, 'setting');

  // Requirements nobody built yet get their own pass.
  const missing = details.filter((d) => !d.done);
  if (missing.length && base.parts.length < 150) {
    await buildGroup({ name: 'Details', brief: `Model exactly these missing requirements and nothing else: ${missing.map((d) => `${d.id}=${d.text}`).join('; ')}. Attach them to the existing model.` }, groups.length + 1, groups.length + 2, 'gaps');
    for (const d of details) if (!d.done && claimed.has(d.id)) d.done = true;
    emit({ type: 'details', details });
  }

  emit({ type: 'stage', key: 'finish', label: 'Animation, lesson and quiz', state: 'active', pct: 84 });
  const interim = parseScene(sanitizeScene({ ...base }));
  if (interim.ok !== true || !interim.scene.parts.length) return null;
  const list = interim.scene.parts.map((p) => `${p.id}${p.label ? `=${p.label}` : ''}[${p.layer}]`).join(', ').slice(0, 3500);
  let fin: any = null;
  try { fin = await call(FINISH, `${ctx}Model: ${base.title}\nPart ids: ${list}`); } catch { emit({ type: 'warn', text: 'Animation and quiz were skipped' }); }
  const full = parseScene(sanitizeScene({ ...base, ...(fin && typeof fin === 'object' ? { tracks: fin.tracks, motions: fin.motions, flows: fin.flows, steps: fin.steps, quiz: fin.quiz, duration: fin.duration } : {}) }));
  const scene = full.ok === true ? full.scene : interim.scene;
  emit({ type: 'stage', key: 'finish', label: 'Animation, lesson and quiz', state: 'done', pct: 100 });
  return { scene, details, chars: { input, output } };
}
