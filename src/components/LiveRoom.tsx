import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { studentInvite } from '../../shared/mysebShare';
import { authFetch } from '../utils/authFetch';
import MySebPayPanel, { type Payment } from './MySebPayPanel';
import { WATCH_BATCH, WATCH_GAP_MS, gridQuality, startUpMs, tileLiveState, tuneOpus, type Quality, type QualityPref } from '../utils/liveQuality';
import { helpFor, reasonWords, type HelpAction } from '../utils/studentHelp';

/**
 * The live room: every student in a MySEB test or hand-in on one screen. A tile per student shows the camera picture (if you
 * asked for it), the question they are on, and what they did; Resume and End are on the tile. Nothing else to learn.
 */
type Status = 'IN_EXAM' | 'PAUSED' | 'LEFT' | 'ENDED';
type Source = 'camera' | 'screen' | 'both';
interface Alert { id: string; name: string; text: string; ended: boolean }
interface Student {
  id: string; student_name: string; status: Status; client_type: string; platform: string | null; violation_count: number;
  last_violation: string | null; pause_reason: string | null; end_reason: string | null; seen_ago: number;
  preparing?: boolean; auth_pending?: boolean; aside_seconds?: number; reinstated_count?: number; given_back_seconds?: number; id_status?: string; has_partial?: boolean;
  live: { question: { index: number | null; total: number | null; label: string } | null; camera: string; screen_state?: string; screen_stopped_at?: number; frame: string | null; frame_age: number | null; screen?: string | null; screen_age?: number | null } | null;
}
interface Room { exam: { title: string; status: string; live_faces: boolean; live_mode?: 'off' | 'pictures' | 'live'; live_sound?: boolean; live_source?: Source; leave_action?: string; allow_web?: boolean; web_strict?: boolean; multi_face?: 'off' | 'warn' | 'end'; id_check?: boolean; web_devices?: 'any' | 'ios'; automatic_origins?: string[]; extra_origins?: string[] }; counts: Record<Status, number> & { PREPARING?: number }; students: Student[] }
interface AgentView { rules: { on: boolean; autoResume: boolean; afterSeconds: number; maxResumes: number; endAfterMax: boolean; level: 'watch' | 'assist' | 'run'; dryRun: boolean; maxAddMinutes: number; maxRoomPauses: number; serious: 'flag' | 'end'; seriousStrikes: number; autoClose: boolean; closeAfterMinutes: number; opensAt: string | null; closesAt: string | null; vision: boolean; maxPictures: number }; report?: { at: string; text: string }; usage: { roomPauses: number; addedMinutes: number; notices: number }; resumed: number; log: Array<{ at: string; kind: string; student?: string; text: string }> }
interface Code { display: string; qrSvg: string; expiresAt: string; joinUrl?: string }

const LABEL: Record<Status, string> = { IN_EXAM: 'In the test', PAUSED: 'Paused', LEFT: 'Left', ENDED: 'Finished' };
const studentLabel = (s: Student) => s.status !== 'ENDED' && s.preparing ? (s.auth_pending ? 'Signing in privately' : 'Preparing') : LABEL[s.status];
const TONE: Record<Status, string> = { IN_EXAM: 'bg-emerald-600', PAUSED: 'bg-amber-600', LEFT: 'bg-rose-600', ENDED: 'bg-slate-500' };
const RING: Record<Status, string> = { IN_EXAM: 'border-slate-200', PAUSED: 'border-amber-400 ring-2 ring-amber-200', LEFT: 'border-rose-400 ring-2 ring-rose-200', ENDED: 'border-slate-200 opacity-70' };
const WHY: Record<string, string> = {
  leave: 'Left the test screen', background: 'Left the app', blur: 'Switched window', heartbeat_lost: 'Lost connection', screenshot: 'Tried a screenshot',
  copy: 'Tried to copy', paste: 'Tried to paste', cut: 'Tried to cut', devtools: 'Opened developer tools', shortcut: 'Pressed a blocked key', close_attempt: 'Tried to close the app',
  extra_display: 'Second screen', forbidden_app: 'Remote or recording app', fullscreen_exit: 'Left full screen', split_screen: 'Split screen', screen_recording: 'Screen recording',
  id_refused: 'Student card refused', visibility_hidden: 'Hid the tab', screen_share_stopped: 'Stopped sharing the screen', token_misuse: 'Used the key from another place', teacher: 'Paused by you',
  face_missing: 'Face left the camera', camera_off: 'Turned the camera off', multiple_faces: 'More than one face', face_check_unavailable: 'Face check could not load',
};
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const why = (k: string | null) => (k ? WHY[k] ?? k : '');

/* The live room is a dark "control room": pictures stand out, and the lecturer's eyes are not tired after an hour of watching. */
const FOCUS = 'touch-manipulation outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950';
const dBtn = `min-h-11 rounded-xl border border-white/15 bg-white/5 px-4 text-sm font-semibold text-slate-100 hover:bg-white/10 active:bg-white/15 disabled:opacity-40 md:min-h-10 md:px-3.5 ${FOCUS}`;
const dPrimary = `min-h-11 rounded-xl bg-blue-500 px-4 text-sm font-bold text-white hover:bg-blue-400 active:bg-blue-600 disabled:opacity-40 md:min-h-10 ${FOCUS}`;
const dDanger = `min-h-11 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white hover:bg-rose-500 active:bg-rose-700 disabled:opacity-40 md:min-h-10 md:px-3.5 ${FOCUS}`;
const dSelect = 'min-h-11 w-full min-w-0 truncate rounded-lg border border-white/15 bg-slate-800 px-2.5 text-base font-semibold text-slate-100 outline-none focus:border-blue-400 md:min-h-9 md:text-sm';
const RING_D: Record<Status, string> = { IN_EXAM: 'border-slate-800', PAUSED: 'border-amber-500/70 ring-2 ring-amber-500/25', LEFT: 'border-rose-500/70 ring-2 ring-rose-500/25', ENDED: 'border-slate-800 opacity-60' };
const SHORT: Record<Status, string> = { IN_EXAM: 'In test', PAUSED: 'Paused', LEFT: 'Left', ENDED: 'Done' };
const DOT: Record<Status, string> = { IN_EXAM: 'bg-emerald-400', PAUSED: 'bg-amber-400', LEFT: 'bg-rose-400', ENDED: 'bg-slate-400' };

/** True while the screen matches the query (for example a phone). Layout that CSS alone cannot switch, such as where the settings live. */
function useMedia(query: string): boolean {
  const get = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false);
  const [on, setOn] = useState(get);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const m = window.matchMedia(query); const f = () => setOn(m.matches); f();
    m.addEventListener('change', f); return () => m.removeEventListener('change', f);
  }, [query]);
  return on;
}

/** A panel that slides up from the bottom on a phone (easy to reach with a thumb) and is a centred dialog on a bigger screen. */
function Sheet({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-[2px] sm:items-center sm:p-4" onClick={onClose}>
      <div className={`flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-white/10 bg-slate-900 text-slate-100 shadow-2xl sm:rounded-2xl ${wide ? 'sm:max-w-3xl' : 'sm:max-w-xl'}`} onClick={(e) => e.stopPropagation()}>
        <div className="shrink-0 border-b border-white/10 px-4 pb-3 pt-2.5">
          <span aria-hidden className="mx-auto mb-2 block h-1 w-10 rounded-full bg-white/20 sm:hidden" />
          <div className="flex items-center justify-between gap-3"><h2 className="min-w-0 truncate text-base font-bold">{title}</h2><button type="button" className={`${dBtn} !min-h-10 shrink-0`} onClick={onClose}>Close</button></div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{children}</div>
      </div>
    </div>
  );
}


/* ------------------------------------------------------------------ review queue */
interface ReviewItem { studentId: string; name: string; score: number; strikes: number; signals: number; ended: { reason: string; words: string } | null; reinstated: number; timeline: Array<{ at: string; type: string; words: string; kind: string }>; evidence: number; canRestore: boolean; answerFlags?: string[]; decision: 'open' | 'confirmed' | 'dismissed'; note: string; decidedAt?: string; gaveMinutes?: number }
interface Evidence { at: string; type: string; frame: string | null; screen: string | null }
const KIND_DOT: Record<string, string> = { serious: 'bg-rose-400', attempt: 'bg-amber-400', small: 'bg-slate-500', lecturer: 'bg-sky-400', assistant: 'bg-emerald-400', answers: 'bg-violet-400', vision: 'bg-violet-400' };
const localInput = (iso: string | null) => { if (!iso) return ''; const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function ReviewQueue({ call, title, refreshKey }: { call: (path: string, method?: string, body?: unknown) => Promise<any>; title: string; refreshKey: string }) {
  const [data, setData] = useState<{ items: ReviewItem[]; open: number; total: number; testOpen: boolean; unmatchedAnswerFlags?: Array<{ name: string; message: string }> } | null>(null);
  const [shown, setShown] = useState(false);
  const [openId, setOpenId] = useState('');
  const [pics, setPics] = useState<Record<string, Evidence[]>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const load = useCallback(() => call('/review').then((b) => { setData(b.data); setErr(''); }).catch((e) => { setData(null); setErr(e instanceof Error ? e.message : 'Could not load the review queue.'); }), [call]);
  useEffect(() => { void load(); }, [load, refreshKey, shown]);
  const showPics = (id: string) => { setOpenId((c) => (c === id ? '' : id)); if (!pics[id]) call(`/evidence/${id}`).then((b) => setPics((c) => ({ ...c, [id]: b.data ?? [] }))).catch(() => setPics((c) => ({ ...c, [id]: [] }))); };
  const decide = async (it: ReviewItem, decision: 'open' | 'confirmed' | 'dismissed', giveMinutes?: number) => {
    if (giveMinutes && !confirm(`Let ${it.name} back in with ${giveMinutes} more minutes?`)) return;
    setBusy(it.studentId + decision);
    try { await call(`/review/${it.studentId}`, 'POST', { decision, note: notes[it.studentId] ?? it.note, ...(giveMinutes ? { giveMinutes } : {}) }); await load(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Could not save.'); } finally { setBusy(''); }
  };
  // The lecturer keeps the evidence themselves: a single page with the timeline and the pictures (they are only held in memory on the server).
  const download = async (it: ReviewItem) => {
    const p = pics[it.studentId] ?? (await call(`/evidence/${it.studentId}`).then((b) => b.data as Evidence[]).catch(() => []));
    const html = `<!doctype html><meta charset="utf-8"><title>${esc(it.name)}: evidence</title><body style="font:15px system-ui;max-width:760px;margin:24px auto;padding:0 12px"><h1>${esc(it.name)}: ${esc(title)}</h1><p>${it.signals} signals, ${it.strikes} serious. Decision: ${it.decision}${it.note ? ` (${esc(it.note)})` : ''}. These are signals, not proof.</p><ol>${it.timeline.map((t) => `<li>${esc(clock(t.at))} ${esc(t.words)}</li>`).join('')}</ol>${p.map((e) => `<h3>${esc(clock(e.at))}: ${esc(e.type)}</h3>${e.frame ? `<img src="${e.frame}" alt="camera" style="max-width:48%">` : ''}${e.screen ? `<img src="${e.screen}" alt="screen" style="max-width:48%">` : ''}`).join('')}</body>`;
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' })); a.download = `evidence-${it.name.replace(/[^\w-]+/g, '_')}.html`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  if (!data && !err) return null;
  return (
    <section aria-label="Review queue" className="rounded-2xl border border-white/10 bg-slate-900 p-3 sm:p-4">
      <button type="button" aria-expanded={shown} onClick={() => setShown((v) => !v)} className="flex w-full items-center gap-2.5 text-left">
        <span className="min-w-0 flex-1"><span className="block text-sm font-bold">Review queue</span><span className="block text-xs text-slate-400">{data ? (data.total === 0 ? 'Nobody has been flagged.' : `${data.open} of ${data.total} flagged student${data.total === 1 ? '' : 's'} still need your decision`) : err}</span></span>
        {data && data.open > 0 && <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs font-extrabold text-slate-950">{data.open}</span>}
        <span aria-hidden className="text-slate-400">{shown ? '▴' : '▾'}</span>
      </button>
      {shown && data && (
        <ul className="mt-3 divide-y divide-white/10 border-t border-white/10">
          {data.items.length === 0 && <li className="py-3 text-sm text-slate-300">Nobody has been flagged. These are signals, not proof.</li>}
          {data.items.map((it) => (
            <li key={it.studentId} className="py-3">
              <div className="flex flex-wrap items-center gap-2">
                <p className="min-w-0 flex-1 text-sm font-semibold">{it.name} <span className="font-normal text-slate-400">· {it.signals} signal{it.signals === 1 ? '' : 's'}{it.strikes ? `, ${it.strikes} serious` : ''}{it.ended ? `, test ended (${it.ended.words})` : ''}</span></p>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${it.decision === 'open' ? 'bg-amber-500 text-slate-950' : it.decision === 'confirmed' ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'}`}>{it.decision === 'open' ? 'Needs you' : it.decision === 'confirmed' ? 'Confirmed' : 'Dismissed'}</span>
              </div>
              <ol className="mt-2 space-y-1 text-sm" aria-label={`What happened to ${it.name}`}>
                {it.timeline.slice(-8).map((t, i) => (
                  <li key={`${t.at}-${i}`} className="flex items-start gap-2"><span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${KIND_DOT[t.kind] ?? 'bg-slate-500'}`} /><span className="min-w-0 flex-1 text-slate-200">{t.words}</span><time className="shrink-0 text-xs tabular-nums text-slate-500" dateTime={t.at}>{clock(t.at)}</time></li>
                ))}
              </ol>
              {it.evidence > 0
                ? <button type="button" aria-expanded={openId === it.studentId} className={`${dBtn} mt-2 !min-h-9 text-xs`} onClick={() => showPics(it.studentId)}>{openId === it.studentId ? 'Hide' : 'Show'} {it.evidence} picture{it.evidence === 1 ? '' : 's'}</button>
                : <p className="mt-2 text-xs text-slate-500">No pictures were kept (camera pictures must be on during the test).</p>}
              {openId === it.studentId && (
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {(pics[it.studentId] ?? []).map((e, i) => (
                    <figure key={`${e.at}-${i}`} className="overflow-hidden rounded-lg border border-white/10 bg-slate-950">
                      {e.frame && <img src={e.frame} alt={`Camera at ${clock(e.at)}`} className="w-full" />}
                      {e.screen && <img src={e.screen} alt={`Screen at ${clock(e.at)}`} className="w-full" />}
                      <figcaption className="px-2 py-1 text-[11px] text-slate-400">{clock(e.at)} · {e.type.replace(/_/g, ' ')}</figcaption>
                    </figure>
                  ))}
                  {pics[it.studentId] === undefined && <p className="col-span-full text-xs text-slate-400">Loading…</p>}
                </div>
              )}
              <label className="mt-2 block text-xs text-slate-400">Your note
                <input className={`${dSelect} mt-1`} maxLength={500} aria-label={`Note about ${it.name}`} placeholder="Optional: what you found" value={notes[it.studentId] ?? it.note} onChange={(e) => setNotes((c) => ({ ...c, [it.studentId]: e.target.value }))} />
              </label>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className={`${dBtn} flex-1`} disabled={!!busy || it.decision === 'confirmed'} onClick={() => void decide(it, 'confirmed')}>Confirm</button>
                <button type="button" className={`${dBtn} flex-1`} disabled={!!busy || it.decision === 'dismissed'} onClick={() => void decide(it, 'dismissed')}>Dismiss</button>
                {it.canRestore && <button type="button" className={`${dPrimary} flex-1`} disabled={!!busy} onClick={() => void decide(it, 'dismissed', 10)}>Dismiss and give 10 min</button>}
                {it.decision !== 'open' && <button type="button" className={dBtn} disabled={!!busy} onClick={() => void decide(it, 'open')}>Reopen</button>}
                <button type="button" className={dBtn} disabled={!!busy} onClick={() => void download(it)}>Download evidence</button>
              </div>
            </li>
          ))}
          {(data.unmatchedAnswerFlags?.length ?? 0) > 0 && (
            <li className="py-3 text-sm"><p className="font-semibold">Answer checks with no clear student</p><p className="mt-1 text-xs text-slate-400">The name typed in the quiz did not match exactly one student in the room.</p><ul className="mt-2 space-y-1 text-slate-200">{data.unmatchedAnswerFlags!.map((u, i) => <li key={i}>{u.name}: {u.message}</li>)}</ul></li>
          )}
          <li className="pt-3 text-xs text-slate-500">Pictures are only held in memory on the server for a few hours (and lost if it restarts): download what you need to keep. These are signals, not proof.</li>
        </ul>
      )}
      {err && shown && <p role="alert" className="mt-2 text-xs text-rose-300">{err}</p>}
    </section>
  );
}

function Setting({ label, hint, children }: { label: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
      <p className="text-[12px] font-bold uppercase tracking-wide text-slate-400">{label}</p>
      <div className="mt-1.5">{children}</div>
      <p className="mt-1.5 text-[12px] leading-snug text-slate-500">{hint}</p>
    </div>
  );
}

const btn = 'min-h-10 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40';
const btnDark = 'min-h-10 rounded-xl bg-slate-900 px-3.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-40';


/**
 * Live video. Each student's browser sends one small video stream straight to this browser (WebRTC); our servers only pass the
 * set-up messages. Only the tiles on screen (up to the number chosen in Settings, at most 500) connect, so a class of hundreds is fine: everyone else shows the
 * small picture. Sound is silent until you press Listen on one tile, so you hear one student at a time.
 */
function useLiveViewers(base: string, enabled: boolean, wanted: string[], listen: string | null, focus: string | null, grid: Quality) {
  const [streams, setStreams] = useState<Record<string, MediaStream>>({});
  const [screens, setScreens] = useState<Record<string, MediaStream>>({});
  const screenIds = useRef(new Map<string, string>());   // which of a student's streams is their screen (the student says so in the offer)
  const [tick, setTick] = useState(0);
  const viewer = useRef('v' + Math.random().toString(36).slice(2, 8));
  const pcs = useRef(new Map<string, RTCPeerConnection>());
  const requested = useRef(new Set<string>());
  const askedAt = useRef(new Map<string, number>());   // when each student was asked to go live (for "Connecting…" and "Showing a picture")
  const [turn, setTurn] = useState<boolean | null>(null);   // does the server have a relay for students behind strict networks?
  const [focusStats, setFocusStats] = useState<FocusStats | null>(null);
  const prevBytes = useRef<{ at: number; bytes: number; packets: number; lost: number; track: string; pc: RTCPeerConnection } | null>(null);
  const pending = useRef(new Map<string, RTCIceCandidateInit[]>());
  const wantedRef = useRef(new Set<string>());
  const iceRef = useRef<{ servers: RTCIceServer[]; expires: number } | null>(null);
  const listening = useRef<string | null>(null);
  const focused = useRef<string | null>(null);   // the student being zoomed in on gets the full-quality picture
  wantedRef.current = new Set(wanted);
  const gridRef = useRef<Quality>(grid); gridRef.current = grid;

  const post = useCallback((sid: string, msg: Record<string, unknown>) =>
    authFetch(`${base}/signal/${sid}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ msg: { ...msg, viewer: viewer.current } }) }).catch(() => undefined), [base]);
  const drop = useCallback((sid: string) => {
    pcs.current.get(sid)?.close(); pcs.current.delete(sid); requested.current.delete(sid); pending.current.delete(sid);
    setStreams((s) => { if (!(sid in s)) return s; const n = { ...s }; delete n[sid]; return n; });
    setScreens((s) => { if (!(sid in s)) return s; const n = { ...s }; delete n[sid]; return n; });
    screenIds.current.delete(sid); askedAt.current.delete(sid);
  }, []);

  // Messages from students (offers and network candidates), by long poll.
  useEffect(() => {
    if (!enabled) return;
    let stopped = false; const ac = new AbortController();
    const ice = async () => {
      if (iceRef.current && iceRef.current.expires > Date.now()) return iceRef.current.servers;
      try {
        const response = await authFetch(`${base}/ice`);
        if (!response.ok) throw Error('ICE configuration unavailable');
        const j = await response.json();
        if (!Array.isArray(j.iceServers)) throw Error('Invalid ICE configuration');
        iceRef.current = { servers: j.iceServers, expires: Date.now() + 60 * 60_000 };
        setTurn(!!j.turn);
        return iceRef.current.servers;
      } catch {
        iceRef.current = null;
        setTurn(null);
        throw Error('ICE configuration unavailable; retrying connection');
      }
    };
    const onMsg = async (m: any) => {
      if (m.viewer && m.viewer !== viewer.current) return;
      const sid = String(m.sid);
      if (m.type === 'offer' && wantedRef.current.has(sid)) {
        const servers = await ice();
        if (stopped || !wantedRef.current.has(sid)) return;
        const old = pcs.current.get(sid); pcs.current.delete(sid); old?.close();
        const pc = new RTCPeerConnection({ iceServers: servers });
        pcs.current.set(sid, pc);
        if (m.screenStream) screenIds.current.set(sid, String(m.screenStream)); else screenIds.current.delete(sid);
        pc.ontrack = (e) => { const st = e.streams[0]; if (!st) return; if (screenIds.current.get(sid) === st.id) setScreens((s) => ({ ...s, [sid]: st })); else setStreams((s) => ({ ...s, [sid]: st })); };
        pc.onicecandidate = (e) => { if (e.candidate) void post(sid, { type: 'ice', candidate: e.candidate.toJSON() }); };
        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'failed' || pc.connectionState === 'closed') { if (pcs.current.get(sid) === pc) { drop(sid); setTick((t) => t + 1); } }
          else if (pc.connectionState === 'disconnected') setTimeout(() => { if (pcs.current.get(sid) === pc && pc.connectionState !== 'connected') { drop(sid); setTick((t) => t + 1); } }, 6000);
        };
        await pc.setRemoteDescription({ type: 'offer', sdp: m.sdp });
        for (const c of pending.current.get(sid) ?? []) await pc.addIceCandidate(c).catch(() => undefined);
        pending.current.delete(sid);
        // The sound settings in the answer tell the student's phone how to send: a voice over a weak connection (repair lost packets, nothing while silent, one channel, 32 kbit/s).
        const answer = await pc.createAnswer();
        await pc.setLocalDescription({ type: 'answer', sdp: tuneOpus(answer.sdp ?? '') });
        void post(sid, { type: 'answer', sdp: pc.localDescription?.sdp });
        if (listening.current === sid) void post(sid, { type: 'listen', on: true });
        if (focused.current === sid) void post(sid, { type: 'quality', level: 'high' });
        else if (gridRef.current !== 'low') void post(sid, { type: 'quality', level: gridRef.current });      // the student starts at the usual grid size: tell it the sharper or tinier one
      } else if (m.type === 'ice' && m.candidate) {
        const pc = pcs.current.get(sid);
        if (pc?.remoteDescription) await pc.addIceCandidate(m.candidate).catch(() => undefined);
        else pending.current.set(sid, [...(pending.current.get(sid) ?? []), m.candidate]);
      }
    };
    (async () => {
      let after = 0;
      while (!stopped) {
        try {
          const r = await authFetch(`${base}/signal?after=${after}`, { signal: ac.signal });
          if (!r.ok) { await new Promise((x) => setTimeout(x, 3000)); continue; }
          const b = await r.json(); after = b.next ?? after;
          for (const m of b.msgs ?? []) await onMsg(m).catch(() => undefined);
        } catch { if (stopped) return; await new Promise((x) => setTimeout(x, 2000)); }
      }
    })();
    return () => { stopped = true; ac.abort(); };
  }, [base, enabled, post, drop]);

  // Ask the students on screen to start, and the others to stop. New students are asked in small groups with a short pause: with hundreds
  // on screen, asking everyone in the same second would flood the room's set-up channel and the lecturer's own computer.
  const key = wanted.join(',');
  useEffect(() => {
    if (!enabled) { [...requested.current].forEach((sid) => { void post(sid, { type: 'unwatch' }); drop(sid); }); return; }
    for (const sid of [...requested.current]) if (!wantedRef.current.has(sid)) { void post(sid, { type: 'unwatch' }); drop(sid); }
    const fresh = wanted.filter((sid) => !requested.current.has(sid));
    let i = 0; let batch: number | undefined;
    const next = () => {
      for (const sid of fresh.slice(i, i + WATCH_BATCH)) if (wantedRef.current.has(sid) && !requested.current.has(sid)) { requested.current.add(sid); askedAt.current.set(sid, Date.now()); void post(sid, { type: 'watch' }); }
      i += WATCH_BATCH;
      if (i < fresh.length) batch = window.setTimeout(next, WATCH_GAP_MS);
    };
    if (fresh.length) next();
    // a student whose stream never arrived (page reloaded, camera asked again) is asked again after a while (longer when many are starting)
    const t = setTimeout(() => {
      for (const sid of wanted) {
        const pc = pcs.current.get(sid);
        if (!pc || pc.connectionState === 'failed' || pc.connectionState === 'closed' || pc.connectionState === 'new' || pc.connectionState === 'connecting') {
          drop(sid); setTick((x) => x + 1);
        }
      }
    }, 12000 + startUpMs(fresh.length));
    return () => { clearTimeout(t); if (batch) clearTimeout(batch); };
  }, [enabled, key, tick, post, drop]); // eslint-disable-line react-hooks/exhaustive-deps

  // The grid gets lighter (or heavier again) when the number of live students crosses the line.
  useEffect(() => { for (const sid of pcs.current.keys()) if (focused.current !== sid) void post(sid, { type: 'quality', level: grid }); }, [grid, post]);

  // Zoom: the student in focus is sent at full size; the one you leave goes back to the light picture.
  useEffect(() => {
    const prev = focused.current;
    if (prev && prev !== focus) void post(prev, { type: 'quality', level: gridRef.current });
    focused.current = focus;
    if (focus) void post(focus, { type: 'quality', level: 'high' });
  }, [focus, post]);

  // Sound: one student at a time.
  useEffect(() => {
    const prev = listening.current;
    if (prev && prev !== listen) void post(prev, { type: 'listen', on: false });
    listening.current = listen;
    if (listen) void post(listen, { type: 'listen', on: true });
  }, [listen, post]);

  // What the zoomed-in student's picture really is right now (size, pictures per second, bits per second, lost packets).
  useEffect(() => {
    prevBytes.current = null; setFocusStats(null);
    if (!focus) return;
    let stop = false;
    const read = async () => {
      const pc = pcs.current.get(focus); if (stop) return; if (!pc) { prevBytes.current = null; setFocusStats(null); return; }
      let w = 0, h = 0, fps = 0, bytes = 0, lost = 0, packets = 0, track = '', rttMs: number | null = null, relayed = false;
      try {
        const reports = await pc.getStats();
        reports.forEach((r) => {
          if (r.type === 'inbound-rtp' && r.kind === 'video' && (r.frameWidth ?? 0) > w) { w = r.frameWidth; h = r.frameHeight ?? 0; fps = r.framesPerSecond ?? 0; bytes = r.bytesReceived ?? 0; lost = Math.max(0,r.packetsLost ?? 0); packets = r.packetsReceived ?? 0; track = r.id; }
          if (r.type === 'transport' && r.selectedCandidatePairId) {
            const pair = reports.get(r.selectedCandidatePairId);
            if (pair) {
              if (typeof pair.currentRoundTripTime === 'number') rttMs = Math.round(pair.currentRoundTripTime * 1000);
              relayed = reports.get(pair.localCandidateId)?.candidateType === 'relay' || reports.get(pair.remoteCandidateId)?.candidateType === 'relay';
            }
          }
        });
      } catch { return; }
      if (stop || pcs.current.get(focus) !== pc) return;
      if (!w) { prevBytes.current = null; setFocusStats(null); return; }
      const now = Date.now(); const prev = prevBytes.current; prevBytes.current = { at: now, bytes, packets, lost, track, pc };
      const comparable = prev && prev.pc === pc && prev.track === track && now > prev.at && bytes >= prev.bytes && packets >= prev.packets;
      const deltaPackets = comparable ? packets - prev.packets : 0;
      const deltaLost = comparable ? Math.max(0,lost-prev.lost) : 0;
      setFocusStats({ width: w, height: h, fps: Math.round(fps), kbps: comparable ? Math.round(((bytes - prev.bytes) * 8) / (now - prev.at)) : 0, lossPct: deltaPackets + deltaLost > 0 ? Math.round(deltaLost / (deltaPackets + deltaLost) * 100) : 0, rttMs, relayed });
    };
    const t = window.setInterval(read, 2000); void read();
    return () => { stop = true; window.clearInterval(t); };
  }, [focus]);

  useEffect(() => () => { pcs.current.forEach((pc) => pc.close()); [...requested.current].forEach((sid) => void post(sid, { type: 'unwatch' })); if (listening.current) void post(listening.current, { type: 'listen', on: false }); }, [post]);
  return { streams, screens, askedAt: askedAt.current, turn, focusStats };
}

/**
 * Instant updates: the server keeps one stream open and says "something changed" the moment a student joins, leaves, breaks a rule or
 * moves to another question; the room then asks for the fresh list at once. If the stream is not available the room falls back to
 * checking on a timer, so it keeps working either way. Returns whether the stream is connected.
 */
function useRoomEvents(base: string, onChange: () => void, roomSize: number): boolean {
  const [connected, setConnected] = useState(false);
  const cb = useRef(onChange); cb.current = onChange;
  const size = useRef(roomSize); size.current = roomSize;
  useEffect(() => {
    let stopped = false, wait = 1000, timer = 0, pending = false;
    const ac = new AbortController();
    const kick = () => { if (pending) return; pending = true; timer = window.setTimeout(() => { pending = false; cb.current(); }, Math.min(1000, 120 + size.current * 0.5)); };   // a burst becomes one refresh; a big room refreshes a little less often so the list is not downloaded over and over
    (async () => {
      while (!stopped) {
        let idle = wait;
        try {
          const r = await authFetch(`${base}/events`, { signal: ac.signal, headers: { Accept: 'text/event-stream' } });
          if (!r.ok || !r.body || r.status === 204) idle = r.status === 204 ? 5000 : Math.min(30_000, (wait *= 2));
          else {
            setConnected(true); wait = 1000;
            const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
            for (;;) {
              const { done, value } = await reader.read(); if (done) break;
              buf += dec.decode(value, { stream: true });
              let i: number;
              while ((i = buf.indexOf('\n\n')) >= 0) { const chunk = buf.slice(0, i); buf = buf.slice(i + 2); if (chunk.includes('data:')) kick(); }
            }
          }
        } catch { if (stopped) return; idle = Math.min(30_000, (wait *= 2)); }
        setConnected(false);
        await new Promise((x) => setTimeout(x, idle));
      }
    })();
    return () => { stopped = true; ac.abort(); window.clearTimeout(timer); };
  }, [base]);
  return connected;
}

export interface FocusStats { width: number; height: number; fps: number; kbps: number; lossPct: number; rttMs?: number | null; relayed?: boolean }

/** How loud the student's sound is right now (0 to 1), so the lecturer can see that the student is heard while listening. */
function useAudioLevel(stream: MediaStream | null | undefined, on: boolean): number {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    if (!on || !stream || stream.getAudioTracks().length === 0) { setLevel(0); return; }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    let ctx: AudioContext | null = null; let raf = 0; let last = 0;
    try {
      ctx = new AC(); void ctx.resume().catch(() => undefined);
      const src = ctx.createMediaStreamSource(stream); const an = ctx.createAnalyser(); an.fftSize = 512; src.connect(an);
      const buf = new Uint8Array(an.fftSize);
      const tick = (t: number) => {
        raf = requestAnimationFrame(tick);
        if (t - last < 80) return; last = t;
        an.getByteTimeDomainData(buf);
        let sum = 0; for (const v of buf) { const d = (v - 128) / 128; sum += d * d; }
        setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4));
      };
      raf = requestAnimationFrame(tick);
    } catch { /* no meter: the sound still plays */ }
    return () => { cancelAnimationFrame(raf); void ctx?.close().catch(() => undefined); setLevel(0); };
  }, [stream, on]);
  return level;
}

/** Five small bars that move with the student's voice. */
function LevelMeter({ level, className = '' }: { level: number; className?: string }) {
  return (
    <span aria-label="Sound level" role="img" className={`inline-flex h-4 items-end gap-[2px] ${className}`}>
      {[0.12, 0.28, 0.45, 0.62, 0.8].map((th, i) => <span key={i} className={`w-[3px] rounded-sm transition-[height,background-color] duration-100 ${level >= th ? 'bg-emerald-400' : 'bg-slate-400/50'}`} style={{ height: `${40 + i * 15}%` }} />)}
    </span>
  );
}

/** The tile's Listen button: while it is on, five bars move with the student's voice. */
function ListenButton({ stream, on, className, onClick }: { stream: MediaStream; on: boolean; className: string; onClick: () => void }) {
  const level = useAudioLevel(stream, on);
  return <button type="button" aria-pressed={on} className={`${className} inline-flex items-center justify-center gap-2`} onClick={onClick}>{on ? <><LevelMeter level={level} />Stop listening</> : 'Listen'}</button>;
}

function LiveVideo({ stream, muted, mirror = true, fit = 'object-cover', volume = 1 }: { stream: MediaStream; muted: boolean; mirror?: boolean; fit?: string; volume?: number }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]);
  useEffect(() => { if (ref.current) ref.current.volume = Math.min(1, Math.max(0, volume)); }, [volume, stream]);
  // The browser may start a picture with sound switched off until the lecturer has touched the page: the lecturer pressed Listen, so start it.
  useEffect(() => { if (!muted && ref.current) void ref.current.play().catch(() => undefined); }, [muted, stream]);
  return <video ref={ref} autoPlay playsInline muted={muted} className={`h-full w-full ${mirror ? '-scale-x-100' : ''} ${fit}`} />;
}

/**
 * One student, large. Their screen fills the window in full quality (their computer is told to send it at full size only while you
 * look), their face is in the corner. Zoom in further with + / − to read small text; scroll or drag the picture to move around.
 */
function ZoomView(p: {
  student: Student; screen: MediaStream | null; camera: MediaStream | null; screenPic: string | null; cameraPic: string | null; live: boolean; source: Source;
  busy: boolean; listening: boolean; canListen: boolean; stats: FocusStats | null; onListen: () => void; onResume: () => void; onEnd: () => void; onLive: () => void; onClose: () => void;
}) {
  const [zoom, setZoom] = useState(1);
  const [volume, setVolume] = useState(1);
  const level = useAudioLevel(p.camera, p.listening);
  const root = useRef<HTMLDivElement>(null);
  const full = () => { const el = root.current; if (!el) return; if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); else void el.requestFullscreen?.().catch(() => undefined); };
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') p.onClose(); else if (e.key === '+' || e.key === '=') setZoom((z) => Math.min(4, z + 0.5)); else if (e.key === '-') setZoom((z) => Math.max(1, z - 0.5)); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [p.onClose]); // eslint-disable-line react-hooks/exhaustive-deps
  const s = p.student;
  const wantsScreen = p.source !== 'camera' && (p.screen || p.screenPic);
  const q = s.live?.question;
  const hd = p.live && (p.screen || p.camera);
  const zb = 'min-h-11 shrink-0 rounded-lg bg-white/10 px-3.5 text-xs font-semibold hover:bg-white/20 active:bg-white/25 disabled:opacity-40 md:min-h-9 ' + FOCUS;
  return (
    <div ref={root} role="dialog" aria-label={`${s.student_name}, zoomed in`} className="fixed inset-0 z-40 flex flex-col bg-slate-950 text-white">
      <div className="shrink-0 border-b border-white/10 bg-slate-950/95 pt-[env(safe-area-inset-top)]">
        <div className="flex items-center gap-2 px-3 py-2.5 md:px-4">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold">{s.student_name}</p>
            <p className="truncate text-xs text-slate-400">{q ? `${q.index ? `Question ${q.index}${q.total ? ` of ${q.total}` : ''}` : ''}${q.label ? `${q.index ? ' · ' : ''}${q.label}` : ''}` : 'Not started'}</p>
          </div>
          <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${TONE[s.status]}`}>{studentLabel(s)}</span>
          {hd ? <span title="The picture you are getting right now" className="hidden shrink-0 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-bold tabular-nums sm:inline">{p.stats ? `${p.stats.width}×${p.stats.height} · ${p.stats.fps} fps${p.stats.kbps ? ` · ${p.stats.kbps >= 1000 ? `${(p.stats.kbps / 1000).toFixed(1)} Mbit/s` : `${p.stats.kbps} kbit/s`}` : ''}` : 'Live video'}</span> : <span className="hidden shrink-0 rounded-full bg-slate-700 px-2.5 py-0.5 text-[11px] font-bold sm:inline">Small picture</span>}
          {hd && p.stats && <span title="WebRTC connection route and measured round-trip time" className="hidden shrink-0 rounded-full bg-slate-700 px-2.5 py-0.5 text-[11px] font-bold sm:inline">{p.stats.relayed ? 'TURN relay' : 'Direct / unknown'}{p.stats.rttMs != null ? ` · ${p.stats.rttMs} ms` : ''}</span>}
          {hd && p.stats && p.stats.lossPct >= 5 && <span title="Pictures lost on the way: the connection is weak" className="hidden shrink-0 rounded-full bg-amber-500 px-2.5 py-0.5 text-[11px] font-bold text-slate-950 sm:inline">Weak connection</span>}
          <button type="button" onClick={p.onClose} aria-label="Close" className={`${zb} !px-4`}>Close<span className="hidden md:inline"> (Esc)</span></button>
        </div>
        <div className="flex items-center gap-2 overflow-x-auto px-3 pb-2.5 md:px-4 [scrollbar-width:none]">
          <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Zoom">
            <button type="button" aria-label="Zoom out" className={`${zb} w-11 !px-0 text-lg font-bold`} disabled={zoom <= 1} onClick={() => setZoom((z) => Math.max(1, z - 0.5))}>−</button>
            <span className="w-12 text-center text-xs font-semibold tabular-nums">{Math.round(zoom * 100)}%</span>
            <button type="button" aria-label="Zoom in" className={`${zb} w-11 !px-0 text-lg font-bold`} disabled={zoom >= 4} onClick={() => setZoom((z) => Math.min(4, z + 0.5))}>+</button>
          </div>
          {(s.status === 'PAUSED' || s.status === 'LEFT') && <button type="button" disabled={p.busy} onClick={p.onResume} className={`${zb} !bg-blue-500 font-bold hover:!bg-blue-400`}>Resume</button>}
          {p.canListen && <button type="button" onClick={p.onListen} className={`${zb} inline-flex items-center gap-2 ${p.listening ? '!bg-white !text-slate-950' : ''}`}>{p.listening ? <><LevelMeter level={level} />Stop listening</> : 'Listen'}</button>}
          {p.listening && <label className="flex shrink-0 items-center gap-2 text-xs font-semibold text-slate-300">Volume<input type="range" min={0} max={1} step={0.05} value={volume} aria-label="Volume" onChange={(e) => setVolume(Number(e.target.value))} className="h-6 w-24 accent-emerald-400" /></label>}
          <button type="button" onClick={full} className={zb}>Full screen</button>
          {s.status !== 'ENDED' && <button type="button" disabled={p.busy} onClick={p.onEnd} className={`${zb} !bg-rose-600 font-bold hover:!bg-rose-700`}>End test</button>}
        </div>
      </div>
      {!p.live && <p className="bg-amber-500/15 px-4 py-2 text-xs text-amber-200">Small picture, refreshed every few seconds. For a sharp, moving picture, <button type="button" className="font-bold underline" onClick={p.onLive}>switch to Live video</button>.</p>}
      <div ref={box} className="relative flex min-h-0 flex-1 overflow-auto overscroll-contain">
        <div style={{ width: `${zoom * 100}%`, aspectRatio: wantsScreen ? '16 / 9' : '4 / 3', maxWidth: zoom === 1 ? '100%' : undefined, maxHeight: zoom === 1 ? '100%' : undefined, margin: 'auto', flex: 'none' }} className="relative">
          {wantsScreen ? (p.screen ? <LiveVideo stream={p.screen} muted mirror={false} fit="object-contain" /> : <img src={p.screenPic ?? ''} alt={`Screen: ${s.student_name}`} className="h-full w-full object-contain" />)
            : p.camera ? <LiveVideo stream={p.camera} muted={!p.listening} volume={volume} /> : p.cameraPic ? <img src={p.cameraPic} alt={`Camera: ${s.student_name}`} className="h-full w-full -scale-x-100 object-contain" />
            : <div className="flex h-full items-center justify-center text-sm text-slate-400">No picture yet</div>}
        </div>
        {wantsScreen && p.source === 'both' && (p.camera || p.cameraPic) && (
          <div className="pointer-events-none absolute bottom-3 right-3 h-24 w-32 overflow-hidden rounded-xl border-2 border-white shadow-xl sm:h-40 sm:w-52">
            {p.camera ? <LiveVideo stream={p.camera} muted={!p.listening} volume={volume} /> : <img src={p.cameraPic ?? ''} alt="" className="h-full w-full -scale-x-100 object-cover" />}
          </div>
        )}
      </div>
    </div>
  );
}

export default function LiveRoom({ kind, id, onBack }: { kind: 'form' | 'task'; id: string; onBack: () => void }) {
  const base = `${kind === 'form' ? '/api/forms' : '/api/assignments'}/${encodeURIComponent(id)}/myseb`;
  const [room, setRoom] = useState<Room | null>(null);
  const [err, setErr] = useState('');
  const [code, setCode] = useState<Code | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [filter, setFilter] = useState<'all' | 'attention' | 'testing'>('all');
  const [query, setQuery] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [resourceDraft, setResourceDraft] = useState<string | null>(null);
  const [resourceMessage, setResourceMessage] = useState('');
  const [agent, setAgent] = useState<AgentView | null>(null);
  const [agentOpen, setAgentOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pay, setPay] = useState<Payment | null>(null);
  const [saved, setSaved] = useState<{ name: string; at: string | null; rows: Array<{ q: string; a: string }> } | null>(null);
  const [log, setLog] = useState<{ name: string; rows: Array<{ id: number; type: string; created_at: string }> } | null>(null);
  const [helpId, setHelpId] = useState<string | null>(null);   // the student whose help sheet is open
  const [helpLog, setHelpLog] = useState<Array<{ id: number; type: string; created_at: string }> | null>(null);
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [visible, setVisible] = useState<Set<string>>(new Set());
  const [listen, setListen] = useState<string | null>(null);
  const [pics, setPics] = useState<Record<string, { frame: string | null; age: number | null; screen?: string | null; screen_age?: number | null }>>({});
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [focus, setFocus] = useState<string | null>(null);   // zoomed-in student
  const LIVE_CHOICES = [12, 24, 48, 100, 250, 500];
  const stored = (k: string, d: string) => { try { return localStorage.getItem(`liveroom.${k}`) ?? d; } catch { return d; } };
  const [maxLive, setMaxLiveState] = useState<number>(() => LIVE_CHOICES.includes(Number(stored('maxLive', '24'))) ? Number(stored('maxLive', '24')) : 24);
  const [tileSize, setTileSizeState] = useState<'XS' | 'S' | 'M' | 'L'>(() => (['XS', 'S', 'M', 'L'].includes(stored('size', 'M')) ? (stored('size', 'M') as 'XS' | 'S' | 'M' | 'L') : 'M'));
  const remember = (k: string, v: string) => { try { localStorage.setItem(`liveroom.${k}`, v); } catch { /* a private window: fine */ } };
  const [qualityPref, setQualityPrefState] = useState<QualityPref>(() => (['auto', 'sharp', 'light'].includes(stored('quality', 'auto')) ? (stored('quality', 'auto') as QualityPref) : 'auto'));
  const setQualityPref = (v: QualityPref) => { setQualityPrefState(v); remember('quality', v); };
  const setMaxLive = (n: number) => { setMaxLiveState(n); remember('maxLive', String(n)); };
  const setTileSize = (v: 'XS' | 'S' | 'M' | 'L') => { setTileSizeState(v); remember('size', v); };
  const seen = useRef<Map<string, { v: number; st: Status }> | null>(null);

  const call = useCallback(async (path: string, method = 'GET', body?: unknown) => {
    const r = await authFetch(`${base}${path}`, { method, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    const b = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(b.error || 'Something went wrong.'), { payment: b.payment as Payment | undefined, code: b.code as string | undefined });
    return b;
  }, [base]);

  const refresh = useCallback(() => { call('/monitor?frames=0').then((b) => { setRoom(b); setErr(''); }).catch((e) => setErr(e instanceof Error ? e.message : 'Could not load.')); }, [call]);
  // Instant updates arrive on their own stream; the timer is only a safety net (slower while the stream is connected, quick if it is not).
  const connected = useRoomEvents(base, refresh, room?.students.length ?? 0);
  const every = connected ? 10_000 : (room?.students.length ?? 0) > 200 ? 4000 : 2000;
  useEffect(() => { document.title = 'Live room · Bwenge'; refresh(); const t = setInterval(refresh, every); return () => clearInterval(t); }, [refresh, every]);

  const act = async (fn: () => Promise<unknown>) => { setBusy(true); try { await fn(); refresh(); } catch (e) { setErr(e instanceof Error ? e.message : 'Something went wrong.'); } finally { setBusy(false); } };
  const downloadReport = () => act(async () => {
    const r = await authFetch(`${base}/report.xlsx`);
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Could not make the report.');
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement('a'); a.href = url; a.download = `${room?.exam?.title ?? 'Test'} MySEB report.xlsx`; a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  });
  // MySEB is sold: without a plan or a test credit the server answers 402 with how to pay, and the payment panel opens instead of an error.
  const makeCode = () => act(async () => {
    try { setCode(await call('/code', 'POST')); setShowCode(true); setPay(null); } catch (e) { const p = (e as { payment?: Payment }).payment; if (p) setPay(p); else throw e; }
  });
  const students = room?.students ?? [];
  // The room assistant (rules and what it did). Read with every refresh while it is on or its panel is open; one small read.
  useEffect(() => {
    if (!room || (agent && !agent.rules.on && !agentOpen && !(room.exam?.status === 'ended' && agent.rules.level === 'run' && !agent.report))) return;
    let live = true;
    call('/agent').then((b) => { if (live && b?.data) setAgent(b.data); }).catch(() => undefined);
    return () => { live = false; };
  }, [room, call]); // eslint-disable-line react-hooks/exhaustive-deps
  const setRules = (patch: Partial<Omit<AgentView['rules'], 'opensAt' | 'closesAt'>> & { opensAt?: string | null; closesAt?: string | null; confirmAutopilot?: boolean; confirmVision?: boolean }) => act(async () => { const b = await call('/agent', 'PUT', patch); if (b?.data) setAgent(b.data); });
  // Acting in the room: pause or release everyone, more time, a message to the students.
  const [roomMsg, setRoomMsg] = useState('');
  const [roomNote, setRoomNote] = useState('');
  const roomDo = (body: Record<string, unknown>, done: string) => act(async () => {
    try { await call('/room-action', 'POST', body); setRoomNote(done); if (body.action === 'notice') setRoomMsg(''); const b = await call('/agent', 'GET'); if (b?.data) setAgent(b.data); }
    catch (e) { setRoomNote(`Not done: ${(e as Error).message}`); }
  });
  // Student cards waiting for a look (browsers, when the card check is on). Fetched only while someone is waiting; each picture is deleted at the decision.
  const [idq, setIdq] = useState<Array<{ id: string; student_name: string; image: string }>>([]);
  const waitingIds = students.filter((s) => s.id_status === 'pending' && s.status !== 'ENDED').map((s) => s.id).join(',');
  useEffect(() => {
    if (!waitingIds) { setIdq([]); return; }
    let live = true;
    call('/id-checks').then((b) => { if (live) setIdq(b.pending ?? []); }).catch(() => undefined);
    return () => { live = false; };
  }, [waitingIds, call]);
  const decideId = (sid: string, allow: boolean) => act(async () => { await call(`/sessions/${sid}/id-decision`, 'POST', { allow }); setIdq((c) => c.filter((x) => x.id !== sid)); });
  // What happened to the student whose help sheet is open (their last problems, in plain words).
  useEffect(() => {
    if (!helpId) { setHelpLog(null); return; }
    let live = true;
    call(`/sessions/${helpId}/violations`).then((rows) => { if (live) setHelpLog(Array.isArray(rows) ? rows : []); }).catch(() => { if (live) setHelpLog([]); });
    return () => { live = false; };
  }, [helpId, call]);
  useEffect(() => { if (!notice) return; const t = window.setTimeout(() => setNotice(''), 3500); return () => window.clearTimeout(t); }, [notice]);
  /** The fix the lecturer chose in the help sheet. The server writes it in the student's log; the sheet closes and says what happened. */
  const doFix = (sid: string, name: string, what: HelpAction) => act(async () => {
    if (what === 'resume') { await call(`/sessions/${sid}/resume`, 'POST'); setNotice(`${name} can continue`); }
    else if (what === 'reinstate') { await call(`/sessions/${sid}/reinstate`, 'POST'); setNotice(`${name} is back in. It is written in their log.`); }
    setHelpId(null);
  });
  const needs = (s: Student) => s.status === 'PAUSED' || s.status === 'LEFT' || s.live?.camera === 'denied' || s.live?.camera === 'busy' || s.live?.screen_state === 'denied' || s.live?.screen_state === 'partial';
  const shown = [...students].filter((s) => (filter === 'all' || (filter === 'attention' ? needs(s) : (s.status === 'IN_EXAM' && !s.preparing))) && (!query.trim() || s.student_name.toLowerCase().includes(query.trim().toLowerCase()))).sort((a, b) => Number(needs(b)) - Number(needs(a)) || a.student_name.localeCompare(b.student_name));
  const attention = students.filter(needs).length;
  const open = room?.exam?.status !== 'ended';
  const mode = room?.exam?.live_mode ?? (room?.exam?.live_faces ? 'pictures' : 'off');
  const sound = !!room?.exam?.live_sound && mode === 'live';
  const source: Source = room?.exam?.live_source ?? 'camera';
  const showScreen = mode !== 'off' && source !== 'camera';
  const leaveAction = room?.exam?.leave_action ?? 'pause';
  // Who gets live video: the tiles on screen (needs-attention first), up to the number chosen in Settings, plus the one you listen to.
  const wanted = useMemo(() => {
    if (mode !== 'live') return [];
    const ids = shown.filter((s) => !s.auth_pending && (s.status === 'IN_EXAM' || s.status === 'PAUSED') && visible.has(s.id)).map((s) => s.id).slice(0, maxLive);
    if (listen && !ids.includes(listen) && students.some(s=>s.id===listen && !s.auth_pending && s.status!=='ENDED')) ids.push(listen);
    if (focus && !ids.includes(focus) && students.some(s=>s.id===focus && !s.auth_pending && s.status!=='ENDED')) ids.push(focus);
    return ids;
  }, [mode, shown, students, visible, listen, focus, maxLive]);
  // Pictures only for the tiles on screen, so a big room does not download everyone's picture every few seconds.
  const picKey = [...new Set([...visible, ...(focus ? [focus] : [])])].slice(0, 60).sort().join(',');
  useEffect(() => {
    if (mode === 'off' || !picKey) { setPics({}); return; }
    let stop = false;
    const get = () => call(`/frames?ids=${picKey}`).then((b) => { if (!stop) setPics(b.frames ?? {}); }).catch(() => undefined);
    void get(); const t = setInterval(get, 5000);
    return () => { stop = true; clearInterval(t); };
  }, [mode, picKey, call]);
  const gridLevel = gridQuality(wanted.length, tileSize, qualityPref);   // sharper with few students or big tiles, tiny beyond 48
  const { streams, screens, askedAt, turn, focusStats } = useLiveViewers(base, mode === 'live', wanted, sound ? listen : null, focus, gridLevel);
  const [clock, setClock] = useState(0);   // so "Connecting…" can turn into "Showing a picture" without waiting for the next update
  useEffect(() => { if (mode !== 'live') return; const t = window.setInterval(() => setClock((c) => c + 1), 5000); return () => window.clearInterval(t); }, [mode]);

  // A student who leaves the test, or whose quiz was closed by the rule, appears at the top with a one-click End. Short beep and a flashing tab title.
  useEffect(() => {
    const prev = seen.current;
    seen.current = new Map(students.map((s) => [s.id, { v: s.violation_count, st: s.status }]));
    if (!prev) return;
    const fresh: Alert[] = [];
    for (const s of students) {
      const p = prev.get(s.id);
      if ((s.status === 'PAUSED' || s.status === 'LEFT') && (!p || p.st === 'IN_EXAM' || s.violation_count > p.v)) fresh.push({ id: s.id, name: s.student_name, text: why(s.pause_reason ?? s.last_violation) || 'Left the test', ended: false });
      else if (s.status === 'ENDED' && p && p.st !== 'ENDED' && !['teacher', 'time_up', 'student_exit'].includes(s.end_reason ?? '')) fresh.push({ id: s.id, name: s.student_name, text: `${why(s.end_reason) || 'Left the test'}: the test was closed automatically`, ended: true });
    }
    setAlerts((cur) => {
      const live = cur.filter((a) => { const st = students.find((x) => x.id === a.id); return st && (a.ended ? true : st.status === 'PAUSED' || st.status === 'LEFT'); });
      return [...live.filter((a) => !fresh.some((f) => f.id === a.id)), ...fresh];
    });
    if (fresh.length) {
      try { const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext; const c = new AC(); const o = c.createOscillator(); const g = c.createGain(); o.frequency.value = 880; g.gain.value = 0.12; o.connect(g); g.connect(c.destination); o.start(); window.setTimeout(() => { o.stop(); void c.close(); }, 300); } catch { /* sound is a bonus */ }
      let on = true, n = 0; const title = document.title; const t = window.setInterval(() => { document.title = on ? `(!) ${fresh[0].name} left` : title; on = !on; if (++n > 8) { window.clearInterval(t); document.title = title; } }, 700);
    }
  }, [students]);
  const observer = useRef<IntersectionObserver | null>(null);
  useEffect(() => {
    observer.current = new IntersectionObserver((entries) => setVisible((cur) => { const n = new Set(cur); for (const e of entries) { const id = (e.target as HTMLElement).dataset.sid!; if (e.isIntersecting) n.add(id); else n.delete(id); } return n; }), { rootMargin: '120px' });
    return () => observer.current?.disconnect();
  }, []);
  const watchTile = useCallback((el: HTMLElement | null) => { if (el) observer.current?.observe(el); }, []);
  useEffect(() => { if (listen && (!sound || !streams[listen])) { if (!sound) setListen(null); } }, [sound, listen, streams]);

  const chips: Array<[Status, string]> = [['IN_EXAM', 'In the test'], ['PAUSED', 'Paused'], ['LEFT', 'Left'], ['ENDED', 'Finished']];
  const watching = Object.keys(streams).length + Object.keys(screens).length;
  const isPhone = useMedia('(max-width: 767px)');
  const [moreOpen, setMoreOpen] = useState(false);
  const [view, setView] = useState<'room' | 'needs'>('room');
  const post = (extra: Record<string, unknown>) => act(() => call('/settings', 'POST', { liveMode: mode, liveSound: sound, liveSource: source, leaveAction, ...extra }));
  const endAll = () => { if (confirm('End the test for everyone? The code stops working.')) void act(() => call('/end', 'POST')); };
  const codeLabel = code ? (showCode ? 'Hide code' : 'Show code') : 'Get code for students';
  const onCode = () => (code ? setShowCode((v) => !v) : void makeCode());
  const dense = tileSize === 'XS';   // tiny tiles: the picture and the name only (everything else is one tap away in the zoom view)
  const tileMin = isPhone ? 0 : tileSize === 'XS' ? 92 : tileSize === 'S' ? 140 : tileSize === 'L' ? 300 : 175;
  const columns = isPhone ? `repeat(${tileSize === 'L' ? 1 : tileSize === 'XS' ? 3 : 2},minmax(0,1fr))` : `repeat(auto-fill,minmax(${tileMin}px,1fr))`;
  const tab = (k: typeof filter) => `min-h-11 flex-1 whitespace-nowrap px-3 text-sm font-semibold md:min-h-10 md:flex-none md:px-3.5 ${FOCUS} ${filter === k ? (k === 'attention' ? 'bg-amber-500 text-slate-950' : 'bg-white text-slate-950') : 'bg-white/5 text-slate-200 hover:bg-white/10'}`;

  /* The settings are the same on every screen: a panel under the header on a computer, a sheet from the bottom on a phone. */
  const settingsBody = (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      <div className="rounded-xl border border-white/10 bg-white/5 p-4 sm:col-span-2">
        <h3 className="text-sm font-bold text-white">Smart URL permissions</h3>
        <p className="mt-1 text-xs text-slate-400">Allow additional HTTPS websites required by this exam. Each entry permits the entire origin, not just a single document. Only add trusted resources.</p>
        <div className="my-3 flex flex-wrap gap-1.5">{(room?.exam?.automatic_origins ?? []).map(origin => <span key={origin} className="break-all rounded-md bg-emerald-500/10 px-2 py-1 text-xs text-emerald-300">{origin} · Automatic</span>)}</div>
        <label className="block text-xs font-semibold text-slate-200" htmlFor="myseb-resource-origins">Additional approved websites (one per line)</label>
        <textarea id="myseb-resource-origins" className="mt-2 w-full rounded-lg border border-white/15 bg-slate-900 p-3 text-sm text-white" rows={3} spellCheck={false} placeholder="https://library.example.edu" value={resourceDraft ?? (room?.exam?.extra_origins ?? []).join('\n')} disabled={busy || !open} onChange={e => {setResourceDraft(e.target.value);setResourceMessage('');}} />
        <div className="mt-2 flex flex-wrap items-center gap-2"><button type="button" className={dPrimary} disabled={busy || !open || resourceDraft === null} onClick={() => void act(async () => {setResourceMessage('');await call('/settings','POST',{liveMode:mode,liveSound:sound,liveSource:source,leaveAction,extraOrigins:resourceDraft ?? ''});setResourceDraft(null);setResourceMessage('Saved. Students must join or reconnect to receive the updated list.');})}>Save permissions</button><button type="button" className={dBtn} disabled={resourceDraft === null || busy} onClick={()=>{setResourceDraft(null);setResourceMessage('');}}>Reset changes</button></div>
        <p className="mt-2 text-xs text-slate-400" role="status">{resourceMessage || 'Automatic provider sites stay allowed. Limit: 12 origins including automatic sites. Save before students join.'}</p>
      </div>
      <Setting label="Show" hint="What each student shares with you.">
        <select className={dSelect} style={{ colorScheme: 'dark' }} aria-label="Show" value={source} disabled={busy || !open} onChange={(e) => act(() => call('/settings', 'POST', { liveMode: mode === 'off' ? 'pictures' : mode, liveSound: sound, liveSource: e.target.value, leaveAction }))}>
          <option value="camera">Face</option><option value="screen">Screen</option><option value="both">Face and screen</option>
        </select>
      </Setting>
      <Setting label="View" hint="Live video moves smoothly; pictures refresh every few seconds and use much less internet.">
        <select className={dSelect} style={{ colorScheme: 'dark' }} aria-label="View" value={mode} disabled={busy || !open} onChange={(e) => act(() => call('/settings', 'POST', { liveMode: e.target.value, liveSound: sound, liveSource: source, leaveAction }))}>
          <option value="off">Off</option><option value="pictures">Pictures (every 10 s)</option><option value="live">Live video</option>
        </select>
      </Setting>
      <Setting label="If a student leaves" hint="When a student switches window or stops sharing the screen.">
        <select className={dSelect} style={{ colorScheme: 'dark' }} aria-label="If a student leaves" value={leaveAction} disabled={busy || !open} onChange={(e) => void post({ leaveAction: e.target.value })}>
          <option value="record">Only record it</option><option value="pause">Pause them</option><option value="pause_then_end">Pause, then end the second time</option><option value="end">End their test at once</option>
        </select>
      </Setting>
      <Setting label="Tile size" hint="Small tiles fit a big class on one screen.">
        <select className={dSelect} style={{ colorScheme: 'dark' }} aria-label="Tile size" value={tileSize} onChange={(e) => setTileSize(e.target.value as 'XS' | 'S' | 'M' | 'L')}>
          <option value="XS">Tiny (fits hundreds)</option><option value="S">Small</option><option value="M">Medium</option><option value="L">Large</option>
        </select>
      </Setting>
      <Setting label="Live at once" hint={maxLive > 48 ? 'Only the tiles on screen are live, so scroll to see more. Over 48 the pictures are tiny and need a strong computer (Chrome on a laptop with 16 GB and a wired connection). If the page gets slow, choose fewer, or set View to Pictures.' : 'How many students move live. Tap one to zoom in at full quality. More needs a stronger device.'}>
        <select className={dSelect} style={{ colorScheme: 'dark' }} aria-label="Live at once" value={maxLive} disabled={mode !== 'live'} onChange={(e) => setMaxLive(Number(e.target.value))}>
          {LIVE_CHOICES.map((n) => <option key={n} value={n}>{n} students</option>)}
        </select>
      </Setting>
      <Setting label="Picture quality" hint="Auto: sharp when few students are live or the tiles are big, lighter as the number grows. Sharper: clearer text on shared screens (up to 24 students). Lighter: saves your internet and computer. Zoom is always full quality.">
        <select className={dSelect} style={{ colorScheme: 'dark' }} aria-label="Picture quality" value={qualityPref} disabled={mode !== 'live'} onChange={(e) => setQualityPref(e.target.value as QualityPref)}>
          <option value="auto">Auto (recommended)</option><option value="sharp">Sharper</option><option value="light">Lighter</option>
        </select>
      </Setting>
      <Setting label="Browsers" hint="Lets students without the app (for example on an iPhone) take the test in their browser. It cannot lock their device, only watch it.">
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold md:min-h-9">
          <input type="checkbox" className="h-5 w-5 accent-blue-500" checked={!!room?.exam?.allow_web} disabled={busy || !open} onChange={(e) => void post({ allowWeb: e.target.checked })} />
          Allow browsers
        </label>
      </Setting>
      <Setting label="Browsers on" hint="Which devices may use the browser. iPhone and iPad only: laptops and Android phones must use the MySEB app (a device can claim to be an iPhone, so this stops ordinary students, not a determined one).">
        <select className={dSelect} style={{ colorScheme: 'dark' }} aria-label="Browsers on" value={room?.exam?.web_devices ?? 'any'} disabled={busy || !open || !room?.exam?.allow_web} onChange={(e) => void post({ webDevices: e.target.value })}>
          <option value="any">Any device</option><option value="ios">iPhone and iPad only</option>
        </select>
      </Setting>
      <Setting label="Browser rules" hint="Standard (default): your 'If a student leaves' rule applies, so a phone call or a notification never ends a test by itself, and you review what was recorded. Strict: a student in a browser is rejected at once if they leave the page, close the tab, turn the camera off or their face leaves the camera. A phone call or notification can trigger this. Their answers are kept and you can let them back in.">
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold md:min-h-9">
          <input type="checkbox" className="h-5 w-5 accent-blue-500" checked={room?.exam?.web_strict !== false} disabled={busy || !open || !room?.exam?.allow_web} onChange={(e) => void post({ webStrict: e.target.checked })} />
          Strict for browsers (optional)
        </label>
      </Setting>
      <Setting label="Faces in the camera" hint="Browsers only. If more than one person is in the camera: do nothing, warn the student (recorded), or disqualify them after 5 seconds.">
        <select className={dSelect} style={{ colorScheme: 'dark' }} aria-label="Faces in the camera" value={room?.exam?.multi_face ?? 'warn'} disabled={busy || !open || !room?.exam?.allow_web} onChange={(e) => void post({ multiFace: e.target.value })}>
          <option value="off">Ignore</option><option value="warn">Warn and record</option><option value="end">Disqualify</option>
        </select>
      </Setting>
      <Setting label="Student card" hint="Browsers only. Before the test opens, each student shows their student card to the camera and you let them in or refuse. You see one picture, and it is deleted when you decide.">
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold md:min-h-9">
          <input type="checkbox" className="h-5 w-5 accent-blue-500" checked={!!room?.exam?.id_check} disabled={busy || !open || !room?.exam?.allow_web} onChange={(e) => void post({ idCheck: e.target.checked })} />
          Check the student card
        </label>
      </Setting>
      <Setting label="Listening" hint="Lets you hear one student at a time. They see a notice while you do.">
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold md:min-h-9">
          <input type="checkbox" className="h-5 w-5 accent-blue-500" checked={sound} disabled={busy || !open || mode !== 'live' || source === 'screen'} onChange={(e) => act(() => call('/settings', 'POST', { liveMode: 'live', liveSound: e.target.checked, liveSource: source, leaveAction }))} />
          Allow listening
        </label>
      </Setting>
    </div>
  );

  const needsCount = alerts.length + idq.length;
  const menu: Array<{ label: string; hint?: string; onClick: () => void; disabled?: boolean; danger?: boolean }> = [
    { label: 'Pause everyone', hint: 'Stops every student until you let them continue', disabled: busy || !open, onClick: () => void act(() => call('/pause-all', 'POST')) },
    { label: 'Let everyone continue', hint: 'Lets every paused student carry on', disabled: busy || !open, onClick: () => void act(() => call('/resume-all', 'POST')) },
    { label: 'Room assistant', hint: agent?.rules.on ? 'On: handles routine moments' : 'Off', onClick: () => { setView('needs'); setAgentOpen(true); } },
    { label: 'Settings', hint: 'Browsers, rules, tile size', onClick: () => setSettingsOpen(true) },
    { label: 'Report (Excel)', hint: 'Who joined, when, everything MySEB saw', disabled: busy || students.length === 0, onClick: () => void downloadReport() },
    { label: 'End test for everyone', danger: true, disabled: busy || !open, onClick: endAll },
  ];
  const menuButton = (m: (typeof menu)[number]) => (
    <button key={m.label} type="button" disabled={m.disabled} onClick={() => { setMoreOpen(false); m.onClick(); }}
      className={`flex min-h-12 w-full flex-col items-start justify-center rounded-xl px-3.5 py-2 text-left text-sm font-semibold hover:bg-white/10 active:bg-white/15 disabled:opacity-40 ${m.danger ? 'text-rose-300' : 'text-slate-100'} ${FOCUS}`}>
      {m.label}{m.hint && <span className="mt-0.5 text-xs font-normal text-slate-400">{m.hint}</span>}
    </button>
  );
  const navItem = (id: 'room' | 'needs' | 'code' | 'more', label: string, icon: string, active: boolean, onClick: () => void, badge = 0) => (
    <button key={id} type="button" onClick={onClick} aria-current={active ? 'page' : undefined} aria-label={badge ? `${label}, ${badge} waiting` : label}
      className={`relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold ${active ? 'text-white' : 'text-slate-400'} ${FOCUS}`}>
      <span className={`relative flex h-7 w-12 items-center justify-center rounded-full ${active ? 'bg-white/10' : ''}`}>
        <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={icon} /></svg>
        {badge > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-rose-600 px-1 text-center text-[10px] font-bold leading-[18px] text-white">{badge}</span>}
      </span>
      {label}
    </button>
  );
  const ICON = {
    room: 'M4 5h7v7H4zM13 5h7v7h-7zM4 14h7v5H4zM13 14h7v5h-7z',
    needs: 'M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7M10 20a2 2 0 0 0 4 0',
    code: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h3v3h-3zM19 14v3M14 19h6',
    more: 'M12 5.5v.01M12 12v.01M12 18.5v.01',
  };

  const needsPanel = (
    <div className="space-y-3">
      <h2 className="flex items-center justify-between text-sm font-bold md:text-base">Needs you<span className={`rounded-full px-2 py-0.5 text-xs font-bold ${needsCount ? 'bg-rose-600 text-white' : 'bg-white/10 text-slate-300'}`}>{needsCount}</span></h2>
      {needsCount === 0 && <p className="rounded-2xl border border-dashed border-white/15 px-4 py-6 text-center text-sm text-slate-400">Nothing needs you right now. Alerts, student cards and what the assistant could not decide appear here.</p>}
        {idq.length > 0 && (
          <section aria-label="Student cards to check" className="rounded-2xl border border-sky-400/40 bg-sky-500/10 p-3">
            <p className="mb-2 text-sm font-bold text-sky-100">{idq.length} student{idq.length === 1 ? '' : 's'} showed a card. Check the name and photo, then let them in.</p>
            <ul className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-1 md:mx-0 md:flex-col md:overflow-visible md:px-0">
              {idq.map((c) => (
                <li key={c.id} className="w-64 shrink-0 snap-start overflow-hidden rounded-xl border border-white/10 bg-slate-900 md:w-full">
                  <img src={c.image} alt={`Card shown by ${c.student_name}`} className="aspect-[4/3] w-full object-cover" />
                  <div className="space-y-2 p-2.5"><p className="truncate text-sm font-bold text-white" title={c.student_name}>Typed name: {c.student_name}</p>
                    <div className="flex gap-2">
                      <button type="button" disabled={busy} onClick={() => void decideId(c.id, true)} className={`min-h-11 flex-1 rounded-lg bg-emerald-500 px-3 text-sm font-bold text-white hover:bg-emerald-400 disabled:opacity-40 md:min-h-9 md:text-xs ${FOCUS}`}>Let in</button>
                      <button type="button" disabled={busy} onClick={() => void decideId(c.id, false)} className={`min-h-11 flex-1 rounded-lg bg-rose-600 px-3 text-sm font-bold text-white hover:bg-rose-500 disabled:opacity-40 md:min-h-9 md:text-xs ${FOCUS}`}>Refuse</button>
                    </div></div>
                </li>
              ))}
            </ul>
          </section>
        )}
        {alerts.length > 0 && (
          <ul aria-live="assertive" className="space-y-2">
            {alerts.slice(0, 30).map((a) => (
              <li key={a.id} className="rounded-xl border border-rose-500/50 bg-rose-500/10 p-3">
                <p className="flex min-w-0 items-start gap-2.5 text-sm font-semibold text-rose-100"><span className="mt-1.5 h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-rose-500" /><span className="min-w-0"><strong>{a.name}</strong>: {a.text}</span></p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {!a.ended && <button type="button" disabled={busy} onClick={() => act(() => call(`/sessions/${a.id}/resume`, 'POST'))} className={`${dBtn} flex-1 !min-h-10 text-xs md:flex-none`}>Let them continue</button>}
                  {!a.ended && <button type="button" disabled={busy} onClick={() => { setAlerts((c) => c.filter((x) => x.id !== a.id)); void act(() => call(`/sessions/${a.id}/end`, 'POST')); }} className={`${dDanger} flex-1 !min-h-10 text-xs md:flex-none`}>End test now</button>}
                  <button type="button" onClick={() => setAlerts((c) => c.filter((x) => x.id !== a.id))} className={`${dBtn} flex-1 !min-h-10 text-xs md:flex-none`}>Dismiss</button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {room && (
          <section aria-label="Room assistant" className="rounded-2xl border border-white/10 bg-slate-900 p-3 sm:p-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <span aria-hidden className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${agent?.rules.on ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/5 text-slate-400'}`}>
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" /><path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" /></svg>
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-sm font-bold">Room assistant <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold tracking-wide ${agent?.rules.on ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-slate-200'}`}>{agent?.rules.on ? 'ON' : 'OFF'}</span></p>
                <p className="text-xs leading-snug text-slate-400">{agent?.rules.on
                  ? `Lets a student back in after ${agent.rules.afterSeconds} s when the reason is small (face left the camera, lost connection), up to ${agent.rules.maxResumes} time${agent.rules.maxResumes === 1 ? '' : 's'} each${agent.rules.endAfterMax ? ', then ends their test' : ', then tells you'}. Let back in so far: ${agent.resumed}.`
                  : 'Handles the routine moments for you and lists only what needs you. It never touches anyone you paused or anyone who looks like cheating.'}</p>
              </div>
              <div className="flex w-full gap-2">
                <button type="button" className={`${agent?.rules.on ? dBtn : dPrimary} flex-1`} disabled={busy || !open} onClick={() => void setRules({ on: !agent?.rules.on })}>{agent?.rules.on ? 'Turn off' : 'Turn on'}</button>
                <button type="button" aria-expanded={agentOpen} className={`${dBtn} flex-1`} onClick={() => setAgentOpen((v) => !v)}>Rules</button>
              </div>
            </div>
            {agentOpen && (
              <div className="mt-3 grid gap-3 border-t border-white/10 pt-3 sm:grid-cols-3">
                <Setting label="Wait before letting back in" hint="They must be connected again.">
                  <select className={dSelect} style={{ colorScheme: 'dark' }} aria-label="Wait before letting back in" value={agent?.rules.afterSeconds ?? 30} disabled={busy || !open} onChange={(e) => void setRules({ afterSeconds: Number(e.target.value) })}>
                    {[10, 20, 30, 60, 120].map((n) => <option key={n} value={n}>{n} seconds</option>)}
                  </select>
                </Setting>
                <Setting label="Times each student" hint="After this it tells you instead.">
                  <select className={dSelect} style={{ colorScheme: 'dark' }} aria-label="Times each student" value={agent?.rules.maxResumes ?? 2} disabled={busy || !open} onChange={(e) => void setRules({ maxResumes: Number(e.target.value) })}>
                    {[1, 2, 3, 5].map((n) => <option key={n} value={n}>{n} time{n === 1 ? '' : 's'}</option>)}
                  </select>
                </Setting>
                <Setting label="What it may do" hint="Watch: it only looks and tells you. Assist: it also lets students back in.">
                  <select className={dSelect} style={{ colorScheme: 'dark' }} aria-label="What the assistant may do" value={agent?.rules.level ?? 'assist'} disabled={busy || !open} onChange={(e) => { const level = e.target.value as 'watch' | 'assist' | 'run'; if (level !== 'run') { void setRules({ level }); return; } if (confirm('Autopilot runs this test without you: it warns students, lets a warned student carry on, gives time if many connections drop, announces the time left, closes the test when everyone has finished and sends you the report. It cannot see everything (a phone out of view, help by voice), so it reduces cheating but cannot stop all of it. Switch it on?')) void setRules({ level: 'run', confirmAutopilot: true } as never); }}>
                    <option value="assist">Assist</option><option value="watch">Watch only</option><option value="run">Autopilot (no lecturer needed)</option>
                  </select>
                </Setting>
                {agent?.rules.level === 'run' && (
                  <>
                    <Setting label="When serious rules are broken" hint="Screenshot, recording app, second person, pasting. The first one only gets a warning.">
                      <select className={dSelect} style={{ colorScheme: 'dark' }} aria-label="Autopilot policy for serious signals" value={agent.rules.serious} disabled={busy || !open} onChange={(e) => { if (e.target.value !== 'end' || confirm('Autopilot will END a student\'s test by itself at the strike limit. You can let them back in from the live room while time remains. Continue?')) void setRules({ serious: e.target.value as 'flag' | 'end' }); }}>
                        <option value="flag">Warn and record only</option><option value="end">End their test at the limit</option>
                      </select>
                    </Setting>
                    <Setting label="Serious signals allowed" hint="Before the policy applies. Earlier ones get a warning.">
                      <select className={dSelect} style={{ colorScheme: 'dark' }} aria-label="Serious signals allowed" value={agent.rules.seriousStrikes} disabled={busy || !open} onChange={(e) => void setRules({ seriousStrikes: Number(e.target.value) })}>
                        {[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}
                      </select>
                    </Setting>
                    <Setting label="Close the test" hint="When everyone has finished, after two quiet minutes.">
                      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold md:min-h-9">
                        <input type="checkbox" className="h-5 w-5 accent-blue-500" checked={agent.rules.autoClose} disabled={busy || !open} onChange={(e) => void setRules({ autoClose: e.target.checked })} />
                        Close it by itself
                      </label>
                    </Setting>
                    <Setting label="Opens at" hint="Autopilot makes the join code then and sends it to you. Keep the assistant on until then.">
                      <input type="datetime-local" className={dSelect} style={{ colorScheme: 'dark' }} aria-label="When the test opens" value={localInput(agent.rules.opensAt)} disabled={busy || !open} onChange={(e) => void setRules({ opensAt: e.target.value ? new Date(e.target.value).toISOString() : null })} />
                    </Setting>
                    <Setting label="Closes at" hint="The test is closed then, and the report follows.">
                      <input type="datetime-local" className={dSelect} style={{ colorScheme: 'dark' }} aria-label="When the test closes" value={localInput(agent.rules.closesAt)} disabled={busy || !open} onChange={(e) => void setRules({ closesAt: e.target.value ? new Date(e.target.value).toISOString() : null })} />
                    </Setting>
                    {agent.rules.autoClose && (
                      <Setting label="Keep it open after the last student" hint="A longer wait lets you review flags and give time back before it closes.">
                        <select className={dSelect} style={{ colorScheme: 'dark' }} aria-label="Minutes to keep the test open after everyone has finished" value={agent.rules.closeAfterMinutes} disabled={busy || !open} onChange={(e) => void setRules({ closeAfterMinutes: Number(e.target.value) })}>
                          {[2, 10, 30, 60].map((n) => <option key={n} value={n}>{n} minutes</option>)}
                        </select>
                      </Setting>
                    )}
                  </>
                )}
                <Setting label="Picture checks (AI)" hint="Small camera pictures are looked at by an AI model: how many people, a face in view, a phone. Notes for you only; nobody is ended by it. It uses your credits.">
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold md:min-h-9">
                    <input type="checkbox" className="h-5 w-5 accent-blue-500" checked={!!agent?.rules.vision} disabled={busy || !open} onChange={(e) => { if (!e.target.checked) void setRules({ vision: false }); else if (confirm('Small camera pictures of students will be sent to the AI provider and checked. Students are told when it starts. It can miss things (the pictures are small) and it can be wrong, so it only adds notes for you. Camera pictures must be on in this room. Switch it on?')) void setRules({ vision: true, confirmVision: true }); }} />
                    Check pictures
                  </label>
                </Setting>
                <Setting label="Practice mode" hint="It writes what it would do and does nothing. Good for a first test.">
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold md:min-h-9">
                    <input type="checkbox" className="h-5 w-5 accent-blue-500" checked={!!agent?.rules.dryRun} disabled={busy || !open} onChange={(e) => void setRules({ dryRun: e.target.checked })} />
                    Practice only
                  </label>
                </Setting>
                <Setting label="Most time it may add" hint="In total, by itself. You are never limited.">
                  <select className={dSelect} style={{ colorScheme: 'dark' }} aria-label="Most minutes the assistant may add" value={agent?.rules.maxAddMinutes ?? 15} disabled={busy || !open} onChange={(e) => void setRules({ maxAddMinutes: Number(e.target.value) })}>
                    {[5, 10, 15, 30, 60].map((n) => <option key={n} value={n}>{n} minutes</option>)}
                  </select>
                </Setting>
                <Setting label="Times it may pause the room" hint="For an incident. 0 means never by itself.">
                  <select className={dSelect} style={{ colorScheme: 'dark' }} aria-label="Times the assistant may pause the room" value={agent?.rules.maxRoomPauses ?? 2} disabled={busy || !open} onChange={(e) => void setRules({ maxRoomPauses: Number(e.target.value) })}>
                    {[0, 1, 2, 3, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </Setting>
                <Setting label="After the limit" hint="Off: you are told and decide. On: their test ends by itself.">
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold md:min-h-9">
                    <input type="checkbox" className="h-5 w-5 accent-blue-500" checked={!!agent?.rules.endAfterMax} disabled={busy || !open} onChange={(e) => { if (!e.target.checked || confirm('End a student\'s test by itself when they have used all their chances?')) void setRules({ endAfterMax: e.target.checked }); }} />
                    End their test
                  </label>
                </Setting>
              </div>
            )}
            {open && (
              <div className="mt-3 grid gap-2 border-t border-white/10 pt-3" aria-label="Act in the room">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">The whole room</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={dBtn} disabled={busy} onClick={() => { if (confirm('Pause everyone who is in the test?')) void roomDo({ action: 'pause_room', reason: 'paused by the lecturer' }, 'Everyone is paused.'); }}>Pause everyone</button>
                  <button type="button" className={dBtn} disabled={busy} onClick={() => void roomDo({ action: 'resume_room' }, 'Everyone is let back in.')}>Let everyone back in</button>
                  {[5, 10].map((n) => <button key={n} type="button" className={dBtn} disabled={busy} onClick={() => { if (confirm(`Add ${n} minutes for everyone still in the test?`)) void roomDo({ action: 'add_time', minutes: n }, `${n} minutes added for everyone.`); }}>+{n} min for all</button>)}
                </div>
                <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (roomMsg.trim()) void roomDo({ action: 'notice', text: roomMsg.trim() }, 'Message sent to the students.'); }}>
                  <input className={`${dSelect} min-w-0 flex-1`} aria-label="Message to all students" maxLength={300} placeholder="Message to all students" value={roomMsg} onChange={(e) => setRoomMsg(e.target.value)} />
                  <button type="submit" className={dPrimary} disabled={busy || !roomMsg.trim()}>Send</button>
                </form>
                {roomNote && <p role="status" className="text-xs text-slate-300">{roomNote}</p>}
                {agent?.rules.on && <p className="text-xs text-slate-400">By itself so far: paused {agent.usage.roomPauses} of {agent.rules.maxRoomPauses} times, {agent.usage.addedMinutes} of {agent.rules.maxAddMinutes} minutes added.</p>}
              </div>
            )}
            {agent?.report && (
              <div className="mt-3 rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-3" aria-label="Final report">
                <p className="text-xs font-bold uppercase tracking-wide text-emerald-300">Final report · {new Date(agent.report.at).toLocaleString([], { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}</p>
                <pre className="mt-2 whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-100">{agent.report.text}</pre>
              </div>
            )}
            {agent && agent.log.length > 0 && (
              <ul className="mt-3 divide-y divide-white/10 border-t border-white/10 text-sm" aria-label="What the assistant did">
                {agent.log.slice(0, 6).map((e, i) => (
                  <li key={`${e.at}-${i}`} className="flex items-start gap-2.5 py-2">
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${e.kind === 'resumed' || e.kind === 'room' || e.kind === 'report' ? 'bg-emerald-400' : e.kind === 'warned' || e.kind === 'vision' ? 'bg-amber-400' : e.kind === 'would' ? 'bg-sky-400' : e.kind === 'refused' ? 'bg-rose-400' : e.kind === 'needs_you' || e.kind === 'card' ? 'bg-amber-400' : e.kind === 'ended' ? 'bg-rose-400' : 'bg-slate-500'}`} />
                    <p className="min-w-0 flex-1 text-slate-200">{e.student && <strong className="font-semibold text-white">{e.student}: </strong>}{e.text}</p>
                    <time className="shrink-0 text-xs tabular-nums text-slate-500" dateTime={e.at}>{new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        {room && <ReviewQueue call={call} title={room.exam?.title ?? 'Test'} refreshKey={`${room.exam?.status}:${students.filter((x) => x.status === 'ENDED').length}`} />}

    </div>
  );

  return (
    <div className="min-h-[100dvh] bg-slate-950 text-slate-100 antialiased">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-slate-950/90 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex max-w-[1800px] items-center gap-2.5 px-3 py-2.5 md:gap-3 md:px-4 md:py-3">
          <button type="button" onClick={onBack} className={`${dBtn} !px-0 w-11 shrink-0 text-lg md:w-10`} aria-label="Back">←</button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-base font-bold leading-tight md:text-lg">{room?.exam?.title ?? 'Live room'}</h1>
              {open
                ? <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-extrabold tracking-wide text-white"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />LIVE</span>
                : <span className="shrink-0 rounded-full bg-slate-700 px-2 py-0.5 text-[10px] font-bold">Ended</span>}
            </div>
            <p className="truncate text-xs text-slate-400">{open ? `${students.length} student${students.length === 1 ? '' : 's'} · ${connected ? 'instant updates' : `updates every ${every / 1000} s`}${mode === 'live' ? ` · ${watching} live picture${watching === 1 ? '' : 's'}` : ''}` : 'This test has ended'}</p>
          </div>
          <div className="relative hidden items-center gap-2 md:flex">
            <button type="button" className={dPrimary} onClick={onCode} disabled={busy || !open}>{codeLabel}</button>
            <button type="button" className={dBtn} onClick={() => setSettingsOpen(true)}>Settings</button>
            <button type="button" className={`${dBtn} !px-0 w-10`} aria-haspopup="menu" aria-expanded={moreOpen} aria-label="More actions" onClick={() => setMoreOpen((v) => !v)}>
              <svg aria-hidden viewBox="0 0 24 24" className="mx-auto h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d={ICON.more} /></svg>
            </button>
            {moreOpen && !isPhone && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setMoreOpen(false)} />
                <div role="menu" className="absolute right-0 top-full z-40 mt-2 w-72 rounded-2xl border border-white/10 bg-slate-900 p-1.5 shadow-2xl">
                  {menu.slice(0, 5).map(menuButton)}
                  <div className="my-1 border-t border-white/10" />
                  {menu.slice(5).map(menuButton)}
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1800px] px-3 pb-28 pt-3 md:px-4 md:pb-8 md:pt-4">
        {mode === 'live' && turn === false && (
          <p role="note" className="mb-3 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3.5 py-2.5 text-xs leading-relaxed text-amber-100">
            <strong className="font-bold">Some students may only show a picture.</strong> Live video needs a relay server (TURN) for students on mobile data or strict school networks, and none is set up on this server. Those students show the small picture instead; everything else works. Set it up once for the whole site: see docs/MYSEB_LIVE_SCALE.md.
          </p>
        )}
        {err && <p role="alert" className="mb-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm font-semibold text-rose-200">{err}</p>}
        <div className="md:grid md:grid-cols-[minmax(0,1fr)_340px] md:items-start md:gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
          <section aria-label="Students" className={`min-w-0 ${view === 'needs' ? 'hidden md:block' : ''}`}>
            <div className="mb-3 grid grid-cols-4 gap-1.5 md:flex md:flex-wrap md:gap-2" aria-label="How many students are where">
              {chips.map(([k, label]) => (
                <div key={k} className="flex min-w-0 flex-col-reverse items-start rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5 md:flex-row md:items-center md:gap-2 md:rounded-full md:px-3.5 md:py-1">
                  <p className="flex min-w-0 items-center gap-1.5 text-[10px] font-semibold text-slate-400 md:text-[12px] md:text-slate-200"><span className={`h-1.5 w-1.5 shrink-0 md:h-2 md:w-2 rounded-full ${DOT[k]}`} /><span className="truncate">{isPhone ? SHORT[k] : label}</span></p>
                  <p className="text-lg font-bold leading-none tabular-nums text-white md:text-sm">{room?.counts[k] ?? 0}</p>
                </div>
              ))}
            </div>
            <div className="mb-3 flex flex-col gap-2">
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a student" aria-label="Find a student" enterKeyHint="search"
                className="min-h-11 w-full rounded-xl border border-white/15 bg-slate-900 px-3.5 text-base text-slate-100 outline-none placeholder:text-slate-500 focus:border-blue-400 md:min-h-10 md:text-sm" />
              <div role="tablist" aria-label="Who to show" className="flex overflow-hidden rounded-xl border border-white/15">
                <button type="button" role="tab" aria-selected={filter === 'all'} onClick={() => setFilter('all')} className={tab('all')}>Everyone <span className="opacity-70">{students.length}</span></button>
                <button type="button" role="tab" aria-selected={filter === 'attention'} onClick={() => setFilter('attention')} className={tab('attention')}>Paused or away{attention ? <span className="ml-1 rounded-full bg-amber-500 px-1.5 text-[11px] font-bold text-slate-950">{attention}</span> : null}</button>
                <button type="button" role="tab" aria-selected={filter === 'testing'} onClick={() => setFilter('testing')} className={tab('testing')}>In the test</button>
              </div>
            </div>
        {mode !== 'off' && <p className="mb-4 text-xs leading-relaxed text-slate-500">
          Students were told what is shown ({source === 'camera' ? 'their camera' : source === 'screen' ? 'their whole screen' : 'their screen and camera'}) and must agree.{showScreen ? ' If sharing stops, questions lock until the student reconnects.' : ''} {mode === 'live' ? `Live video is shown for the ${maxLive} students on screen at a time; tap a student to zoom in and see them in full quality; the rest show a small picture. Nothing is recorded or saved.${sound ? ' Press Listen on a tile to hear that student; they see a notice while you do.' : ''}` : 'Pictures are small, replaced every 10 seconds, and never saved.'}
        </p>}

          {!room ? <p className="py-20 text-center text-slate-500">Loading…</p> : students.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/15 px-4 py-14 text-center">
              <svg aria-hidden viewBox="0 0 24 24" className="mx-auto mb-3 h-10 w-10 text-slate-600" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.6-3.4 3.3-5.5 6.5-5.5s5.9 2.1 6.5 5.5" /><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c2 .7 3.2 2.4 3.5 5.2" /></svg>
              <p className="text-lg font-semibold">Nobody is in yet</p>
              <p className="mx-auto mt-1 max-w-sm text-sm text-slate-400">Get a code, show it to your students, and they will appear here as they join MySEB.</p>
              {open && <button type="button" className={`${dPrimary} mt-4`} onClick={() => void makeCode()} disabled={busy}>Get code for students</button>}
            </div>
          ) : shown.length === 0 ? <p className="py-16 text-center text-slate-500">{filter === 'attention' ? 'Nobody needs attention right now.' : 'No student matches.'}</p> : (
            <ul className="grid gap-2.5 md:gap-3" style={{ gridTemplateColumns: columns }}>
              {shown.map((s) => {
                const q = s.live?.question;
                const pct = q?.index && q.total ? Math.min(100, Math.round((q.index / q.total) * 100)) : 0;
                const qText = s.preparing && s.status !== 'ENDED' ? 'Not started' : s.status === 'ENDED' ? (s.end_reason === 'student_exit' ? 'Student ended it' : s.end_reason === 'setup_timeout' ? 'Preparation expired' : s.end_reason === 'time_up' ? 'Time is up' : s.end_reason === 'teacher' ? 'Ended by you' : s.end_reason && s.end_reason !== 'exam_ended' && WHY[s.end_reason] ? `Disqualified · ${WHY[s.end_reason]}` : 'Finished')
                  : q ? `${q.index ? `Q${q.index}${q.total ? ` of ${q.total}` : ''}` : ''}${q.label ? `${q.index ? ' · ' : ''}${q.label}` : ''}` || '…' : 'Not started';
                const act2 = 'min-h-11 flex-1 rounded-lg px-3 text-xs font-semibold md:min-h-9 md:flex-none disabled:opacity-40 ' + FOCUS;
                return (
                  <li key={s.id} data-sid={s.id} ref={watchTile} className={`group flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-slate-900 ${RING_D[s.status]}`}>
                    <div role="button" tabIndex={0} aria-label={`Zoom in on ${s.student_name}`} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setFocus(s.id); } }}
                      className={`relative cursor-zoom-in bg-slate-800 ${FOCUS} ${showScreen ? 'aspect-video' : 'aspect-[4/3]'}`} onClick={() => setFocus(s.id)}>
                      {showScreen && (screens[s.id] || pics[s.id]?.screen) ? (
                        <>
                          {screens[s.id] ? <LiveVideo stream={screens[s.id]} muted mirror={false} fit="object-contain" /> : <img src={pics[s.id]?.screen ?? ''} alt={`Screen: ${s.student_name}`} className="h-full w-full object-contain" />}
                          {source === 'both' && (streams[s.id] || pics[s.id]?.frame) && (
                            <div className="absolute bottom-9 right-2 h-1/3 w-[28%] overflow-hidden rounded-lg border-2 border-white/80 shadow">
                              {streams[s.id] ? <LiveVideo stream={streams[s.id]} muted={listen !== s.id} /> : <img src={pics[s.id]?.frame ?? ''} alt={`Camera: ${s.student_name}`} className="h-full w-full -scale-x-100 object-cover" />}
                            </div>
                          )}
                        </>
                      ) : streams[s.id] ? <LiveVideo stream={streams[s.id]} muted={listen !== s.id} /> : pics[s.id]?.frame ? <img src={pics[s.id].frame ?? ''} alt={`Camera: ${s.student_name}`} className="h-full w-full -scale-x-100 object-cover" /> : (
                        <div className="flex h-full items-center justify-center px-3 text-center text-xs font-medium text-slate-500">
                          {mode === 'off' ? 'Live view is off' : s.live?.screen_state === 'partial' ? 'Shared a window, not the whole screen' : s.live?.screen_state === 'denied' ? 'Screen sharing is off' : s.live?.camera === 'busy' ? 'Another app is using the camera' : s.live?.camera === 'denied' ? 'Camera blocked' : s.live?.camera === 'ask' ? 'Waiting for the student to agree' : s.status === 'ENDED' ? 'Finished' : 'No picture yet'}
                        </div>
                      )}
                      <span title={studentLabel(s)} className="absolute left-1.5 top-1.5 inline-flex items-center gap-1.5 rounded-full bg-slate-950/80 px-2 py-0.5 text-[10px] font-bold text-white backdrop-blur md:px-2.5 md:text-[11px]"><span className={`h-1.5 w-1.5 rounded-full ${DOT[s.status]}`} />{!dense && studentLabel(s)}</span>
                      {(streams[s.id] || screens[s.id]) && <span className="absolute right-2 top-2 flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />LIVE</span>}
                      {!streams[s.id] && !screens[s.id] && pics[s.id]?.age != null && (pics[s.id].age as number) > 30 && <span className="absolute right-2 top-2 rounded bg-black/60 px-1.5 text-[10px] text-white">{pics[s.id].age}s ago</span>}
                      {mode === 'live' && !dense && !streams[s.id] && !screens[s.id] && visible.has(s.id) && (s.status === 'IN_EXAM' || s.status === 'PAUSED') && (() => {
                        const st = tileLiveState(false, askedAt.get(s.id), Date.now() + clock * 0, startUpMs(wanted.length));
                        return st === 'connecting'
                          ? <span className="absolute bottom-10 right-2 flex items-center gap-1.5 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-slate-200"><span className="h-2.5 w-2.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />Connecting live…</span>
                          : <span title="Live video could not start for this student (strict network or no relay). The small picture is shown instead." className="absolute bottom-10 right-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-amber-200">Picture only</span>;
                      })()}
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-2.5 pb-2 pt-9 md:px-3 md:pb-2.5 md:pt-10">
                        <p className={`truncate font-bold text-white ${dense ? 'text-[11px] leading-tight' : 'text-sm'}`} title={s.student_name}>{s.student_name}</p>
                        {!!s.live?.screen_stopped_at && <p className="text-[11px] text-amber-200">Sharing interrupted at {new Date(s.live.screen_stopped_at).toLocaleTimeString()}</p>}
                        {!dense && <p className="truncate text-[11px] text-slate-300" title={q?.label}>{qText}</p>}
                      </div>
                      {q?.total ? <div className="absolute inset-x-0 bottom-0 h-1 bg-white/10"><div className="h-full bg-emerald-400" style={{ width: `${pct}%` }} /></div> : null}
                      <button type="button" tabIndex={-1} aria-hidden onClick={(e) => { e.stopPropagation(); setFocus(s.id); }} className="absolute bottom-9 left-2 hidden rounded-full bg-black/60 px-2.5 py-0.5 text-[11px] font-bold text-white opacity-0 hover:bg-black/80 group-hover:opacity-100 md:block">Zoom</button>
                    </div>
                    {!dense && <div className="flex flex-1 flex-col gap-1.5 p-2.5">
                      {(() => {
                      const h = helpFor(s);
                      return (
                        <div className="flex items-center gap-2">
                          <p className="min-w-0 flex-1 truncate text-[11px] text-slate-500">{s.client_type === 'web' ? 'browser' : s.client_type}{s.platform ? ` · ${s.platform}` : ''}{s.status !== 'ENDED' && s.seen_ago > 15 ? ` · seen ${s.seen_ago}s ago` : ''}</p>
                          <button type="button" onClick={() => setHelpId(s.id)} aria-label={`Help ${s.student_name}: ${h.title}`} title={h.level === 'ok' ? 'Help' : h.title}
                            className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${h.level === 'fix' ? 'bg-amber-400 text-slate-950 hover:bg-amber-300' : h.level === 'info' ? 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/40 hover:bg-sky-500/30' : 'bg-white/5 text-slate-400 hover:bg-white/10'} ${FOCUS}`}>
                            <svg aria-hidden viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="3.4" /><path d="M5.7 5.7l3.9 3.9M14.4 14.4l3.9 3.9M18.3 5.7l-3.9 3.9M9.6 14.4l-3.9 3.9" /></svg>
                            {h.level === 'fix' && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 animate-pulse rounded-full bg-rose-500 ring-2 ring-slate-900" />}
                          </button>
                        </div>
                      );
                    })()}
                      {(s.status === 'PAUSED' || s.status === 'LEFT') && <p className="text-xs font-semibold text-amber-300">{why(s.pause_reason ?? s.last_violation)}</p>}
                      {s.id_status === 'pending' && s.status !== 'ENDED' && <p className="text-xs font-semibold text-sky-300">Showing their student card</p>}
                      {(s.aside_seconds ?? 0) >= 10 && s.status !== 'ENDED' && <p className="text-xs text-slate-400" title="How long their face was turned well away from the camera. Only a number for you to judge: it never disqualifies anyone.">Looked aside {s.aside_seconds} s</p>}
                      {(s.reinstated_count ?? 0) > 0 && <p className="text-xs text-slate-400">Let back in {s.reinstated_count === 1 ? 'once' : `${s.reinstated_count} times`}</p>}
                      {(s.given_back_seconds ?? 0) > 0 && <p className="text-xs text-sky-300" title="Time lost to a pause or a dropped connection was added back to this student's clock (never for their own violations).">+{Math.max(1, Math.round((s.given_back_seconds ?? 0) / 60))} min given back</p>}
                      <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
                        {(s.status === 'PAUSED' || s.status === 'LEFT') && <button type="button" className={`${act2} bg-blue-500 font-bold text-white hover:bg-blue-400`} disabled={busy} onClick={() => act(() => call(`/sessions/${s.id}/resume`, 'POST'))}>Resume</button>}
                        {sound && streams[s.id] && <ListenButton stream={streams[s.id]} on={listen === s.id} className={`${listen === s.id ? 'bg-white text-slate-950' : 'border border-white/15 bg-white/5 text-slate-100 hover:bg-white/10'} ${act2}`} onClick={() => setListen(listen === s.id ? null : s.id)} />}
                        {s.status === 'ENDED' && s.end_reason && !['teacher', 'time_up', 'exam_ended', 'student', 'student_exit'].includes(s.end_reason) && <button type="button" className={`${act2} bg-emerald-500 font-bold text-white hover:bg-emerald-400`} disabled={busy} title="Use this when the rule was broken by mistake: the student continues where they were. It is written in their log." onClick={() => { if (confirm(`Let ${s.student_name} back in? It is recorded in their log.`)) void act(() => call(`/sessions/${s.id}/reinstate`, 'POST')); }}>Let back in</button>}
                        {s.status !== 'ENDED' && <button type="button" className={`${act2} ${needs(s) ? 'bg-rose-600 font-bold text-white hover:bg-rose-500' : 'border border-white/15 bg-white/5 text-rose-300 hover:bg-white/10'}`} disabled={busy} onClick={() => { if (confirm(`End the test for ${s.student_name}?`)) void act(() => call(`/sessions/${s.id}/end`, 'POST')); }}>End</button>}
                        {s.has_partial && <button type="button" className={`${act2} border border-emerald-400/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20`} title="What this student had typed, saved every few seconds" onClick={async () => { try { const d = await call(`/sessions/${s.id}/partial`); const show = (v: unknown) => (Array.isArray(v) ? v.join(', ') : v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v ?? '')); setSaved({ name: s.student_name, at: d.saved_at ?? null, rows: Object.entries(d.answers ?? {}).map(([id, v]) => ({ q: (d.labels ?? {})[id] || id, a: show(v) })) }); } catch (e) { setErr(e instanceof Error ? e.message : 'Could not load.'); } }}>Saved answers</button>}
                        <button type="button" className={`${act2} border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10`} onClick={async () => { try { setLog({ name: s.student_name, rows: await call(`/sessions/${s.id}/violations`) }); } catch (e) { setErr(e instanceof Error ? e.message : 'Could not load.'); } }}>
                          {s.violation_count === 0 ? 'No problems' : `${s.violation_count} problem${s.violation_count === 1 ? '' : 's'}`}
                        </button>
                      </div>
                    </div>}
                </li>
                );
              })}
            </ul>
          )}
          </section>
          <aside aria-label="Needs you" className={`min-w-0 md:sticky md:top-[76px] md:max-h-[calc(100dvh-92px)] md:overflow-y-auto md:overscroll-contain md:pr-0.5 ${view === 'room' ? 'hidden md:block' : ''}`}>{needsPanel}</aside>
        </div>
      </main>

      {/* Phone: a bottom bar with four places. Desktop: the same things are in the header and the side panel. */}
      <nav aria-label="Live room" className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-slate-950/95 px-2 pt-1.5 backdrop-blur md:hidden" style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}>
        <div className="mx-auto flex max-w-md items-stretch">
          {navItem('room', 'Students', ICON.room, view === 'room', () => setView('room'))}
          {navItem('needs', 'Needs you', ICON.needs, view === 'needs', () => setView('needs'), needsCount)}
          {navItem('code', code ? 'Code' : 'Get code', ICON.code, false, onCode)}
          {navItem('more', 'More', ICON.more, false, () => setMoreOpen(true))}
        </div>
      </nav>

      {isPhone && moreOpen && (
        <Sheet title="More" onClose={() => setMoreOpen(false)}>
          <div className="space-y-0.5">
            {menu.slice(0, 5).map(menuButton)}
            <div className="my-1.5 border-t border-white/10" />
            {menu.slice(5).map(menuButton)}
          </div>
        </Sheet>
      )}
      {showCode && code && (
        <Sheet title="Code for students" wide onClose={() => setShowCode(false)}>
          <div className="flex flex-col gap-5 md:flex-row md:items-start md:gap-8">
            <div className="min-w-0 flex-1">
              <p className="text-sm text-slate-400">Students type this in MySEB</p>
              <p className="my-1.5 break-words font-mono text-[1.9rem] font-bold leading-tight tracking-wider text-white sm:text-4xl md:text-5xl">{code.display}</p>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:flex">
                <button type="button" className={dBtn} onClick={async () => { await navigator.clipboard.writeText(code.display); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? 'Copied' : 'Copy'}</button>
                <button type="button" className={dBtn} onClick={() => void makeCode()}>New code</button>
              </div>
              {code.joinUrl && (
                <div className="mt-4 max-w-md rounded-xl border border-white/10 bg-white/[0.04] p-3">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Link for students</p>
                  <p className="mt-1 break-all font-mono text-sm text-white" data-testid="join-link">{code.joinUrl}</p>
                  <div className="mt-2.5 grid grid-cols-2 gap-2 sm:flex">
                    <button type="button" className={dPrimary} onClick={async () => { await navigator.clipboard.writeText(code.joinUrl!); setLinkCopied(true); setTimeout(() => setLinkCopied(false), 1500); }}>{linkCopied ? 'Link copied' : 'Copy link'}</button>
                    <a className={`${dBtn} inline-flex items-center justify-center`} target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(studentInvite({ title: room?.exam?.title, joinUrl: code.joinUrl, code: code.display, site: window.location.origin }))}`}>Share on WhatsApp</a>
                  </div>
                  <p className="mt-2.5 text-xs text-slate-400">Students without the app get it here: <a className="break-all underline" href="/myseb/download" target="_blank" rel="noreferrer">{window.location.origin}/myseb/download</a></p>
                  <p className="mt-2.5 text-xs leading-relaxed text-slate-400">One link for everyone. On a laptop or an Android phone it opens MySEB with the code filled in, and downloads MySEB first if it is missing. On an iPhone it starts the test in the browser{room?.exam?.allow_web ? '' : ' (needs Settings → Browsers)'}.</p>
                  {!room?.exam?.allow_web && <button type="button" disabled={busy || !open} className={`${dBtn} mt-2.5 w-full sm:w-auto`} onClick={() => void post({ allowWeb: true })}>Turn on browsers for iPhones</button>}
                </div>
              )}
              <p className="mt-3 max-w-sm text-xs leading-relaxed text-slate-400">One code works for the whole class. It expires {new Date(code.expiresAt).toLocaleString()} or when you end the test. Install links: <a className="underline" href="/myseb/download" target="_blank" rel="noreferrer">bwenge.space/myseb/download</a>.</p>
            </div>
            <img alt="QR code: open MySEB on a phone" className="mx-auto h-44 w-44 shrink-0 rounded-xl bg-white p-1.5 md:mx-0 md:h-40 md:w-40" src={`data:image/svg+xml;utf8,${encodeURIComponent(code.qrSvg)}`} />
          </div>

        </Sheet>
      )}
      {settingsOpen && <Sheet title="Settings" wide onClose={() => setSettingsOpen(false)}>{settingsBody}</Sheet>}

      {focus && (() => {
        const s = students.find((x) => x.id === focus);
        if (!s) return null;
        return (
          <ZoomView
            student={s} screen={s.auth_pending || s.status==='ENDED' ? null : screens[s.id] ?? null} camera={s.auth_pending || s.status==='ENDED' ? null : streams[s.id] ?? null} screenPic={s.auth_pending || s.status==='ENDED' ? null : pics[s.id]?.screen ?? s.live?.screen ?? null} cameraPic={s.auth_pending || s.status==='ENDED' ? null : pics[s.id]?.frame ?? s.live?.frame ?? null}
            live={mode === 'live'} source={source} busy={busy} listening={listen === s.id} canListen={sound && !!streams[s.id]} stats={focusStats}
            onListen={() => setListen(listen === s.id ? null : s.id)}
            onResume={() => act(() => call(`/sessions/${s.id}/resume`, 'POST'))}
            onEnd={() => { void act(() => call(`/sessions/${s.id}/end`, 'POST')); }}
            onLive={() => act(() => call('/settings', 'POST', { liveMode: 'live', liveSound: sound, liveSource: source, leaveAction }))}
            onClose={() => setFocus(null)}
          />
        );
      })()}

      {pay && <MySebPayPanel payment={pay} onClose={() => setPay(null)} onAccess={() => { setPay(null); void makeCode(); }} />}
      {helpId && (() => {
        const st = students.find((x) => x.id === helpId);
        if (!st) return null;
        const h = helpFor(st);
        const first = st.student_name.split(' ')[0] || st.student_name;
        const card = idq.find((c) => c.id === st.id);
        const tone = h.level === 'fix' ? 'border-amber-400/40 bg-amber-400/10' : h.level === 'info' ? 'border-sky-400/40 bg-sky-500/10' : 'border-white/10 bg-white/[0.04]';
        return (
          <Sheet title={`Help ${st.student_name}`} onClose={() => setHelpId(null)}>
            <div className="space-y-4">
              <section className={`rounded-2xl border p-3.5 ${tone}`}>
                <p className="flex items-center gap-2 text-sm font-bold"><span className={`h-2.5 w-2.5 rounded-full ${h.level === 'fix' ? 'bg-amber-400' : h.level === 'info' ? 'bg-sky-400' : 'bg-emerald-400'}`} />{h.title}</p>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-200">{h.why}</p>
                {h.careful && <p className="mt-2 rounded-lg bg-amber-400/15 px-2.5 py-1.5 text-xs leading-snug text-amber-100">This reason could be more than a slip. Look at what happened below before you let them continue.</p>}
              </section>

              {h.can.length > 0 && (
                <section aria-label="What you can do" className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-400">What you can do</h3>
                  {h.can.includes('card') && card && (
                    <div className="overflow-hidden rounded-xl border border-white/10 bg-slate-950">
                      <img src={card.image} alt={`Card shown by ${card.student_name}`} className="aspect-[4/3] w-full object-cover" />
                      <div className="flex gap-2 p-2.5">
                        <button type="button" disabled={busy} onClick={() => { void decideId(card.id, true); setHelpId(null); setNotice(`${first} is let in`); }} className={`min-h-11 flex-1 rounded-xl bg-emerald-500 px-3 text-sm font-bold text-white hover:bg-emerald-400 disabled:opacity-40 ${FOCUS}`}>Let in</button>
                        <button type="button" disabled={busy} onClick={() => { void decideId(card.id, false); setHelpId(null); setNotice(`${first}'s card was refused`); }} className={`min-h-11 flex-1 rounded-xl bg-rose-600 px-3 text-sm font-bold text-white hover:bg-rose-500 disabled:opacity-40 ${FOCUS}`}>Refuse</button>
                      </div>
                    </div>
                  )}
                  {h.can.includes('card') && !card && <p className="text-sm text-slate-400">Loading their card…</p>}
                  {h.can.includes('resume') && <button type="button" disabled={busy || !open} onClick={() => void doFix(st.id, first, 'resume')} className={`${dPrimary} w-full`}>{st.status === 'LEFT' ? `Let ${first} continue (once they are connected)` : `Let ${first} continue`}</button>}
                  {h.can.includes('reinstate') && <button type="button" disabled={busy || !open} onClick={() => { if (!h.careful || confirm(`${first} ${reasonWords(st.end_reason)}. Let them back in anyway? It is recorded in their log.`)) void doFix(st.id, first, 'reinstate'); }} className={`${dPrimary} w-full`}>Let {first} back in</button>}
                  <p className="text-xs leading-snug text-slate-500">Everything you do here is written in {first}'s log.</p>
                </section>
              )}

              {h.tell && (
                <section aria-label="What to tell them" className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-400">{h.can.length ? 'Tell them' : 'Only they can fix this: tell them'}</h3>
                  <p className="rounded-xl bg-white/[0.05] p-3 text-sm leading-relaxed text-slate-200">{h.tell}</p>
                  <div className="flex gap-2">
                    <button type="button" className={`${dBtn} flex-1`} onClick={async () => { try { await navigator.clipboard.writeText(h.tell!); setNotice('Message copied'); } catch { /* the text is on screen */ } }}>Copy message</button>
                    <a className={`${dBtn} flex flex-1 items-center justify-center`} target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(h.tell)}`}>WhatsApp</a>
                  </div>
                </section>
              )}

              <section aria-label="What happened" className="space-y-1.5">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-400">What happened</h3>
                {helpLog === null ? <p className="text-sm text-slate-500">Loading…</p>
                  : helpLog.length === 0 ? <p className="text-sm text-slate-400">Nothing was recorded for {first}.</p>
                  : <ul className="divide-y divide-white/10 text-sm">{[...helpLog].slice(-6).reverse().map((v) => <li key={v.id} className="flex justify-between gap-3 py-2"><span>{cap(reasonWords(v.type))}</span><span className="shrink-0 text-slate-400 tabular-nums">{new Date(v.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></li>)}</ul>}
              </section>
            </div>
          </Sheet>
        );
      })()}
      {notice && <div role="status" className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex justify-center px-3 md:bottom-6"><p className="max-w-sm rounded-full bg-emerald-600 px-4 py-2.5 text-center text-sm font-semibold text-white shadow-xl">{notice}</p></div>}
      {saved && (
        <Sheet title={`${saved.name}: saved answers`} onClose={() => setSaved(null)}>
          <p className="mb-3 text-xs text-slate-400">What the student had typed{saved.at ? `, last saved ${new Date(saved.at).toLocaleTimeString()}` : ''}. Saved every few seconds, so the last few seconds may be missing. Files are not included.</p>
          {saved.rows.length === 0 ? <p className="text-sm text-slate-400">Nothing was saved.</p> : (
            <ol className="space-y-3 text-sm">{saved.rows.map((r, i) => <li key={i} className="rounded-xl bg-white/[0.04] p-3"><p className="font-semibold text-slate-200">{r.q}</p><p className="mt-1 whitespace-pre-wrap break-words text-slate-300">{r.a || '(empty)'}</p></li>)}</ol>
          )}
        </Sheet>
      )}
      {log && (
        <Sheet title={`${log.name}: what happened`} onClose={() => setLog(null)}>
          {log.rows.length === 0 ? <p className="text-sm text-slate-400">Nothing to report.</p> : (
            <ul className="divide-y divide-white/10 text-sm">{log.rows.map((v) => <li key={v.id} className="flex justify-between gap-3 py-2.5"><span>{why(v.type)}</span><span className="shrink-0 text-slate-400">{new Date(v.created_at).toLocaleTimeString()}</span></li>)}</ul>
          )}
        </Sheet>
      )}
    </div>
  );
}
