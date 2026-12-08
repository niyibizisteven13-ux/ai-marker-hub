import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { StereoEffect } from 'three/examples/jsm/effects/StereoEffect.js';
import { cycleTime, flowPosition, motionAt, pathLength, pointOnPath, sampleTrack, type Flow, type Part, type Scene, type Step, type Vec3 } from '../../shared/labScene';

/**
 * Draws a Scene (see shared/labScene.ts) with three.js. It holds no story of its own: `frame()` is given the clock and the step, and
 * everything on screen is a pure function of those, so a paused, scrubbed, slowed or recorded lesson always shows the same picture.
 */

const vec = (a: readonly number[]) => new THREE.Vector3(a[0], a[1], a[2]);
const set3 = (t: { set(x: number, y: number, z: number): unknown }, a: readonly number[]) => { t.set(a[0], a[1], a[2]); };

interface Built { mesh: THREE.Mesh; spec: Part; base: { scale: THREE.Vector3; pos: THREE.Vector3; rot: THREE.Euler; color: THREE.Color; opacity: number }; anchor: THREE.Vector3 }
interface BuiltFlow { spec: Flow; mesh: THREE.InstancedMesh; path: Vec3[]; length: number }
export interface Pin { id: string; text: string; info: string; x: number; y: number; layer: string }

const smoothPath = (path: Vec3[]): Vec3[] => {
  if (path.length < 3) return path;
  const curve = new THREE.CatmullRomCurve3(path.map((p) => vec(p)), false, 'centripetal');
  return curve.getPoints(path.length * 12).map((p) => [p.x, p.y, p.z] as Vec3);
};

function geometryFor(p: Part): THREE.BufferGeometry {
  const s = p.size ?? [];
  switch (p.kind) {
    case 'sphere': return new THREE.SphereGeometry(s[0] ?? 1, 56, 36);
    case 'box': return new THREE.BoxGeometry(s[0] ?? 1, s[1] ?? 1, s[2] ?? 1);
    case 'cylinder': return new THREE.CylinderGeometry(s[0] ?? 0.5, s[0] ?? 0.5, s[1] ?? 1, 40);
    case 'cone': return new THREE.ConeGeometry(s[0] ?? 0.5, s[1] ?? 1, 40);
    case 'torus': return new THREE.TorusGeometry(s[0] ?? 1, s[1] ?? 0.15, 20, 96);
    case 'image': case 'plane': return new THREE.PlaneGeometry(s[0] ?? 1, s[1] ?? 1);
    case 'tube': { const pts = (p.path ?? []).map((q) => vec(q)); return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), 72, p.radius ?? 0.1, 16, false); }
  }
}

export class LabEngine {
  readonly renderer: THREE.WebGLRenderer;
  private three = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(42, 1, 0.05, 500);
  private controls: OrbitControls;
  private built = new Map<string, Built>();
  private flows: BuiltFlow[] = [];
  private spec!: Scene;
  private visibleLayers = new Set<string>();
  private highlight = new Set<string>();
  private selected: string | null = null;
  private camGoal: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private ray = new THREE.Raycaster();
  private lastFrame = 0;
  private key!: THREE.DirectionalLight;
  private stageObjs: THREE.Object3D[] = [];
  private rig = new THREE.Group();
  private assets: Record<string, string> = {};
  private textures = new Map<string, THREE.Texture>();
  private pano: THREE.Mesh | null = null;
  private panel: { mesh: THREE.Mesh; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture } | null = null;
  private stereo: StereoEffect | null = null;
  private onXrFrame: ((ms: number) => void) | null = null;
  presenting = false;

  constructor(readonly canvas: HTMLCanvasElement, spec: Scene) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(typeof devicePixelRatio === 'number' ? devicePixelRatio : 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.05;
    this.renderer.setClearColor(0x000000, 0);
    { const pm = new THREE.PMREMGenerator(this.renderer); this.three.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; this.three.environmentIntensity = 0.55; pm.dispose(); }
    this.rig.add(this.camera); this.three.add(this.rig);
    this.three.add(new THREE.HemisphereLight(0xffffff, 0x1b2a3a, 0.95));
    const key = this.key = new THREE.DirectionalLight(0xffffff, 2.1); key.position.set(4, 6, 6); this.three.add(key);
    const rim = new THREE.DirectionalLight(0x4ce5d6, 0.55); rim.position.set(-6, 2, -5); this.three.add(rim);
    const warm = new THREE.PointLight(0xe9a23b, 40, 30); warm.position.set(5, -2, 4); this.three.add(warm);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true; this.controls.dampingFactor = 0.08; this.controls.enablePan = false; this.controls.minDistance = 1.2; this.controls.maxDistance = 60;
    this.controls.addEventListener('start', () => { this.camGoal = null; });
    this.load(spec);
  }

  /** Gradient sky, a ground that melts into fog and a soft contact shadow, so the subject sits in a designed setting. */
  private buildStage(spec: Scene) {
    for (const o of this.stageObjs) { this.three.remove(o); (o as THREE.Mesh).geometry?.dispose(); const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) { (m as any).map?.dispose?.(); (m as any).alphaMap?.dispose?.(); m.dispose(); } }
    this.stageObjs = []; this.three.background = null; this.three.fog = null; this.key.color.set(0xffffff);
    const st = spec.stage; if (!st) return;
    const g = document.createElement('canvas'); g.width = 4; g.height = 256; const c = g.getContext('2d')!; const gr = c.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, st.top); gr.addColorStop(1, st.bottom); c.fillStyle = gr; c.fillRect(0, 0, 4, 256);
    const bg = new THREE.CanvasTexture(g); bg.colorSpace = THREE.SRGBColorSpace; this.three.background = bg;
    if (st.light === 'warm') this.key.color.set(0xffe0b0); else if (st.light === 'cool') this.key.color.set(0xcfe2ff);
    const box = new THREE.Box3(); for (const b of this.built.values()) if (b.spec.layer !== 'Setting') box.expandByObject(b.mesh);
    if (box.isEmpty()) return;
    const y = box.min.y - 0.02, size = Math.max(box.max.x - box.min.x, box.max.z - box.min.z, 2), cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
    const radial = (inner: string, outer: string) => { const r = document.createElement('canvas'); r.width = r.height = 256; const x = r.getContext('2d')!; const rg = x.createRadialGradient(128, 128, 0, 128, 128, 128); rg.addColorStop(0, inner); rg.addColorStop(1, outer); x.fillStyle = rg; x.fillRect(0, 0, 256, 256); const t = new THREE.CanvasTexture(r); t.colorSpace = THREE.SRGBColorSpace; return t; };
    if (st.floor) {
      const R = Math.max(14, size * 3), fade = radial('#ffffff', '#000000');
      const floor = new THREE.Mesh(new THREE.CircleGeometry(R, 64), new THREE.MeshStandardMaterial({ color: st.floor, roughness: 0.75, metalness: 0.05, transparent: true, alphaMap: fade, depthWrite: false }));
      floor.rotation.x = -Math.PI / 2; floor.position.set(cx, y - 0.01, cz); this.three.add(floor); this.stageObjs.push(floor);
    }
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(size * 1.5, size * 1.5), new THREE.MeshBasicMaterial({ map: radial('rgba(0,0,0,0.55)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false }));
    sh.rotation.x = -Math.PI / 2; sh.position.set(cx, y, cz); this.three.add(sh); this.stageObjs.push(sh);
    if (st.fog > 0) this.three.fog = new THREE.Fog(new THREE.Color(st.bottom), 12, 12 + 70 * (1.1 - st.fog));
  }

  /** Uploaded photos by id, as object/blob URLs. Call before load(). Scenes only ever name an id, never an address. */
  setAssets(map: Record<string, string>) { this.assets = map; }
  private texture(id: string): THREE.Texture | null {
    const url = this.assets[id]; if (!url) return null;
    let t = this.textures.get(id);
    if (!t) { t = new THREE.TextureLoader().load(url); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy()); this.textures.set(id, t); }
    return t;
  }

  /** Replaces the scene. */
  load(spec: Scene, keepView = false) {
    for (const b of this.built.values()) { b.mesh.geometry.dispose(); (b.mesh.material as THREE.Material).dispose(); this.three.remove(b.mesh); }
    for (const f of this.flows) { f.mesh.geometry.dispose(); (f.mesh.material as THREE.Material).dispose(); this.three.remove(f.mesh); }
    this.built.clear(); this.flows = []; this.selected = null; this.highlight.clear();
    this.spec = spec;
    if (this.pano) { this.pano.geometry.dispose(); (this.pano.material as THREE.Material).dispose(); this.three.remove(this.pano); this.pano = null; }
    { const tx = spec.background ? this.texture(spec.background.panorama) : null; if (tx) { const g = new THREE.SphereGeometry(90, 64, 40); g.scale(-1, 1, 1); this.pano = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tx, toneMapped: false })); this.three.add(this.pano); } }
    for (const p of spec.parts) {
      const color = new THREE.Color(p.kind === 'image' ? '#ffffff' : p.color);
      const mat = new THREE.MeshPhysicalMaterial({ color, roughness: p.rough ?? 0.4, metalness: p.metal ?? 0.04, clearcoat: (p.metal ?? 0) > 0.5 ? 0.1 : 0.45, clearcoatRoughness: 0.4, transparent: (p.opacity ?? 1) < 1, opacity: p.opacity ?? 1,
        emissive: color, emissiveIntensity: p.glow ?? 0, side: p.kind === 'plane' || p.kind === 'image' ? THREE.DoubleSide : THREE.FrontSide });
      if (p.kind === 'image') { const tx = p.asset ? this.texture(p.asset) : null; if (tx) { mat.map = tx; mat.emissiveMap = tx; mat.color.set('#ffffff'); mat.emissive.set('#ffffff'); mat.roughness = 0.8; mat.clearcoat = 0; } }
      const mesh = new THREE.Mesh(geometryFor(p), mat);
      set3(mesh.position, p.pos ?? [0, 0, 0]); { const r = p.rot ?? [0, 0, 0]; mesh.rotation.set(r[0], r[1], r[2]); } set3(mesh.scale, p.scale ?? [1, 1, 1]);
      mesh.userData.id = p.id; this.three.add(mesh);
      const anchor = new THREE.Vector3();
      if (p.kind === 'tube' && p.path) { const mid = p.path[Math.floor(p.path.length / 2)]; set3(anchor, mid); } else set3(anchor, p.pos ?? [0, 0, 0]);
      this.built.set(p.id, { mesh, spec: p, base: { scale: mesh.scale.clone(), pos: mesh.position.clone(), rot: mesh.rotation.clone(), color: color.clone(), opacity: p.opacity ?? 1 }, anchor });
    }
    for (const f of spec.flows) {
      const path = smoothPath(f.path);
      const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(f.size, 14, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(f.color), toneMapped: false }), f.count);
      mesh.frustumCulled = false; this.three.add(mesh); this.flows.push({ spec: f, mesh, path, length: pathLength(path) });
    }
    this.buildStage(spec);
    this.visibleLayers = new Set(spec.parts.map((p) => p.layer).concat(spec.flows.map((f) => f.layer)));
    for (const h of spec.hiddenLayers) this.visibleLayers.delete(h);
    if (spec.backdrop) this.renderer.setClearColor(new THREE.Color(spec.backdrop), 1); else this.renderer.setClearColor(0x000000, 0);
    this.controls.autoRotate = (spec.turntable ?? 0) > 0; this.controls.autoRotateSpeed = (spec.turntable ?? 0) * 2;
    if (!keepView) { set3(this.camera.position, spec.camera.pos); set3(this.controls.target, spec.camera.target); this.controls.update(); this.camGoal = null; }
  }

  setLayers(layers: Iterable<string>) { this.visibleLayers = new Set(layers); }
  setHighlight(ids: Iterable<string>) { this.highlight = new Set(ids); }
  select(id: string | null) { this.selected = id; }
  /** Glides the camera to a view (the person can still take over by dragging). */
  flyTo(pos: Vec3, target: Vec3) { this.camGoal = { pos: vec(pos), target: vec(target) }; }
  resetView() { this.flyTo(this.spec.camera.pos, this.spec.camera.target); }

  resize() {
    const w = this.canvas.clientWidth || 800, h = this.canvas.clientHeight || 500;
    if (this.canvas.width !== Math.round(w * this.renderer.getPixelRatio()) || this.canvas.height !== Math.round(h * this.renderer.getPixelRatio())) this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  /** Draws one frame. `clock` is the running time in seconds; `step` and `stepElapsed` say where the narrated story is. */
  frame(clock: number, step?: Step, stepElapsed = 0, nowMs = performance.now()) {
    const dt = this.lastFrame ? Math.min(0.1, (nowMs - this.lastFrame) / 1000) : 0.016; this.lastFrame = nowMs;
    const t = cycleTime(this.spec, step, clock, stepElapsed);
    const focus = this.highlight.size > 0;
    for (const b of this.built.values()) {
      const m = b.mesh, mat = m.material as THREE.MeshPhysicalMaterial;
      m.visible = this.visibleLayers.has(b.spec.layer);
      if (!m.visible) continue;
      m.scale.copy(b.base.scale); m.position.copy(b.base.pos); m.rotation.copy(b.base.rot); mat.color.copy(b.base.color); let opacity = b.base.opacity;
      for (const mo of this.spec.motions) if (mo.target === b.spec.id) { const r = motionAt(mo, clock); if (r.pos) set3(m.position, r.pos); if (r.spin !== undefined) m.rotation[mo.axis] += r.spin; }
      for (const tr of this.spec.tracks) {
        if (tr.target !== b.spec.id) continue;
        const v = sampleTrack(tr, t, this.spec.duration);
        if (tr.prop === 'scale' && Array.isArray(v)) m.scale.set(b.base.scale.x * v[0], b.base.scale.y * (v[1] ?? v[0]), b.base.scale.z * (v[2] ?? v[0]));
        else if (tr.prop === 'pos' && Array.isArray(v)) m.position.add(new THREE.Vector3(v[0], v[1] ?? 0, v[2] ?? 0));
        else if (tr.prop === 'rot' && Array.isArray(v)) m.rotation.set(m.rotation.x + v[0], m.rotation.y + (v[1] ?? 0), m.rotation.z + (v[2] ?? 0));
        else if (tr.prop === 'opacity' && Array.isArray(v)) opacity = v[0];
        else if (tr.prop === 'color' && typeof v === 'string') mat.color.set(v);
      }
      const lit = !focus || this.highlight.has(b.spec.id) || this.selected === b.spec.id;
      const dim = lit ? 1 : 0.22;
      mat.opacity = opacity * dim; mat.transparent = mat.opacity < 0.999; mat.depthWrite = mat.opacity > 0.6;
      mat.emissive.copy(mat.color); mat.emissiveIntensity = Math.max(b.spec.kind === 'image' ? 0.75 : (b.spec.glow ?? 0), this.selected === b.spec.id ? 0.55 : focus && lit ? 0.22 : 0);
    }
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
    for (const f of this.flows) {
      f.mesh.visible = this.visibleLayers.has(f.spec.layer);
      if (!f.mesh.visible) continue;
      for (let i = 0; i < f.spec.count; i++) {
        const u = flowPosition(f.spec, i, f.spec.when ? t : clock, f.length);
        if (u === null) { sc.set(0, 0, 0); mtx.compose(pos.set(0, 0, 0), q, sc); }
        else { const p = pointOnPath(f.path, u); const grow = f.spec.when ? Math.sin(Math.PI * u) * 0.5 + 0.7 : 1; mtx.compose(pos.set(p[0], p[1], p[2]), q, sc.set(grow, grow, grow)); }
        f.mesh.setMatrixAt(i, mtx);
      }
      f.mesh.instanceMatrix.needsUpdate = true;
    }
    if (this.camGoal) {
      const k = 1 - Math.pow(0.0015, dt);
      this.camera.position.lerp(this.camGoal.pos, k); this.controls.target.lerp(this.camGoal.target, k);
      if (this.camera.position.distanceTo(this.camGoal.pos) < 0.01) this.camGoal = null;
    }
    this.controls.update();
    if (this.panel) this.panel.mesh.visible = this.presenting;
    if (this.stereo && !this.presenting) { this.stereo.setSize(this.canvas.clientWidth, this.canvas.clientHeight); this.stereo.render(this.three, this.camera); }
    else this.renderer.render(this.three, this.camera);
  }

  /** True when this browser and device can start an immersive VR session (a headset browser, or a PC browser with a headset). */
  static async vrSupported(): Promise<boolean> {
    const xr = (navigator as any).xr;
    try { return !!xr && (await xr.isSessionSupported('immersive-vr')); } catch { return false; }
  }
  /** Starts a headset session. `tick` runs every XR frame (it should advance the clock and call frame()). Rejects if the device refuses. */
  async enterVR(tick: (ms: number) => void, onEnd: () => void) {
    const xr = (navigator as any).xr;
    if (!xr) throw new Error('VR is not available in this browser.');
    const session = await xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
    this.renderer.xr.enabled = true;
    await this.renderer.xr.setSession(session);
    this.presenting = true; this.onXrFrame = tick;
    this.rig.position.set(0, 0, 5); this.ensurePanel();
    session.addEventListener('end', () => { this.presenting = false; this.renderer.xr.enabled = false; this.renderer.setAnimationLoop(null); this.rig.position.set(0, 0, 0); this.onXrFrame = null; onEnd(); });
    this.renderer.setAnimationLoop((ms: number) => this.onXrFrame?.(ms));
  }
  private ensurePanel() {
    if (this.panel) return;
    const c = document.createElement('canvas'); c.width = 1024; c.height = 384;
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.525), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }));
    mesh.position.set(0, -0.45, -1.3); mesh.rotation.x = -0.18; mesh.visible = false; this.rig.add(mesh);
    this.panel = { mesh, ctx: c.getContext('2d')!, tex };
  }
  /** Writes the current step's title and caption on the floating panel shown inside the headset. */
  setPanel(title: string, text: string) {
    this.ensurePanel(); const { ctx, tex } = this.panel!;
    ctx.clearRect(0, 0, 1024, 384); ctx.fillStyle = 'rgba(8,10,14,0.82)'; ctx.beginPath(); ctx.roundRect(0, 0, 1024, 384, 36); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = '#4ce5d6'; ctx.font = '600 44px system-ui, sans-serif'; ctx.fillText(title.slice(0, 40), 40, 32 + 44);
    ctx.fillStyle = '#e8edf2'; ctx.font = '36px system-ui, sans-serif';
    const words = text.split(' '); let line = '', y = 150;
    for (const w of words) { const t = line ? `${line} ${w}` : w; if (ctx.measureText(t).width > 940 && line) { ctx.fillText(line, 40, y); y += 48; line = w; if (y > 350) break; } else line = t; }
    if (y <= 350) ctx.fillText(line, 40, y);
    tex.needsUpdate = true;
  }
  /** Side-by-side view for a phone in a cardboard viewer. Drag to look around. */
  setCardboard(on: boolean) { this.stereo = on ? new StereoEffect(this.renderer) : null; if (!on) this.resize(); }

  /** Where each label of a visible part is on screen, in CSS pixels of the canvas. */
  pins(): Pin[] {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, out: Pin[] = [], v = new THREE.Vector3();
    for (const b of this.built.values()) {
      if (!b.spec.label || !b.mesh.visible) continue;
      v.copy(b.spec.kind === 'tube' ? b.anchor : b.mesh.position).project(this.camera);
      if (v.z > 1 || v.z < -1) continue;
      out.push({ id: b.spec.id, text: b.spec.label, info: b.spec.info ?? '', x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, layer: b.spec.layer });
    }
    return out;
  }

  /** The part under a point (CSS pixels from the canvas corner), or null. */
  pick(x: number, y: number): string | null {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    this.ray.setFromCamera(new THREE.Vector2((x / w) * 2 - 1, -(y / h) * 2 + 1), this.camera);
    const meshes = [...this.built.values()].filter((b) => b.mesh.visible && b.spec.kind !== 'plane').map((b) => b.mesh);
    const hit = this.ray.intersectObjects(meshes, false)[0];
    return hit ? String(hit.object.userData.id) : null;
  }

  info(id: string): Part | undefined { return this.built.get(id)?.spec; }
  layers(): string[] { return [...new Set(this.spec.parts.map((p) => p.layer).concat(this.spec.flows.map((f) => f.layer)))]; }
  isLayerOn(l: string) { return this.visibleLayers.has(l); }

  dispose() {
    this.controls.dispose(); for (const t of this.textures.values()) t.dispose();
    for (const b of this.built.values()) { b.mesh.geometry.dispose(); (b.mesh.material as THREE.Material).dispose(); }
    for (const f of this.flows) { f.mesh.geometry.dispose(); (f.mesh.material as THREE.Material).dispose(); }
    this.renderer.dispose();
  }
}
