import { useEffect, useRef, useState } from 'react';

/**
 * (Live video) When the lecturer's room is in Live mode and the student has agreed, the lecturer's browser asks to watch and this
 * page answers with a small video stream (WebRTC, sent straight to the lecturer's browser, not through our servers).
 * The microphone is only switched on while the lecturer chooses to listen to this student.
 *
 * Runs on the student's test or hand-in page, only inside MySEB. Every few seconds it tells the lecturer's live room which
 * question the student is on. If the lecturer asked for camera pictures, it first shows a plain notice and waits for the
 * student to agree; then it sends one small picture (about 5 KB) every 10 seconds. Pictures are not recorded or saved.
 */
const inMySeb = () => typeof navigator !== 'undefined' && (/MySEB\//.test(navigator.userAgent) || document.documentElement.dataset.myseb === '1');
import { cameraErrorMessage } from '../utils/cameraErrors';
import { isBusyCameraError, openCamera } from '../utils/openCamera';
import { AUDIO_CONSTRAINTS, AUDIO_MAX_BITRATE, captureFor, clampQuality, qualityParams, type Quality } from '../utils/liveQuality';
/** The browser guard owns the camera in strict browser mode (it needs it for the face check). The live reporter shares it and never stops it. */
const guardCamera = (): MediaStream | null => { const s = (window as unknown as { __mysebCam?: MediaStream }).__mysebCam; return s && s.getVideoTracks()[0]?.readyState === 'live' ? s : null; };
const haltStream = (s: MediaStream | null | undefined) => { if (s && s !== guardCamera()) s.getTracks().forEach((t) => t.stop()); };
/** A slow or metered connection (2G / 3G / data saver): send fewer and smaller pictures. */
const slowNetwork = () => { const c = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } }).connection; return !!c && (!!c.saveData || /(^|-)2g$|3g/.test(c.effectiveType ?? '')); };
type Cam = 'off' | 'ask' | 'on' | 'denied' | 'busy';   // busy: another app is using the camera; MySEB keeps trying
type Screen = 'off' | 'ask' | 'on' | 'denied' | 'partial';   // partial: they shared a window or tab, not the whole screen
type Source = 'camera' | 'screen' | 'both';

/** The question the student is looking at, read from the page: the last question heading that has reached the middle of the screen. */
function currentQuestion(total?: number): { index: number | null; total: number | null; label: string } | null {
  const labels = [...document.querySelectorAll<HTMLElement>('[id$="-label"]')];
  if (!labels.length) return null;
  const line = window.innerHeight * 0.6;
  let at = 0;
  labels.forEach((el, i) => { if (el.getBoundingClientRect().top <= line) at = i; });
  const text = (labels[at].textContent ?? '').replace(/\s+/g, ' ').trim();
  const n = /^(\d+)\.\s*/.exec(text);
  return { index: n ? Number(n[1]) : at + 1, total: total ?? (labels.length > 1 ? labels.length : null), label: text.replace(/^\d+\.\s*/, '').replace(/\*\s*\(required\)$/, '').slice(0, 120) };
}

import MySebScreenSetup from './MySebScreenSetup';
import MySebWebGuard from './MySebWebGuard';
type ReporterProps = { kind: 'form' | 'task'; refId: string; total?: number; status?: () => string | null };
/** The browser guard (for tests opened to browsers) and the live reporter share one mount point: both pages that need MySEB already render this. */
export default function MySebLiveReporter(props: ReporterProps) { return (<><MySebWebGuard /><LiveReporter key={props.kind + ':' + props.refId} {...props} /></>); }

function LiveReporter({ kind, refId, total, status }: ReporterProps) {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((n) => n + 1); window.addEventListener('myseb-web-active', f); return () => window.removeEventListener('myseb-web-active', f); }, []);
  const [policyKnown, setPolicyKnown] = useState(false);
  const [faces, setFaces] = useState(false);
  const [liveVideo, setLiveVideo] = useState(false);
  const [sound, setSound] = useState(false);
  const [listening, setListening] = useState(false);   // the lecturer is listening to this student right now
  const liveRef = useRef(false);
  const soundRef = useRef(false);
  const haveAudio = useRef(false);
  const pcs = useRef(new Map<string, RTCPeerConnection>());
  const [cam, setCam] = useState<Cam>('off');
  const [camWhy, setCamWhy] = useState('');
  const camRef = useRef<Cam>('off');
  const [source, setSource] = useState<Source>('camera');
  const [screen, setScreen] = useState<Screen>('off');
  const screenRef = useRef<Screen>('off');
  const [confirmed, setConfirmed] = useState(false);
  const [screenMessage, setScreenMessage] = useState('Choose Entire screen in the browser window, then select Share.');
  const captureEpoch = useRef(0);
  const lastScreenStop = useRef(0);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement>(null);
  const lastScreen = useRef(0);
  // Pictures are sent only while a lecturer is looking at this student (the server says so in its answers), and the report rhythm
  // slows down in a very big room. Everyone else sends only a few words of status.
  const picturesRef = useRef(false);
  const everyRef = useRef(5);
  const facesRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastFrame = useRef(0);
  const closeAllRef = useRef<() => void>(() => undefined);
  const statusRef = useRef(status);
  statusRef.current = status;   // the page's own wording (e.g. "2 files attached") without restarting the timer on every render
  const live = inMySeb();
  screenRef.current = screen;
  const needCamera = faces && source !== 'screen';
  const needScreen = faces && source !== 'camera';
  camRef.current = cam; facesRef.current = faces; liveRef.current = liveVideo; soundRef.current = sound;

  useEffect(() => {
    if (!live || !refId) return;
    let stopped = false, misses = 0;
    const url = `/api/myseb/live/${kind}/${encodeURIComponent(refId)}`;
    const closeAll = () => { pcs.current.forEach((pc) => pc.close()); pcs.current.clear(); };
    closeAllRef.current = closeAll;
    const frame = (): string | undefined => {
      const v = videoRef.current;
      if (!picturesRef.current || !v || camRef.current !== 'on' || !facesRef.current || !v.videoWidth || Date.now() - lastFrame.current < (slowNetwork() ? 19500 : 9500)) return undefined;
      const c = document.createElement('canvas'); c.width = 160; c.height = 120;
      const ctx = c.getContext('2d'); if (!ctx) return undefined;
      const r = Math.max(160 / v.videoWidth, 120 / v.videoHeight);   // fill the picture, cropping the edges
      ctx.drawImage(v, (160 - v.videoWidth * r) / 2, (120 - v.videoHeight * r) / 2, v.videoWidth * r, v.videoHeight * r);
      lastFrame.current = Date.now();
      return c.toDataURL('image/jpeg', slowNetwork() ? 0.3 : 0.45);
    };
    const screenFrame = (): string | undefined => {
      const v = screenVideoRef.current;
      if (!picturesRef.current || !v || screenRef.current !== 'on' || !v.videoWidth || Date.now() - lastScreen.current < 4500) return undefined;
      const c = document.createElement('canvas'); c.width = 400; c.height = 225;
      const ctx = c.getContext('2d'); if (!ctx) return undefined;
      ctx.drawImage(v, 0, 0, 400, 225);
      lastScreen.current = Date.now();
      return c.toDataURL('image/jpeg', 0.5);
    };
    const stopCamera = () => { closeAll(); haltStream(streamRef.current); streamRef.current = null; haveAudio.current = false; setCam('off'); };
    const stopScreen = () => { captureEpoch.current++; setConfirmed(false); closeAll(); screenStreamRef.current?.getTracks().forEach((t) => t.stop()); screenStreamRef.current = null; setScreenMessage('Choose Entire screen in the browser window, then select Share.'); setScreen('off'); };
    const send = async () => {
      if (stopped) return;
      try {
        const q = currentQuestion(total);
        const note = statusRef.current?.();
        const res = await fetch(url, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', keepalive: true,
          body: JSON.stringify({ question: note ? { index: null, total: null, label: note } : q, camera: camRef.current, frame: frame(), screen: screenFrame(), screenState: screenRef.current, screenStoppedAt: lastScreenStop.current }),
        });
        if (res.status === 204 || res.status === 403 || res.status === 404) { if (!stopped) setPolicyKnown(true); if (++misses >= 3) stopped = true; return; }   // not a MySEB test, or not allowed: stop quietly
        misses = 0;
        const b = await res.json().catch(() => ({}));
        if (stopped) return;
        if (typeof b.faces === 'boolean') {
          setPolicyKnown(true);
          // A phone's in-app browser cannot share its screen: it shows its camera instead, and that is never counted against the student.
          const canShare = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia;
          if (b.pictures === true && !picturesRef.current) { lastFrame.current = 0; lastScreen.current = 0; }   // someone just started looking: send a picture at once
          picturesRef.current = b.pictures === true;
          if (typeof b.every === 'number') everyRef.current = Math.max(3, Math.min(30, b.every));
          const src: Source = (b.source === 'screen' || b.source === 'both') && canShare ? b.source : 'camera';
          setFaces(b.faces); setLiveVideo(!!b.live); setSound(!!b.sound); setSource(src);
          const wantCam = b.faces && src !== 'screen', wantScreen = b.faces && src !== 'camera';
          if (wantCam && camRef.current === 'off') setCam('ask');
          else if (wantCam && camRef.current === 'on' && b.sound && !haveAudio.current && !guardCamera()) setCam('ask');   // the lecturer added sound after the student agreed to video: ask again
          if (wantScreen && screenRef.current === 'off') setScreen('ask');
          if (!wantCam && camRef.current !== 'off') stopCamera();
          if (!wantScreen && screenRef.current !== 'off') stopScreen();
        }
      } catch { /* the heartbeat and the guard deal with real connection problems */ }
    };
    void send();
    let t = 0;
    const tick = () => { t = window.setTimeout(async () => { await send(); if (!stopped) tick(); }, everyRef.current * (slowNetwork() ? 2 : 1) * 1000); };
    tick();
    return () => { stopped = true; captureEpoch.current++; window.clearTimeout(t); closeAll(); haltStream(streamRef.current); streamRef.current = null; screenStreamRef.current?.getTracks().forEach((x) => x.stop()); screenStreamRef.current = null; };
  }, [live, kind, refId, total]);

  // Live video: answer the lecturer's "watch" with a small stream.
  useEffect(() => {
    if (!live || !refId || !liveVideo || !(needCamera || needScreen) || (needCamera && cam !== 'on') || (needScreen && screen !== 'on')) return;
    let stopped = false;
    const ac = new AbortController();
    const base = `/api/myseb/live/${kind}/${encodeURIComponent(refId)}`;
    const send = (msg: Record<string, unknown>) => fetch(`${base}/signal`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ msg }) }).catch(() => undefined);
    let ice: RTCIceServer[] | null = null;
    const iceServers = async () => { if (!ice) { try { ice = (await (await fetch(`${base}/ice`, { credentials: 'same-origin' })).json()).iceServers ?? []; } catch { ice = []; } } return ice!; };
    const close = (viewer: string) => { pcs.current.get(viewer)?.close(); pcs.current.delete(viewer); quality.delete(viewer); refreshCapture(); };
    // Two sizes per viewer: the grid gets a small, light picture; the lecturer who zooms in on this student gets full size.
    // The student captures at full size once; each lecturer tab is sent a scaled-down copy unless it asked for HD.
    const quality = new Map<string, Quality>();
    // The phone captures small (cheap for the student) and big only while a lecturer is zoomed in on this student.
    const refreshCapture = () => {
      const c = captureFor([...quality.values()].includes('high'));
      streamRef.current?.getVideoTracks()[0]?.applyConstraints(c.camera).catch(() => undefined);
      screenStreamRef.current?.getVideoTracks()[0]?.applyConstraints(c.screen).catch(() => undefined);
    };
    const applyQuality = (pc: RTCPeerConnection, viewer: string) => {
      const level = quality.get(viewer) ?? 'low';
      for (const snd of pc.getSenders()) {
        if (!snd.track) continue;
        const p = snd.getParameters();
        if (!p.encodings?.length) p.encodings = [{}];
        if (snd.track.kind === 'audio') {
          p.encodings[0] = { ...p.encodings[0], maxBitrate: AUDIO_MAX_BITRATE, priority: 'high', networkPriority: 'high' } as RTCRtpEncodingParameters;   // a voice is small and matters most when the connection is weak
        } else {
          const isScreen = !!screenStreamRef.current && screenStreamRef.current.getVideoTracks().includes(snd.track);
          if ('contentHint' in snd.track) snd.track.contentHint = isScreen ? 'detail' : 'motion';      // text stays sharp; a face keeps moving smoothly
          p.encodings[0] = { ...p.encodings[0], ...qualityParams(level, isScreen) };      // tiny when the lecturer has hundreds of students live
        }
        snd.setParameters(p).catch(() => undefined);
      }
    };

    const handle = async (m: any) => {
      const viewer = String(m.viewer || 'v');
      if (m.type === 'watch') {
        const stream = needCamera ? streamRef.current : null;
        const shared = needScreen ? screenStreamRef.current : null;
        if (!stream && !shared) return;
        close(viewer);
        if (pcs.current.size >= 2) return;                                 // at most two lecturer tabs watching one student
        const pc = new RTCPeerConnection({ iceServers: await iceServers() });
        pcs.current.set(viewer, pc);
        stream?.getTracks().forEach((t) => pc.addTrack(t, stream));
        shared?.getTracks().forEach((t) => pc.addTrack(t, shared));
        pc.onicecandidate = (e) => { if (e.candidate) void send({ type: 'ice', viewer, candidate: e.candidate.toJSON() }); };
        pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' || pc.connectionState === 'closed') close(viewer); };
        await pc.setLocalDescription(await pc.createOffer());
        applyQuality(pc, viewer);
        await send({ type: 'offer', viewer, sdp: pc.localDescription?.sdp, ...(shared ? { screenStream: shared.id } : {}) });
      } else if (m.type === 'answer') {
        const pc = pcs.current.get(viewer); if (pc && pc.signalingState === 'have-local-offer') { await pc.setRemoteDescription({ type: 'answer', sdp: m.sdp }); applyQuality(pc, viewer); }
      } else if (m.type === 'ice') {
        const pc = pcs.current.get(viewer); if (pc && m.candidate) await pc.addIceCandidate(m.candidate).catch(() => undefined);
      } else if (m.type === 'quality') {
        quality.set(viewer, clampQuality(m.level));
        const pc = pcs.current.get(viewer); if (pc) applyQuality(pc, viewer);
        refreshCapture();
      } else if (m.type === 'unwatch') {
        close(viewer);
      } else if (m.type === 'listen') {
        streamRef.current?.getAudioTracks().forEach((t) => { t.enabled = m.on === true; });
        setListening(m.on === true && (streamRef.current?.getAudioTracks().length ?? 0) > 0);
      }
    };
    (async () => {
      let after = 0;
      while (!stopped) {
        try {
          const res = await fetch(`${base}/signal?after=${after}`, { credentials: 'same-origin', signal: ac.signal });
          if (res.status === 204) { await new Promise((r) => setTimeout(r, 1000)); continue; }
          if (res.status === 503) { await new Promise((r) => setTimeout(r, 10_000)); continue; }   // the server is busy: come back later, do not pile on
          const b = await res.json(); after = b.next ?? after;
          for (const m of b.msgs ?? []) await handle(m).catch(() => undefined);
        } catch { if (stopped) return; await new Promise((r) => setTimeout(r, 2000)); }
      }
    })();
    return () => { stopped = true; ac.abort(); pcs.current.forEach((pc) => pc.close()); pcs.current.clear(); streamRef.current?.getAudioTracks().forEach((t) => { t.enabled = false; }); setListening(false); };
  }, [live, kind, refId, liveVideo, cam, screen, needCamera, needScreen]);

  const openingRef = useRef(false);
  const turnOnCamera = async (auto = false) => {
    if (openingRef.current) return;
    openingRef.current = true;
    try {
      const wantAudio = soundRef.current && liveRef.current;
      closeAllRef.current();                                   // peers hold the old tracks: the lecturer's room reconnects on its own
      haltStream(streamRef.current);
      // Another app may be using the camera: this tries simpler settings and each camera on the phone, then once more after a moment.
      const s = guardCamera() ?? await openCamera({ video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 12 } }, audio: wantAudio ? AUDIO_CONSTRAINTS : false, rounds: auto ? 1 : 2 });
      s.getAudioTracks().forEach((t) => { t.enabled = false; });   // silent until the lecturer chooses to listen to this student
      haveAudio.current = s.getAudioTracks().length > 0;
      streamRef.current = s;
      if (videoRef.current) { videoRef.current.srcObject = s; await videoRef.current.play().catch(() => undefined); }
      // Another app took the camera (a call came in, the camera app opened): say so, and keep trying by itself until it is free again.
      s.getVideoTracks()[0]?.addEventListener('ended', () => { setCamWhy(cameraErrorMessage({ name: 'NotReadableError' })); setCam('busy'); });
      setCam('on');
    } catch (e) { setCamWhy(cameraErrorMessage(e)); setCam(isBusyCameraError(e) ? 'busy' : 'denied'); }
    finally { openingRef.current = false; }
  };
  const turnOnRef = useRef(turnOnCamera); turnOnRef.current = turnOnCamera;
  // The camera is busy: try again every few seconds while the page is in front, and at once when the student comes back to it.
  useEffect(() => {
    if (!live || !needCamera || cam !== 'busy') return;
    let tries = 0;
    const go = () => { if (document.hidden || tries >= 20) return; tries++; void turnOnRef.current(true); };
    const t = window.setInterval(go, 4000);
    const vis = () => { if (!document.hidden) go(); };
    document.addEventListener('visibilitychange', vis);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [live, needCamera, cam]);
  /** The whole screen, never a window or a tab: the lecturer must see what the student sees. */
  const turnOnScreen = async () => {
    const epoch = ++captureEpoch.current;
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'monitor', frameRate: { ideal: 5, max: 8 }, width: { ideal: 1920, max: 1920 } } as MediaTrackConstraints, audio: false });
      if (epoch !== captureEpoch.current) { s.getTracks().forEach(t => t.stop()); return; }
      const track = s.getVideoTracks()[0];
      if (track && 'contentHint' in track) track.contentHint = 'detail';   // text on a screen: keep it sharp rather than smooth
      const surface = (track?.getSettings() as { displaySurface?: string } | undefined)?.displaySurface;
      if (!track || surface !== 'monitor') {
        s.getTracks().forEach(t => t.stop());
        setScreenMessage(surface ? 'You selected a tab or window. Choose Entire screen to continue.' : 'This browser could not verify the shared screen. Try a supported desktop browser or contact your lecturer.');
        setScreen('partial');
        return;
      }
      closeAllRef.current();
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = s;
      if (screenVideoRef.current) { screenVideoRef.current.srcObject = s; void screenVideoRef.current.play().catch(() => undefined); }
      track.addEventListener('ended', () => {
        if (screenStreamRef.current !== s) return;
        lastScreenStop.current = Date.now();
        setConfirmed(false);
        setScreenMessage('Sharing stopped. Reconnect your entire screen to continue.');
        setScreen('denied');
      }, { once: true });
      setScreen('on');
    } catch {
      if (epoch !== captureEpoch.current) return;
      setScreenMessage('Screen sharing was cancelled or blocked. Choose Entire screen to continue.');
      setScreen('denied');
    }
  };
  const startSharing = async () => {
    if (needScreen && screenRef.current !== 'on') {
      await turnOnScreen();
      if (screenStreamRef.current?.getVideoTracks()[0]?.readyState !== 'live') return;
    }   // the screen first: the browser wants this to come straight from the click
    if (needCamera && camRef.current !== 'on') await turnOnCamera();
  };

  if (!live) return null;
  return (
    <>
      <video ref={videoRef} muted playsInline autoPlay aria-hidden="true" style={{ position: 'fixed', width: 2, height: 2, opacity: 0, pointerEvents: 'none', bottom: 0, left: 0 }} />
      <video ref={screenVideoRef} muted playsInline autoPlay aria-hidden="true" style={{ position: 'fixed', width: 2, height: 2, opacity: 0, pointerEvents: 'none', bottom: 0, left: 8 }} />
      {screen === 'on' && (
        <div role="status" className="fixed left-3 top-3 z-[80] flex items-center gap-2 rounded-full bg-slate-900/90 px-3.5 py-1.5 text-xs font-bold text-white shadow-lg">
          <span className="h-2 w-2 rounded-full bg-rose-500" />Your screen is shared with your lecturer
        </div>
      )}
      {(!policyKnown || (needScreen && (!confirmed || screen !== 'on'))) && (
        <MySebScreenSetup checking={!policyKnown} message={screenMessage} verified={screen === 'on'}
          capture={startSharing} sharingCamera={needCamera} sharingSound={needCamera && sound}
          resume={() => { if (screenStreamRef.current?.getVideoTracks()[0]?.readyState === 'live') setConfirmed(true); }} />
      )}
      {needCamera && cam === 'ask' && (!needScreen || confirmed) && (
        <div role="dialog" aria-label="Camera notice" className="fixed inset-x-3 bottom-3 z-[80] mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-2xl">
          <p className="text-sm font-bold text-slate-900">Share your camera with your lecturer</p>
          <p className="mt-1 text-[13px] leading-relaxed text-slate-600">
            {liveVideo ? 'Your lecturer can watch your camera live.' : 'Your lecturer can see a small camera picture every 10 seconds.'}
            {sound && liveVideo && ' You will see a notice when your lecturer listens.'}
          </p>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => void turnOnCamera()} className="min-h-11 flex-1 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white">Turn on my camera</button>
          </div>
        </div>
      )}
      {listening && (
        <div role="status" className="fixed right-3 top-3 z-[80] flex items-center gap-2 rounded-full bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-lg">
          <span className="h-2 w-2 animate-pulse rounded-full bg-white" />Your lecturer is listening
        </div>
      )}
      {needCamera && (cam === 'denied' || cam === 'busy') && (
        <div role="alert" className="fixed inset-x-3 bottom-3 z-[80] mx-auto max-w-md rounded-2xl border border-amber-300 bg-amber-50 p-3 text-[13px] text-amber-900 shadow-lg">
          {camWhy || 'The camera is off or blocked.'} Your lecturer can see that.{cam === 'busy' && ' MySEB keeps trying and will turn your camera on by itself.'}
          <button type="button" onClick={() => void turnOnCamera()} className="ml-2 font-semibold underline">Try again</button>
        </div>
      )}
    </>
  );
}
