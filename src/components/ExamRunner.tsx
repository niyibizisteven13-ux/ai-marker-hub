import { screenSetupOpen } from '../utils/mySebScreenSetup';
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, CameraOff, Clock, Pause, ShieldCheck, TriangleAlert } from 'lucide-react';
import DynamicForm from './DynamicForm';
import { FaceWatch, frameStatus, normalizeExam, type FrameStatus, type WatchState } from '../../shared/examRules';
import { createFaceDetector, type FaceDetector } from '../lib/faceDetector';
import { cameraErrorMessage } from '../utils/cameraErrors';
import { browserStores, clearHandle, createAutosaver, loadHandle, readDraft, saveHandle, writeDraft, type SaveState } from '../utils/examDraft';

/**
 * A timed test on the student's side. The clock belongs to the server: this page asks for the time left every few
 * seconds and only displays it. Before the start the student gives their registration number and, when the test has
 * a camera rule, shows their face in the frame once; then the clock starts. During the test the camera watches only
 * whether a face is in the frame (on this device; no picture is sent or stored). A short look away is a countdown;
 * a long one is reported, and with the "pause" rule the test stops until the lecturer resumes it.
 * When the time is up the page sends what the student has.
 */

interface SessionView {
  id: string; status: 'running' | 'paused' | 'submitted' | 'ended'; serverNow: number; remainingMs: number; totalMs: number; endsAt: number | null;
  pause: { by: 'student' | 'system' | 'lecturer'; reason: string } | null; camera: 'off' | 'warn' | 'pause'; graceSeconds: number; studentName: string;
  accommodations: { largeText: boolean; voiceAnswers: boolean; breaks: boolean; cameraExempt: boolean; extraTimePercent: number } | null;
  leaves: number; leaveAction: 'record' | 'warn' | 'pause' | 'end'; maxLeaves: number; requireFullscreen: boolean;
  secret?: string;
}
type Props = { schema: any; uploadFile?: React.ComponentProps<typeof DynamicForm>['uploadFile']; onSubmit: (answers: any) => Promise<any> };

const BASE = '/api/form-exams/public';
const mmss = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${String(Math.floor(s / 3600) ? Math.floor(s / 3600) + ':' : '')}${String(Math.floor((s % 3600) / 60)).padStart(Math.floor(s / 3600) ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`; };
/** The session is remembered in local storage too, so a closed tab or a browser crash does not lock the student out of their own attempt. */
const store = {
  get(id: string) { return loadHandle(browserStores(), id); },
  set(id: string, v: { sid: string; secret: string }) { saveHandle(browserStores(), id, v); },
  clear(id: string) { clearHandle(browserStores(), id); },
};
const draftKeyOf = (sid: string) => `exam-draft:${sid}`;
const card = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6';
const field = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-[15px] text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-300';
const FRAME_HELP: Record<FrameStatus, string> = { ok: 'Your face is in the frame.', no_face: 'No face found. Look at the camera.', partial: 'Move back so your whole face is in the frame.', multiple: 'Only you should be in the frame.' };

export default function ExamRunner({ schema, uploadFile, onSubmit }: Props) {
  const formId: string = schema.id;
  const exam = useMemo(() => normalizeExam(schema.exam), [schema.exam]);
  const [studentId, setStudentId] = useState('');
  const [name, setName] = useState('');
  const [consent, setConsent] = useState(false);
  const [view, setView] = useState<SessionView | null>(null);
  const [phase, setPhase] = useState<'intro' | 'setup' | 'running'>('intro');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const [watch, setWatch] = useState<WatchState | null>(null);
  const [camError, setCamError] = useState<string | null>(null);
  const [camTry, setCamTry] = useState(0);
  const [fsOut, setFsOut] = useState(false);

  const [saveState, setSaveState] = useState<SaveState>('idle');
  const sess = useRef<{ sid: string; secret: string } | null>(null);
  const offset = useRef(0);
  const controlRef = useRef<{ submitNow: () => Promise<void> } | null>(null);
  const submitted = useRef(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const call = useCallback(async (path: string, init: RequestInit = {}) => {
    const res = await fetch(`${BASE}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(sess.current ? { 'x-exam-token': sess.current.secret } : {}), ...(init.headers || {}) } });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(body.error || 'Something went wrong. Try again.'), { code: body.code, status: res.status });
    return body;
  }, []);
  const accept = useCallback((v: SessionView) => { offset.current = v.serverNow - Date.now(); setView((cur) => ({ ...(cur ?? {}), ...v } as SessionView)); return v; }, []);
  // Answers are saved on the server while the student works, retried until it works, so nothing depends on this page staying open.
  const saver = useRef<ReturnType<typeof createAutosaver> | null>(null);
  useEffect(() => {
    const s = createAutosaver({
      save: (answers) => { const cur = sess.current; if (!cur) return Promise.resolve(); return call(`/session/${cur.sid}/answers`, { method: 'POST', body: JSON.stringify({ answers }), keepalive: true }); },
      onState: setSaveState,
    });
    saver.current = s;
    const flush = () => { void s.flush(); };
    const onHide = () => { if (document.hidden) flush(); };
    window.addEventListener('online', flush); window.addEventListener('pagehide', flush); document.addEventListener('visibilitychange', onHide);
    return () => { window.removeEventListener('online', flush); window.removeEventListener('pagehide', flush); document.removeEventListener('visibilitychange', onHide); s.stop(); if (saver.current === s) saver.current = null; };
  }, [call]);
  /** Puts the server's copy of the answers where the form looks for them, if it is newer than this device's copy. */
  const restoreFromServer = useCallback(async (sid: string) => {
    try {
      const srv = await call(`/session/${sid}/draft`);
      if (!srv?.savedAt || !srv.answers || !Object.keys(srv.answers).length) return;
      const key = draftKeyOf(sid);
      const local = readDraft(localStorage, key);
      const serverAtOnThisClock = srv.savedAt - offset.current;
      if (!local || serverAtOnThisClock > local.at) writeDraft(localStorage, key, srv.answers, serverAtOnThisClock);
    } catch { /* offline: this device's own copy is used */ }
  }, [call]);
  const sendEvent = useCallback((type: string, seconds?: number) => {
    if (!sess.current) return;
    void call(`/session/${sess.current.sid}/event`, { method: 'POST', body: JSON.stringify({ type, seconds }) }).then(accept).catch(() => undefined);
  }, [call, accept]);

  // Back on the page after a refresh, a closed tab or a crash: the session is still there (the clock never stopped). If the connection is
  // down or the server is busy, it keeps trying; only a session the server no longer knows is forgotten.
  useEffect(() => {
    const saved = store.get(formId);
    if (!saved) return;
    let cancelled = false, timer = 0;
    sess.current = saved;
    const attempt = () => {
      call(`/session/${saved.sid}`).then(async (v: SessionView) => {
        if (cancelled) return;
        accept(v); await restoreFromServer(saved.sid);
        if (!cancelled) setPhase(v.status === 'paused' && v.pause?.reason === 'setup' ? 'setup' : 'running');
      }).catch((e) => {
        if (cancelled) return;
        if (e?.status === undefined || e.status >= 500 || e.status === 429) { timer = window.setTimeout(attempt, 3000); return; }
        sess.current = null;
        if (e.status === 404) store.clear(formId);
      });
    };
    attempt();
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [formId, call, accept, restoreFromServer]);

  const start = async () => {
    setBusy(true); setError(null);
    // Full screen has to be asked for from the click that starts the test.
    if (exam.requireFullscreen) { try { await document.documentElement.requestFullscreen?.(); } catch { /* not available on this browser */ } }
    try {
      const v: SessionView = await call(`/${formId}/start`, { method: 'POST', body: JSON.stringify({ studentId: studentId.trim(), name: name.trim() }) });
      sess.current = { sid: v.id, secret: v.secret! }; store.set(formId, sess.current);
      accept(v);
      setPhase(v.camera !== 'off' ? 'setup' : 'running');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not start.'); } finally { setBusy(false); }
  };

  // The server's state every few seconds (also catches the lecturer pausing, resuming, adding time or ending).
  useEffect(() => {
    if (phase === 'intro') return;
    const t = window.setInterval(() => { if (sess.current) call(`/session/${sess.current.sid}`).then(accept).catch(() => undefined); }, 5000);
    return () => window.clearInterval(t);
  }, [phase, call, accept]);
  useEffect(() => { const t = window.setInterval(() => setTick((n) => n + 1), 250); return () => window.clearInterval(t); }, []);

  const remainingMs = !view ? 0 : view.status === 'running' && view.endsAt ? Math.max(0, view.endsAt - (Date.now() + offset.current)) : view.remainingMs;
  void tick;

  // Time is up (or the lecturer ended the test): the page sends what the student has.
  useEffect(() => {
    if (phase !== 'running' || !view || submitted.current) return;
    if (view.status === 'ended' || (view.status === 'running' && remainingMs <= 0)) {
      submitted.current = true;
      void controlRef.current?.submitNow();
    }
  });

  // Leaving the page is recorded (the lecturer sees it; it never changes a mark). A page cannot stop a new tab or
  // another program, but it can see that this window lost focus (another tab, another window, another app) and
  // keep the obvious shortcuts from working. A lockdown browser (Safe Exam Browser) is what really blocks them.
  useEffect(() => {
    if (phase !== 'running') return;
    let away = false, timer = 0, lastShortcut = 0;
    const out = () => { if (!screenSetupOpen() && !away) { away = true; sendEvent('tab_hidden'); } };
    const back = () => { window.clearTimeout(timer); if (away) { away = false; sendEvent('tab_back'); } };
    const onVis = () => (document.hidden ? out() : back());
    // Losing focus for a moment (a notification) is ignored: it counts after 1.5 seconds.
    const onBlur = () => { if (screenSetupOpen()) return; window.clearTimeout(timer); timer = window.setTimeout(() => { if (!document.hasFocus()) out(); }, 1500); };
    const blocked = () => { const now = Date.now(); if (now - lastShortcut > 1000) { lastShortcut = now; sendEvent('shortcut_blocked'); } };
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      // Print, save, view source, find, developer tools, new window; and the developer-tools key.
      if ((mod && ['p', 's', 'u', 'f', 'o'].includes(k)) || (mod && e.shiftKey && ['i', 'j', 'c', 'n', 'p'].includes(k)) || e.key === 'F12' || (e.altKey && e.key === 'Tab' && false)) { e.preventDefault(); blocked(); }
    };
    const onKeyUp = (e: KeyboardEvent) => { if (e.key === 'PrintScreen') { void navigator.clipboard?.writeText('').catch(() => undefined); blocked(); } };
    const onMenu = (e: Event) => { e.preventDefault(); blocked(); };
    const onUnload = (e: BeforeUnloadEvent) => { if (!submitted.current) { e.preventDefault(); e.returnValue = ''; } };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('blur', onBlur); window.addEventListener('focus', back);
    window.addEventListener('keydown', onKey, true); window.addEventListener('keyup', onKeyUp);
    document.addEventListener('contextmenu', onMenu);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('blur', onBlur); window.removeEventListener('focus', back);
      window.removeEventListener('keydown', onKey, true); window.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('contextmenu', onMenu);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [phase, sendEvent]);

  // Full screen (when the creator asks for it): leaving it is recorded like leaving the page.
  useEffect(() => {
    if (phase !== 'running' || !view?.requireFullscreen || !document.documentElement.requestFullscreen) return;
    const onChange = () => { const out = !document.fullscreenElement; setFsOut(out); if (screenSetupOpen()) return; sendEvent(out ? 'fullscreen_exit' : 'fullscreen_back'); };
    document.addEventListener('fullscreenchange', onChange);
    setFsOut(!document.fullscreenElement);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [phase, view?.requireFullscreen, sendEvent]);

  // The camera: only while there is a camera rule, and only to see whether a face is in the frame.
  const camera = view?.camera ?? 'off';
  const needCamera = camera !== 'off' && (phase === 'setup' || phase === 'running') && view?.status !== 'ended';
  useEffect(() => {
    if (!needCamera) return;
    let stop = false;
    let stream: MediaStream | null = null;
    let detector: FaceDetector | null = null;
    let timer = 0;
    const faceWatch = new FaceWatch((view?.graceSeconds ?? exam.graceSeconds) * 1000);
    let okSince: number | null = null;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
        if (stop) { stream.getTracks().forEach((t) => t.stop()); return; }
        const video = videoRef.current;
        if (video) { video.srcObject = stream; await video.play().catch(() => undefined); }
        stream.getVideoTracks()[0]?.addEventListener('ended', () => { if (!stop) { setCamError('The camera stopped. Check it is not used by another app, then try again.'); sendEvent('camera_stopped'); } });
        detector = await createFaceDetector();
        if (stop) { detector.close(); return; }
        setCamError(null);
        timer = window.setInterval(() => {
          const v = videoRef.current;
          if (!v || !detector) return;
          const status = frameStatus(detector.detect(v, performance.now()));
          const { state, events } = faceWatch.feed(status, Date.now());
          setWatch(state);
          for (const e of events) sendEvent(e.type, e.seconds);
          if (phaseRef.current === 'setup') {
            if (status === 'ok') { okSince ??= Date.now(); if (Date.now() - okSince >= 2500) { okSince = null; sendEvent('camera_ok'); setPhase('running'); } } else okSince = null;
          }
        }, 600);
      } catch (e) {
        if (stop) return;
        const reason = cameraErrorMessage(e);
        setCamError(stream
          ? 'The camera works, but the face check could not start on this device. Try again, or tell your lecturer.'
          : `${reason} If you cannot use a camera, tell your lecturer: they can set you up without it.`);
        sendEvent('camera_denied');
      }
    })();
    return () => { stop = true; window.clearInterval(timer); detector?.close(); stream?.getTracks().forEach((t) => t.stop()); if (videoRef.current) videoRef.current.srcObject = null; };
  }, [needCamera, camTry]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleBreak = async (on: boolean) => {
    try { accept(await call(`/session/${sess.current!.sid}/break`, { method: 'POST', body: JSON.stringify({ on }) })); } catch (e) { setError(e instanceof Error ? e.message : 'Could not change the break.'); }
  };

  const examSchema = useMemo(() => ({ ...schema, allowMultipleResponses: false }), [schema]);
  const submitAnswers = useCallback(async (answers: any) => {
    const res = await onSubmit({ ...answers, _exam: sess.current ? { sid: sess.current.sid, token: sess.current.secret } : undefined });
    // Handed in and confirmed by the server: the saved copies are not needed any more.
    saver.current?.stop(); store.clear(formId);
    return res;
  }, [onSubmit, formId]);

  /* ------------------------------------------------------------ views */
  // Tests that need Safe Exam Browser cannot be started in a normal browser.
  const inSeb = /\bSEB\b/.test(navigator.userAgent);
  if (phase === 'intro' && exam.requireSeb && !inSeb) {
    return (
      <div className="mx-auto max-w-xl">
        <section className={`${card} space-y-3`}>
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-600"><ShieldCheck size={16} />Safe Exam Browser needed</p>
          <h1 className="text-2xl font-bold text-slate-900">{schema.title}</h1>
          <p className="text-sm leading-relaxed text-slate-700">This test can only be taken in <strong>Safe Exam Browser</strong>, a free program that keeps the exam on your screen. Install it, then open this link inside it. Your lecturer or invigilator will tell you how.</p>
          <a href="https://safeexambrowser.org/download_en.html" target="_blank" rel="noreferrer" className="inline-block rounded-xl bg-slate-900 px-5 py-3 font-semibold text-white">Download Safe Exam Browser</a>
        </section>
      </div>
    );
  }
  if (phase === 'intro') {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        <section className={card}>
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-600"><Clock size={16} />Timed test</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">{schema.title}</h1>
          <ul className="mt-3 space-y-1.5 text-sm leading-relaxed text-slate-700">
            <li>You have <strong>{exam.minutes} minutes</strong> (more if you have extra time set up). The clock is kept by the server: refreshing the page does not stop it.</li>
            <li>When the time is up, your answers are sent automatically.</li>
            {exam.camera !== 'off' && <li>Your camera checks that <strong>your face is in the frame</strong>. This happens on your device: <strong>no video or picture is recorded or sent</strong>; your lecturer only sees events like “face out of frame for 9 seconds”.{exam.camera === 'pause' ? ' If your face leaves the frame for more than a few seconds, the test pauses until your lecturer resumes it.' : ''}</li>}
            <li>Leaving this page is recorded. Pasting into typed answers may be turned off.</li>
          </ul>
        </section>
        <section className={`${card} space-y-3`}>
          <label className="block"><span className="mb-1 block text-sm font-medium text-slate-700">Registration number</span>
            <input value={studentId} onChange={(e) => setStudentId(e.target.value)} maxLength={40} autoComplete="off" inputMode="numeric" placeholder="e.g. 222001234" className={field} /></label>
          {!exam.courseId && <label className="block"><span className="mb-1 block text-sm font-medium text-slate-700">Your full name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" className={field} /></label>}
          {exam.camera !== 'off' && (
            <label className="flex cursor-pointer items-start gap-3 text-sm text-slate-700"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-5 w-5" />
              <span>I understand my camera is used on this device to check my face is in the frame, and that nothing is recorded or sent. If I cannot use a camera I will tell my lecturer before I start.</span></label>
          )}
          {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
          <button type="button" disabled={busy || !studentId.trim() || (!exam.courseId && !name.trim()) || (exam.camera !== 'off' && !consent)} onClick={() => void start()}
            className="w-full rounded-xl bg-slate-900 px-4 py-3.5 text-[15px] font-semibold text-white disabled:opacity-40">{busy ? 'Starting…' : 'Start the test'}</button>
          <p className="text-center text-xs text-slate-500">The clock starts when your camera check passes (or right away without a camera check).</p>
        </section>
      </div>
    );
  }

  const paused = view?.status === 'paused' && phase === 'running';
  const reason = view?.pause?.reason;
  const low = remainingMs > 0 && remainingMs < 5 * 60_000;
  const zoom = view?.accommodations?.largeText ? 1.2 : 1;
  const preview = (small: boolean) => (
    <div className={`relative overflow-hidden rounded-xl bg-slate-900 ${small ? 'h-16 w-20' : 'mx-auto aspect-[4/3] w-full max-w-sm'}`}>
      <video ref={videoRef} muted playsInline autoPlay className="h-full w-full -scale-x-100 object-cover" aria-label="Your camera" />
      {!small && <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center"><div className={`h-[78%] w-[52%] rounded-[50%] border-4 ${watch?.status === 'ok' ? 'border-emerald-400' : 'border-white/70'}`} /></div>}
    </div>
  );

  if (phase === 'setup') {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        <section className={`${card} space-y-3`}>
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-600"><Camera size={16} />Camera check</p>
          <h1 className="text-xl font-bold text-slate-900">Show your face in the oval</h1>
          <p className="text-sm text-slate-600">Sit at your usual place with light on your face. Hold still for a moment: the test and its clock start when the oval turns green.</p>
          {camError ? (
            <div role="alert" className="space-y-3 rounded-xl bg-rose-50 p-4 text-sm text-rose-900"><p className="flex items-start gap-2"><CameraOff size={18} className="mt-0.5 shrink-0" />{camError}</p>
              <button type="button" onClick={() => { setCamError(null); setCamTry((n) => n + 1); }} className="rounded-lg bg-rose-700 px-4 py-2 font-semibold text-white">Try the camera again</button></div>
          ) : (<>{preview(false)}<p role="status" className="text-center text-sm font-medium text-slate-700">{watch ? FRAME_HELP[watch.status] : 'Starting the camera…'}</p></>)}
          <p className="text-xs text-slate-500">Your time has not started yet.</p>
        </section>
      </div>
    );
  }

  return (
    <div style={zoom !== 1 ? { zoom } : undefined}>
      <div className="sticky top-0 z-30 mb-4 flex items-center gap-3 rounded-2xl border border-slate-200 bg-white/95 px-4 py-3 shadow-sm backdrop-blur">
        <Clock size={18} className={low ? 'text-rose-600' : 'text-slate-500'} />
        <div className="min-w-0 flex-1">
          <p role="timer" aria-live="off" className={`text-xl font-bold tabular-nums ${low ? 'text-rose-600' : 'text-slate-900'}`}>{mmss(remainingMs)}</p>
          <p className="truncate text-xs text-slate-500" role="status" aria-live="polite">{saveState === 'saved' ? 'Answers saved · ' : saveState === 'saving' ? 'Saving… · ' : saveState === 'offline' ? 'Not saved yet, your answers are kept on this device and we keep trying · ' : ''}{view?.studentName}{view?.accommodations && view.accommodations.extraTimePercent > 0 ? ` · +${view.accommodations.extraTimePercent}% time` : ''}</p>
        </div>
        {camera !== 'off' && (
          <div className="flex items-center gap-2">
            <span className={`hidden text-xs font-medium sm:block ${watch?.state === 'ok' ? 'text-emerald-700' : 'text-amber-700'}`}>{watch ? (watch.state === 'ok' ? 'Face in frame' : watch.state === 'warning' ? `Come back: ${watch.secondsLeft}s` : 'Face lost') : 'Camera…'}</span>
            {preview(true)}
          </div>
        )}
        {view?.accommodations?.breaks && !paused && <button type="button" onClick={() => void toggleBreak(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700"><Pause size={14} />Break</button>}
      </div>
      {camera !== 'off' && watch?.state === 'warning' && (
        <p role="alert" className="mb-3 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900"><TriangleAlert size={16} />{FRAME_HELP[watch.status]} The test pauses in {watch.secondsLeft} s.</p>
      )}
      {camera !== 'off' && camError && <p role="alert" className="mb-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{camError} <button type="button" className="font-semibold underline" onClick={() => { setCamError(null); setCamTry((n) => n + 1); }}>Try again</button></p>}
      {view && view.leaveAction !== 'record' && view.leaves > 0 && (
        <p role="alert" className="mb-3 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900"><TriangleAlert size={16} />
          {view.leaveAction === 'warn' ? `You have left the page or full screen ${view.leaves} time${view.leaves === 1 ? '' : 's'}. Your lecturer will see this.`
            : `You have left the page or full screen ${view.leaves} of ${view.maxLeaves} allowed times. After that the test ${view.leaveAction === 'pause' ? 'pauses until your lecturer resumes it' : 'ends and your answers are sent'}.`}
        </p>
      )}
      {fsOut && view?.requireFullscreen && document.documentElement.requestFullscreen && (
        <p role="alert" className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">This test needs full screen.
          <button type="button" onClick={() => void document.documentElement.requestFullscreen().catch(() => undefined)} className="rounded-lg bg-amber-700 px-3 py-1.5 font-semibold text-white">Return to full screen</button></p>
      )}
      {view?.camera === 'off' && view.accommodations?.cameraExempt && <p className="mb-3 flex items-center gap-2 rounded-xl bg-slate-100 px-4 py-2.5 text-sm text-slate-700"><ShieldCheck size={16} />You are sitting this test without the camera check.</p>}
      <div className="relative">
        <Suspense fallback={null}>
          <DynamicForm schema={examSchema} uploadFile={uploadFile} onSubmit={submitAnswers} controlRef={controlRef} locked={paused} draftKey={`exam-${formId}`} persistKey={view?.id ? draftKeyOf(view.id) : undefined} onAnswersChange={(a) => saver.current?.change(a)}
            poolSeed={view?.id} timeFactor={1 + (view?.accommodations?.extraTimePercent ?? 0) / 100} />
        </Suspense>
        {paused && (
          <div role="alertdialog" aria-live="assertive" aria-label="Test paused" className="absolute inset-0 z-20 flex items-start justify-center rounded-2xl bg-white/90 p-6 backdrop-blur-md">
            <div className="mt-10 max-w-sm space-y-3 text-center">
              <Pause size={32} className="mx-auto text-slate-500" />
              <h2 className="text-lg font-bold text-slate-900">Test paused</h2>
              <p className="text-sm text-slate-700">
                {reason === 'break' ? 'You are on a break. The clock is stopped.'
                  : reason === 'lecturer' ? 'Your lecturer paused the test. The clock is stopped.'
                    : reason === 'leave_limit' ? 'You left the page or full screen more times than allowed. The clock is stopped. Your lecturer will decide whether to resume.'
                    : reason === 'face_lost' ? 'Your face left the frame. The clock is stopped. Put your face back in the frame; your lecturer will resume the test.'
                      : reason === 'camera_denied' || reason === 'camera_stopped' ? 'The camera is not working. The clock is stopped. Fix the camera and tell your lecturer.'
                        : 'The clock is stopped. Wait for your lecturer.'}
              </p>
              {reason === 'break' && <button type="button" onClick={() => void toggleBreak(false)} className="rounded-xl bg-slate-900 px-5 py-3 font-semibold text-white">Continue the test</button>}
              {(reason === 'face_lost') && watch?.state === 'ok' && <p className="text-sm font-medium text-emerald-700">Your face is back in the frame. Waiting for your lecturer.</p>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
