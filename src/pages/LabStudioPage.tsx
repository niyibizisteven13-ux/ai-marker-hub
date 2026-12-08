import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Box, Camera, Circle, Download, Eraser, Globe, ImagePlus, Loader2, Mic, Pause, Pencil, Play, Redo2, Sparkles, Square, Undo2, Volume2, Glasses, Smartphone, Trash2, Layers, ListChecks, ChevronRight, Check } from 'lucide-react';
import { LabEngine, type Pin } from '../lab/engine';
import { LabRecorder, pickVideoType } from '../lab/recorder';
import { BUILTIN_SCENES } from '../../shared/labScenes';
import { parseScene, stepAt, totalStorySeconds, type Scene } from '../../shared/labScene';
import { authFetch } from '../utils/authFetch';
import { speakText } from '../components/LearningMode';

/**
 * The 3D Lab: a scene (written as data, by hand-built examples or by the AI) drawn in 3D, animated, explained step by step,
 * drawn on, shown in VR, and recorded as a video with the person's own voice and camera.
 */
interface Asset { id: string; name: string; url: string }
const PEN = ['#ffffff', '#4ce5d6', '#ffd166', '#ff6b6b', '#8ab4ff'];
const glass = 'lab-glass rounded-2xl border border-white/10 bg-white/[0.045] backdrop-blur-xl';
const btn = 'inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2 text-[13px] text-white/90 hover:bg-white/[0.12] disabled:opacity-40 disabled:hover:bg-white/[0.06] transition-colors';
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export default function LabStudioPage({ onBack }: { onBack: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const engineRef = useRef<LabEngine | null>(null);
  const [scenes, setScenes] = useState<Scene[]>(Object.values(BUILTIN_SCENES));
  const [sceneIx, setSceneIx] = useState(0);
  const countRef = useRef(scenes.length); countRef.current = scenes.length;
  const scene = scenes[sceneIx] ?? scenes[0];
  const [assets, setAssets] = useState<Asset[]>([]);
  const [playing, setPlaying] = useState(true);
  const [story, setStory] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [clockUi, setClockUi] = useState(0);
  const [pins, setPins] = useState<Pin[]>([]);
  const [layers, setLayers] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [speak, setSpeak] = useState(false);
  const [tool, setTool] = useState<'orbit' | 'pen' | 'eraser'>('orbit');
  const [pen, setPen] = useState(PEN[1]);
  const [topic, setTopic] = useState('');
  const [web, setWeb] = useState(true);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [progress, setProgress] = useState<{ pct: number; stages: Array<{ key: string; label: string; state: string }>; details: Array<{ id: string; text: string; done: boolean }> } | null>(null);
  const [detailsOf, setDetailsOf] = useState<Record<string, Array<{ id: string; text: string; done: boolean }>>>({});
  const [vr, setVr] = useState(false);
  const [inVr, setInVr] = useState(false);
  const [cardboard, setCardboard] = useState(false);
  const [wantMic, setWantMic] = useState(true);
  const [wantCam, setWantCam] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const [result, setResult] = useState<{ url: string; ext: string; seconds: number } | null>(null);
  const [tab, setTab] = useState<'lesson' | 'make' | 'video' | 'quiz'>('lesson');
  const show = (t: string) => (tab === t ? '' : 'hidden lg:block');
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const st = useRef({ clock: 0, playing: true, story: false, speed: 1, speak: false, lastStep: -1, strokes: [] as Array<{ c: string; w: number; pts: Array<[number, number]> }>, redo: [] as any[], building: false, recorder: null as LabRecorder | null, mic: null as MediaStream | null, cam: null as MediaStream | null, caption: null as { title: string; text: string } | null, tool: 'orbit' as string });
  Object.assign(st.current, { playing, story, speed, speak, tool });

  const total = useMemo(() => totalStorySeconds(scene), [scene]);
  const assetMap = useMemo(() => Object.fromEntries(assets.map((a) => [a.id, a.url])), [assets]);
  useEffect(() => { void LabEngine.vrSupported().then(setVr); }, []);

  // Build the viewer once, and rebuild the scene when it changes.
  useEffect(() => {
    const canvas = canvasRef.current!; let engine: LabEngine;
    try { engine = new LabEngine(canvas, scene); } catch { setNote('3D is not available in this browser. Try Chrome, Edge, Safari or Firefox with hardware acceleration on.'); return; }
    engineRef.current = engine; setLayers(engine.layers().filter((l) => engine.isLayerOn(l)));
    const ro = new ResizeObserver(() => { engine.resize(); const o = overlayRef.current; if (o) { o.width = canvas.width; o.height = canvas.height; redraw(); } });
    ro.observe(canvas);
    let raf = 0, last = performance.now(), uiAt = 0;
    const tick = (ms: number) => {
      const s = st.current, dt = Math.min(0.1, (ms - last) / 1000); last = ms;
      if (s.playing) s.clock += dt * s.speed;
      const sc = engine.info ? scenesRef.current : scene;
      let step; let within = 0;
      if (s.story && sc.steps.length) {
        const tt = totalStorySeconds(sc); if (tt > 0 && s.clock > tt) s.clock = s.recorder ? tt : s.clock % tt;
        const at = stepAt(sc, s.clock); if (at) { step = sc.steps[at.index]; within = at.within; if (at.index !== s.lastStep) { s.lastStep = at.index; if (step.layers) engine.setLayers(step.layers); engine.setHighlight(step.highlight ?? []); if (step.camera) engine.flyTo(step.camera.pos, step.camera.target); s.caption = { title: step.title, text: step.caption }; if (s.speak) speakText(step.narration || step.caption, 'en-US'); engine.setPanel(step.title, step.caption); } }
      } else if (s.lastStep !== -1) { s.lastStep = -1; engine.setHighlight([]); s.caption = null; }
      engine.resize(); engine.frame(s.clock, step, within, ms);
      if (ms - uiAt > 80) { uiAt = ms; setClockUi(s.clock); setPins(engine.pins()); }
      if (!engine.presenting) raf = requestAnimationFrame(tick);
    };
    (engine as any)._tick = tick; raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); engine.dispose(); engineRef.current = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneIx, scenes.length]);
  const scenesRef = useRef(scene); scenesRef.current = scene;
  useEffect(() => { const e = engineRef.current; if (!e) return; e.setAssets(assetMap); e.load(scene, st.current.building); setLayers(e.layers().filter((l) => e.isLayerOn(l))); st.current.lastStep = -1; }, [assetMap, scene]);
  useEffect(() => { engineRef.current?.setLayers(layers); }, [layers]);

  // Drawing on top of the view.
  const redraw = useCallback(() => {
    const o = overlayRef.current; if (!o) return; const c = o.getContext('2d')!; c.clearRect(0, 0, o.width, o.height);
    c.lineCap = 'round'; c.lineJoin = 'round';
    for (const s of st.current.strokes) { c.strokeStyle = s.c; c.lineWidth = s.w * (o.width / (o.clientWidth || o.width)); c.beginPath(); s.pts.forEach(([x, y], i) => (i ? c.lineTo(x * o.width, y * o.height) : c.moveTo(x * o.width, y * o.height))); if (s.pts.length === 1) c.lineTo(s.pts[0][0] * o.width + 0.1, s.pts[0][1] * o.height); c.stroke(); }
  }, []);
  const onDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const o = overlayRef.current!, r = o.getBoundingClientRect();
    const pt: [number, number] = [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
    if (e.type === 'pointerdown') {
      o.setPointerCapture(e.pointerId); st.current.redo = [];
      if (st.current.tool === 'eraser') { st.current.strokes = st.current.strokes.filter((s) => !s.pts.some(([x, y]) => Math.hypot((x - pt[0]) * r.width, (y - pt[1]) * r.height) < 18)); redraw(); return; }
      st.current.strokes.push({ c: pen, w: 4, pts: [pt] });
    } else if (e.type === 'pointermove' && e.buttons) {
      if (st.current.tool === 'eraser') { st.current.strokes = st.current.strokes.filter((s) => !s.pts.some(([x, y]) => Math.hypot((x - pt[0]) * r.width, (y - pt[1]) * r.height) < 18)); redraw(); return; }
      st.current.strokes.at(-1)?.pts.push(pt);
    }
    redraw();
  };

  const onPick = (e: React.PointerEvent) => {
    if (tool !== 'orbit' || !engineRef.current) return; const r = canvasRef.current!.getBoundingClientRect();
    const id = engineRef.current.pick(e.clientX - r.left, e.clientY - r.top); setSelected(id); engineRef.current.select(id);
  };

  const seek = (t: number) => { st.current.clock = t; setClockUi(t); st.current.lastStep = -1; };
  const gotoStep = (i: number) => { let t = 0; for (let k = 0; k < i; k++) t += scene.steps[k].seconds; setStory(true); st.current.story = true; seek(t + 0.01); setPlaying(true); };

  const makeScene = async () => {
    if (topic.trim().length < 3 || busy) return; setBusy(true); setNote(''); setProgress({ pct: 0, stages: [], details: [] });
    let draft = -1; st.current.building = true;
    try {
      const r = await authFetch('/api/lab/build', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic, search: web, assets: assets.map((a) => ({ id: a.id, name: a.name })) }) });
      if (!r.ok || !r.body) { const j = await r.json().catch(() => ({})); setNote(j.error || 'The scene could not be made.'); return; }
      const reader = r.body.getReader(), dec = new TextDecoder(); let buf = '', finished = false;
      const handle = (ev: any) => {
        if (ev.type === 'stage') setProgress((p) => { const stages = (p?.stages ?? []).filter((x) => x.key !== ev.key).concat({ key: ev.key, label: ev.label, state: ev.state }); return { pct: Math.max(p?.pct ?? 0, ev.pct), stages, details: p?.details ?? [] }; });
        else if (ev.type === 'details') setProgress((p) => ({ pct: p?.pct ?? 0, stages: p?.stages ?? [], details: ev.details }));
        else if (ev.type === 'warn') setNote(ev.text);
        else if (ev.type === 'preview') { const p = parseScene(ev.scene); if (p.ok === false) return; if (draft < 0) { draft = countRef.current; setSceneIx(draft); setStory(false); seek(0); } const d = draft; setScenes((list) => (list.length > d ? list.map((x, i) => (i === d ? p.scene : x)) : [...list, p.scene])); }
        else if (ev.type === 'done') {
          finished = true; const p = parseScene(ev.scene); if (p.ok === false) { setNote('The scene could not be built.'); return; }
          const next = { ...p.scene, sources: ev.scene.sources ?? [] }; st.current.building = false;
          if (draft < 0) { draft = countRef.current; setSceneIx(draft); } const d = draft; setScenes((list) => (list.length > d ? list.map((x, i) => (i === d ? next : x)) : [...list, next]));
          setDetailsOf((m) => ({ ...m, [next.title]: ev.details })); seek(0); setStory(next.steps.length > 0); setSelected(null);
          setNote(ev.search === 'used' ? 'Built from web sources.' : ev.search === 'not_configured' ? 'Web search is not set up on this server; built from the model’s knowledge. Check the facts.' : ev.search === 'failed' ? 'Web search found nothing; built from the model’s knowledge. Check the facts.' : '');
        } else if (ev.type === 'error') setNote(ev.error);
      };
      for (;;) { const { done, value } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true }); let nl; while ((nl = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1); if (line) { try { handle(JSON.parse(line)); } catch { /* skip a broken line */ } } } }
      if (!finished) setNote((n) => n || 'The build was interrupted. The draft is kept; try again.');
    } catch { setNote('Could not reach the server.'); } finally { st.current.building = false; setBusy(false); setTimeout(() => setProgress(null), 4000); }
  };

  const addPhoto = (f?: File) => {
    if (!f || !/^image\/(png|jpe?g|webp)$/.test(f.type) || f.size > 15_000_000) { setNote('Use a PNG, JPG or WebP photo under 15 MB.'); return; }
    setAssets((a) => [...a, { id: `ph${a.length + 1}${Date.now().toString(36).slice(-3)}`, name: f.name.slice(0, 40), url: URL.createObjectURL(f) }]);
  };
  const place = (a: Asset, as: 'picture' | '360') => {
    const next: Scene = JSON.parse(JSON.stringify(scene));
    if (as === '360') next.background = { panorama: a.id };
    else next.parts.push({ id: `img_${a.id}`.slice(0, 40), label: a.name.replace(/\.[a-z]+$/i, ''), kind: 'image', asset: a.id, size: [3, 2.2], pos: [0, 0, -3], rot: [0, 0, 0], color: '#ffffff', opacity: 1, layer: 'Photos', info: 'Your photo.' } as any);
    setScenes((s) => s.map((x, i) => (i === sceneIx ? next : x)));
  };

  const goVr = async () => {
    const e = engineRef.current; if (!e) return;
    try { await e.enterVR((ms) => (e as any)._tick(ms), () => { setInVr(false); requestAnimationFrame((e as any)._tick); }); setInVr(true); setStory(scene.steps.length > 0); }
    catch (err: any) { setNote(err?.message || 'The headset did not start.'); }
  };
  const toggleCardboard = () => { const on = !cardboard; setCardboard(on); engineRef.current?.setCardboard(on); };

  const startRec = async () => {
    if (!canvasRef.current) return; setNote(''); setResult(null);
    if (!pickVideoType()) { setNote('This browser cannot record video. Try Chrome, Edge or Safari 14.1 or newer.'); return; }
    try {
      if (wantMic) { try { st.current.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch { setNote('Microphone blocked, recording without voice.'); } }
      if (wantCam) { try { st.current.cam = await navigator.mediaDevices.getUserMedia({ video: { width: 480, height: 480, facingMode: 'user' } }); if (videoRef.current) { videoRef.current.srcObject = st.current.cam; await videoRef.current.play(); } } catch { setNote('Camera blocked, recording without it.'); } }
      const rec = new LabRecorder({ view: canvasRef.current, overlay: overlayRef.current, camera: st.current.cam ? videoRef.current : null, caption: () => st.current.caption, watermark: 'Bwenge 3D Lab' }, st.current.mic);
      st.current.recorder = rec; rec.start(); setRecording(true); setRecSec(0);
      if (scene.steps.length) { setStory(true); st.current.story = true; seek(0); } setPlaying(true);
    } catch (e: any) { setNote(e?.message || 'Recording could not start.'); }
  };
  const stopRec = async () => {
    const rec = st.current.recorder; if (!rec) return; st.current.recorder = null; setRecording(false);
    try { const out = await rec.stop(); setResult({ url: URL.createObjectURL(out.blob), ext: out.ext, seconds: out.seconds }); } catch (e: any) { setNote(e?.message || 'Recording failed.'); }
    st.current.mic?.getTracks().forEach((t) => t.stop()); st.current.cam?.getTracks().forEach((t) => t.stop()); st.current.mic = st.current.cam = null;
  };
  useEffect(() => { if (!recording) return; const i = setInterval(() => { setRecSec(st.current.recorder?.seconds ?? 0); const tt = totalStorySeconds(scenesRef.current); if (st.current.story && tt > 0 && st.current.clock >= tt - 0.05) void stopRec(); }, 400); return () => clearInterval(i); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording]);

  const at = scene.steps.length ? stepAt(scene, clockUi) : null;
  const sel = selected ? scene.parts.find((p) => p.id === selected) : null;
  const allLayers = engineRef.current?.layers() ?? [];

  return (
    <div className="lab-root fixed inset-0 z-[80] flex flex-col overflow-hidden bg-[#05070a] text-white" style={{ background: 'radial-gradient(1200px 700px at 70% -10%, #10283a 0%, #05070a 55%)' }}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-white/10 px-4 py-2.5">
        <button className={btn} onClick={onBack} aria-label="Back" title="Back"><ArrowLeft size={16} /></button>
        <div className="flex items-center gap-2 whitespace-nowrap font-semibold tracking-tight"><Box size={18} className="text-[#4ce5d6]" /> 3D Lab</div>
        <div className="order-last flex w-full min-w-0 gap-1.5 overflow-x-auto pb-0.5 sm:order-none sm:ml-2 sm:w-auto sm:flex-1" role="tablist" aria-label="Scenes">
          {scenes.map((s, i) => <button key={i} role="tab" aria-selected={i === sceneIx} onClick={() => { setSceneIx(i); seek(0); setSelected(null); setStory(false); setAnswers({}); }} className={`whitespace-nowrap rounded-full border px-3 py-1 text-[13px] ${i === sceneIx ? 'border-[#4ce5d6]/60 bg-[#4ce5d6]/15 text-[#bff7f1]' : 'border-white/10 text-white/70 hover:bg-white/10'}`}>{s.title}</button>)}
        </div>
        {vr ? <button className={btn} onClick={goVr} disabled={inVr} aria-label="Enter VR"><Glasses size={15} /> <span className="hidden sm:inline">VR</span></button> : <button className={btn} onClick={toggleCardboard} aria-label="Cardboard view" title="Side-by-side view for a phone in a cardboard viewer"><Smartphone size={15} /> <span className="hidden sm:inline">{cardboard ? 'Exit cardboard' : 'Cardboard'}</span></button>}
        {recording
          ? <button className={`${btn} !border-rose-400/50 !bg-rose-500/20`} onClick={stopRec} aria-label="Stop recording"><Square size={13} fill="currentColor" /> {fmt(recSec)}<span className="hidden sm:inline"> Stop</span></button>
          : <button className={btn} onClick={startRec} aria-label="Record"><Circle size={13} className="text-rose-400" fill="currentColor" /> <span className="hidden sm:inline">Record</span></button>}
      </header>

      <nav className="order-last flex gap-1 border-t border-white/10 bg-black/40 p-1.5 backdrop-blur-xl lg:hidden" aria-label="Lab sections" style={{ paddingBottom: 'max(6px, env(safe-area-inset-bottom))' }}>
        {([['lesson', 'Lesson', Layers], ['make', 'Make', Sparkles], ['video', 'Video', Circle], ['quiz', 'Quiz', ListChecks]] as const).map(([k, label, Icon]) => <button key={k} onClick={() => setTab(k)} aria-pressed={tab === k} className={`flex flex-1 flex-col items-center gap-0.5 rounded-xl py-1.5 text-[11px] ${tab === k ? 'bg-[#4ce5d6]/15 text-[#bff7f1]' : 'text-white/55'}`}><Icon size={17} />{label}</button>)}
      </nav>
      <div className="grid min-h-0 flex-1 grid-cols-1 content-start gap-3 overflow-y-auto p-3 lg:overflow-hidden lg:grid-cols-[280px_minmax(0,1fr)_320px]">
        {/* Left: make, photos, record options */}
        <aside className="order-2 flex min-h-0 flex-col gap-3 overflow-y-auto lg:order-1">
          <section className={`${glass} p-3 ${show('make')}`}>
            <label className="text-[12px] uppercase tracking-wider text-white/50" htmlFor="lab-topic"><Sparkles size={13} className="mr-1 inline" />AI</label>
            <textarea id="lab-topic" value={topic} onChange={(e) => setTopic(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void makeScene(); }} rows={3} maxLength={300} placeholder="Any topic…" className="mt-1.5 w-full resize-none rounded-xl border border-white/10 bg-black/30 p-2.5 text-[14px] text-white placeholder:text-white/35 focus:border-[#4ce5d6]/60 focus:outline-none" />
            <label className="mt-2 flex cursor-pointer items-center gap-2 text-[13px] text-white/80"><input type="checkbox" checked={web} onChange={(e) => setWeb(e.target.checked)} className="accent-[#4ce5d6]" /> <Globe size={14} /> Web</label>
            <button className={`${btn} mt-2 w-full !bg-[#4ce5d6]/20 !border-[#4ce5d6]/40`} onClick={makeScene} disabled={busy || topic.trim().length < 3}>{busy ? <><Loader2 size={15} className="animate-spin" /> {progress?.pct ?? 0}%</> : <><Sparkles size={15} /> Build</>}</button>
            {progress && <div className="mt-3" role="status" aria-live="polite">
              <div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-[#4ce5d6] transition-all duration-500" style={{ width: `${progress.pct}%` }} /></div>
              <ul className="mt-2 space-y-1">{progress.stages.map((x) => <li key={x.key} className="flex items-center gap-2 text-[12.5px] text-white/80">{x.state === 'done' ? <Check size={13} className="text-[#4ce5d6]" /> : <Loader2 size={13} className="animate-spin text-white/60" />}{x.label}</li>)}</ul>
              {progress.details.length > 0 && <ul className="mt-2 space-y-1 border-t border-white/10 pt-2">{progress.details.map((d) => <li key={d.id} className={`flex items-start gap-2 text-[12px] ${d.done ? 'text-white/85' : 'text-white/40'}`}>{d.done ? <Check size={13} className="mt-0.5 shrink-0 text-[#4ce5d6]" /> : <Circle size={11} className="mt-1 shrink-0" />}{d.text}</li>)}</ul>}
            </div>}
          </section>

          <section className={`${glass} p-3 ${show('make')}`}>
            <div className="flex items-center gap-1.5 text-[12px] uppercase tracking-wider text-white/50"><ImagePlus size={13} /> Photos</div>
            <label className={`${btn} mt-1.5 w-full cursor-pointer`}><ImagePlus size={15} /> Add<input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { addPhoto(e.target.files?.[0]); e.target.value = ''; }} /></label>
            <ul className="mt-2 space-y-1.5">{assets.map((a) => <li key={a.id} className="flex items-center gap-2 text-[12px]"><img src={a.url} alt="" className="h-9 w-9 rounded-lg object-cover" /><span className="min-w-0 flex-1 truncate text-white/80">{a.name}</span><button className="rounded-md bg-white/10 px-1.5 py-1 hover:bg-white/20" onClick={() => place(a, 'picture')}>Picture</button><button className="rounded-md bg-white/10 px-1.5 py-1 hover:bg-white/20" onClick={() => place(a, '360')} title="360°">360°</button></li>)}</ul>
          </section>

          <section className={`${glass} p-3 ${show('video')}`}>
            <div className="flex items-center gap-1.5 text-[12px] uppercase tracking-wider text-white/50"><Circle size={13} /> Video</div>
            <label className="mt-1.5 flex cursor-pointer items-center gap-2 text-[13px] text-white/80"><input type="checkbox" checked={wantMic} onChange={(e) => setWantMic(e.target.checked)} className="accent-[#4ce5d6]" /><Mic size={14} /> Voice</label>
            <label className="mt-1 flex cursor-pointer items-center gap-2 text-[13px] text-white/80"><input type="checkbox" checked={wantCam} onChange={(e) => setWantCam(e.target.checked)} className="accent-[#4ce5d6]" /><Camera size={14} /> Camera</label>
            <label className="mt-1 flex cursor-pointer items-center gap-2 text-[13px] text-white/80"><input type="checkbox" checked={speak} onChange={(e) => setSpeak(e.target.checked)} className="accent-[#4ce5d6]" /><Volume2 size={14} /> Read aloud</label>
          </section>
          {note && <p role="status" className="rounded-xl border border-white/10 bg-black/30 p-2.5 text-[12px] leading-snug text-white/75">{note}</p>}
        </aside>

        {/* Centre: viewer */}
        <main className="order-1 flex min-w-0 flex-col gap-2 lg:order-2 lg:min-h-0">
          <div className={`${glass} relative h-[44vh] shrink-0 overflow-hidden lg:h-auto lg:min-h-0 lg:flex-1`} data-testid="lab-view">
            <canvas ref={canvasRef} className="absolute inset-0 h-full w-full touch-none" onPointerUp={onPick} aria-label={`3D view of ${scene.title}`} />
            <canvas ref={overlayRef} className={`absolute inset-0 h-full w-full touch-none ${tool === 'orbit' ? 'pointer-events-none' : 'cursor-crosshair'}`} onPointerDown={onDraw} onPointerMove={onDraw} />
            {tool === 'orbit' && !cardboard && pins.filter((p) => p.text && (selected === p.id || (canvasRef.current?.clientWidth ?? 0) >= 600)).map((p) => <button key={p.id} onClick={() => { setSelected(p.id); engineRef.current?.select(p.id); }} style={{ left: p.x, top: p.y }} className={`absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] backdrop-blur-md ${selected === p.id ? 'border-[#4ce5d6] bg-[#4ce5d6]/25 text-white' : 'border-white/20 bg-black/45 text-white/85 hover:bg-white/15'}`}>{p.text}</button>)}
            <video ref={videoRef} muted playsInline className={`absolute left-3 top-3 h-20 w-20 rounded-full border border-white/40 object-cover ${wantCam && recording ? '' : 'hidden'}`} />
            {at && story && <div className="pointer-events-none absolute inset-x-3 bottom-3 rounded-xl border border-white/10 bg-black/60 p-3 backdrop-blur-md"><div className="text-[13px] font-semibold text-[#4ce5d6]">{at.index + 1}. {scene.steps[at.index].title}</div><p className="mt-0.5 text-[13px] leading-snug text-white/90">{scene.steps[at.index].caption}</p></div>}
            <div className="absolute right-3 top-3 flex gap-1.5">
              <button className={`${btn} !p-2 ${tool === 'pen' ? '!border-[#4ce5d6]/60 !bg-[#4ce5d6]/20' : ''}`} onClick={() => setTool(tool === 'pen' ? 'orbit' : 'pen')} aria-label="Draw" aria-pressed={tool === 'pen'}><Pencil size={15} /></button>
              {tool !== 'orbit' && <>
                {PEN.map((c) => <button key={c} onClick={() => { setPen(c); setTool('pen'); }} aria-label={`Pen ${c}`} className={`h-8 w-8 rounded-full border-2 ${pen === c && tool === 'pen' ? 'border-white' : 'border-white/20'}`} style={{ background: c }} />)}
                <button className={`${btn} !p-2 ${tool === 'eraser' ? '!border-[#4ce5d6]/60' : ''}`} onClick={() => setTool('eraser')} aria-label="Eraser"><Eraser size={15} /></button>
                <button className={`${btn} !p-2`} onClick={() => { const x = st.current.strokes.pop(); if (x) st.current.redo.push(x); redraw(); }} aria-label="Undo"><Undo2 size={15} /></button>
                <button className={`${btn} !p-2`} onClick={() => { const x = st.current.redo.pop(); if (x) st.current.strokes.push(x); redraw(); }} aria-label="Redo"><Redo2 size={15} /></button>
                <button className={`${btn} !p-2`} onClick={() => { st.current.strokes = []; redraw(); }} aria-label="Clear"><Trash2 size={15} /></button>
              </>}
            </div>
          </div>
          <div className={`${glass} flex items-center gap-3 px-3 py-2`}>
            <button className={`${btn} !p-2`} onClick={() => setPlaying(!playing)} aria-label={playing ? 'Pause' : 'Play'}>{playing ? <Pause size={16} /> : <Play size={16} />}</button>
            <input type="range" aria-label="Time" min={0} max={story && total ? total : scene.duration} step={0.01} value={story && total ? Math.min(clockUi, total) : ((clockUi % scene.duration) + scene.duration) % scene.duration} onChange={(e) => seek(Number(e.target.value))} className="min-w-0 flex-1 accent-[#4ce5d6]" />
            <span className="w-24 text-right text-[12px] tabular-nums text-white/60">{story && total ? `${fmt(Math.min(clockUi, total))} / ${fmt(total)}` : `${(((clockUi % scene.duration) + scene.duration) % scene.duration).toFixed(1)}s / ${scene.duration}s`}</span>
            <select aria-label="Speed" value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-[12px]">{[0.25, 0.5, 1, 1.5, 2].map((v) => <option key={v} value={v}>{v}×</option>)}</select>
            {scene.steps.length > 0 && <button className={`${btn} ${story ? '!border-[#4ce5d6]/50 !bg-[#4ce5d6]/15' : ''}`} onClick={() => { const on = !story; setStory(on); if (on) seek(0); }} aria-label="Lesson" aria-pressed={story} title="Lesson">{story ? <Box size={15} /> : <ListChecks size={15} />}</button>}
          </div>
          {result && <div className={`${glass} flex flex-wrap items-center gap-3 p-3`}><video src={result.url} controls className="h-24 rounded-lg" /><div className="text-[13px]"><div className="font-medium">{fmt(result.seconds)} · {result.ext.toUpperCase()}</div></div><a className={btn} href={result.url} download={`${scene.title.replace(/[^\w]+/g, '-')}.${result.ext}`}><Download size={15} aria-label="Download" /></a></div>}
        </main>

        {/* Right: lesson, layers, part, quiz, sources */}
        <aside className="order-3 flex min-h-0 flex-col gap-3 overflow-y-auto">
          <section className={`${glass} p-3 ${show('lesson')}`}><div className="text-[15px] font-semibold">{scene.title}</div>{scene.topic && <p className="mt-0.5 text-[12px] text-white/50">{scene.topic}</p>}</section>
          {(detailsOf[scene.title]?.length ?? 0) > 0 && <section className={`${glass} p-3 ${show('lesson')}`}><div className="mb-1.5 flex items-center gap-1.5 text-[12px] uppercase tracking-wider text-white/50"><Check size={13} /> Details {detailsOf[scene.title].filter((d) => d.done).length}/{detailsOf[scene.title].length}</div><ul className="space-y-1">{detailsOf[scene.title].map((d) => <li key={d.id} className={`flex items-start gap-2 text-[12.5px] ${d.done ? 'text-white/85' : 'text-white/40'}`}>{d.done ? <Check size={13} className="mt-0.5 shrink-0 text-[#4ce5d6]" /> : <Circle size={11} className="mt-1 shrink-0" />}{d.text}</li>)}</ul></section>}
          {scene.steps.length > 0 && <section className={`${glass} p-3 ${show('lesson')}`}><div className="mb-1.5 text-[12px] uppercase tracking-wider text-white/50">Lesson</div>
            <ol className="space-y-1">{scene.steps.map((s, i) => <li key={i}><button onClick={() => gotoStep(i)} className={`flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] ${story && at?.index === i ? 'bg-[#4ce5d6]/15 text-white' : 'text-white/75 hover:bg-white/10'}`}><span className="mt-0.5 text-[11px] text-white/40">{i + 1}</span><span className="flex-1">{s.title}</span><ChevronRight size={14} className="mt-0.5 opacity-40" /></button></li>)}</ol></section>}
          <section className={`${glass} p-3 ${show('lesson')}`}><div className="mb-1.5 flex items-center gap-1.5 text-[12px] uppercase tracking-wider text-white/50"><Layers size={13} /> Layers</div>
            <div className="flex flex-wrap gap-1.5">{allLayers.map((l) => { const on = layers.includes(l); return <button key={l} aria-pressed={on} onClick={() => setLayers(on ? layers.filter((x) => x !== l) : [...layers, l])} className={`rounded-full border px-2.5 py-1 text-[12px] ${on ? 'border-[#4ce5d6]/50 bg-[#4ce5d6]/15 text-white' : 'border-white/10 text-white/50 hover:bg-white/10'}`}>{l}</button>; })}</div></section>
          {sel && <section className={`${glass} p-3 ${show('lesson')}`}><div className="text-[14px] font-semibold">{sel.label || sel.id}</div><p className="mt-1 text-[13px] leading-snug text-white/75">{sel.info || 'Tap other parts to learn about them.'}</p></section>}
          {scene.quiz.length > 0 && <section className={`${glass} p-3 ${show('quiz')}`}><div className="mb-1.5 flex items-center gap-1.5 text-[12px] uppercase tracking-wider text-white/50"><ListChecks size={13} /> Quiz</div>
            <div className="space-y-3">{scene.quiz.map((q, qi) => <div key={qi}><p className="text-[13px] font-medium">{q.q}</p><div className="mt-1 space-y-1">{q.options.map((o, oi) => { const a = answers[qi]; const done = a !== undefined; return <button key={oi} disabled={done} onClick={() => setAnswers({ ...answers, [qi]: oi })} className={`block w-full rounded-lg border px-2.5 py-1.5 text-left text-[12.5px] ${done && oi === q.answer ? 'border-emerald-400/60 bg-emerald-500/15' : done && a === oi ? 'border-rose-400/60 bg-rose-500/15' : 'border-white/10 hover:bg-white/10'}`}>{o}</button>; })}</div>{answers[qi] !== undefined && q.explain && <p className="mt-1 text-[12px] text-white/60">{q.explain}</p>}</div>)}</div></section>}
          {scene.sources.length > 0 && <section className={`${glass} p-3 ${show('quiz')}`}><div className="mb-1.5 flex items-center gap-1.5 text-[12px] uppercase tracking-wider text-white/50"><Globe size={13} /> Sources</div><ul className="space-y-1">{scene.sources.map((s, i) => <li key={i}><a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="block truncate text-[12.5px] text-[#8ab4ff] hover:underline">{s.title}</a></li>)}</ul></section>}
        </aside>
      </div>
    </div>
  );
}
