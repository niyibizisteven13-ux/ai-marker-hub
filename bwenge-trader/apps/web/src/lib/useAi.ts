import { readSaved, writeSaved } from './saved.js';
import { createTyper } from './typer.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { Frame, CheckedOrder, CheckedPlan, Leg } from '@bwenge/core';
import type { Drawing, Timeframe } from '@bwenge/engine';
import { asksView, explainApp, marksToDrawings, readApp, smallTalk, viewLine, type AppAct, type AppView } from '@bwenge/core';
import { isSymbolId, takeMarket } from '@bwenge/data';
import { asWall, loadAccess, openWall, peekAccess, type Wall } from './access.js';
import { reloadMarkets } from './markets.js';
import { mergeDrawings, parseDrawCommand } from './drawcmd.js';
export interface AiLayer { drawings: Drawing[]; plan: CheckedPlan | null }
export const EMPTY_LAYER: AiLayer = { drawings: [], plan: null };
export interface AiMessage { /** The AI wrote first, about something that was planned. */ first?: boolean; /** The small AI wrote it. `more`: they also have the main one. */ lite?: { more: boolean; /** Why the main one did not answer. */ why?: string }; /** The person pressed Stop: what was written so far. */ stopped?: boolean; /** Set on an answer that Auto mode asked for (a new signal appeared). */ auto?: boolean; /** Set on an answer that has just arrived, so the page can reveal it quickly instead of dropping it in. */ fresh?: boolean; role: 'user' | 'assistant'; text: string; /** Its number on the server, to say if it was good. */ run?: string; steps?: string[]; /** Plans and orders, each with the market it was made for. The chart may show another one by now. */ /** Orders of the AI's decision, for the demo account. */ decisions?: Array<{ symbol: string; legs: Leg[]; frame?: Frame }>; plans?: Array<CheckedPlan & { symbol: string }>; proposals?: Array<CheckedOrder & { symbol: string; reason: string }>; /** Alerts the agent asked the server to watch for (or why it could not). */ alerts?: Array<{ ok: boolean; id?: string; text: string; email?: string | null; warning?: string }>; unverified?: string[]; error?: boolean; credits?: number; link?: string; /** What to open to go on. */ wall?: Wall }
export interface Agent { verdict: 'buy' | 'sell' | 'wait'; headline: string; answer: string; signalId?: string; marketClosed?: boolean; credits?: number }
export interface Account { owner: boolean; email: string; credits: { plan: string; wallet: number; dayUsed: number; dayLimit: number | null } | null }
/** What the AI drew stays on the chart (per market, on this device) until it is cleared or replaced, and for at most a week. */
const LAYER_KEY = (symbol: string) => `bwenge.ailayer.v1.${symbol}`;
export function loadLayer(symbol: string, now = Date.now()): AiLayer {
  try { const j = JSON.parse(localStorage.getItem(LAYER_KEY(symbol)) ?? 'null'); if (j && now - Number(j.at) < 7 * 86_400_000 && Array.isArray(j.drawings)) return { drawings: j.drawings.slice(0, 40), plan: j.plan ?? null }; } catch { /* nothing saved */ }
  return EMPTY_LAYER;
}
export function saveLayer(symbol: string, l: AiLayer, now = Date.now()) { try { if (l.plan || l.drawings.length) localStorage.setItem(LAYER_KEY(symbol), JSON.stringify({ at: now, drawings: l.drawings, plan: l.plan })); else localStorage.removeItem(LAYER_KEY(symbol)); } catch { /* storage full or off */ } }
const H = { 'Content-Type': 'application/json', 'X-Requested-With': 'bwenge' };

/** The plans and orders in an answer, each with its own market. `asked` is the market the question was asked on. */
export function madeFor(j: { symbol?: string; plan?: CheckedPlan | null; proposal?: (CheckedOrder & { symbol?: string; reason: string }) | null; decision?: { symbol: string; legs: Leg[]; frame?: Frame } | null; parts?: unknown }, asked: string): Pick<AiMessage, 'plans' | 'proposals' | 'decisions'> {
  const all = (Array.isArray(j.parts) ? j.parts : [j]) as Array<typeof j>, plans = all.flatMap((p) => (p.plan ? [{ ...p.plan, symbol: p.symbol ?? asked }] : [])), proposals = all.flatMap((p) => (p.proposal ? [{ ...p.proposal, symbol: p.proposal.symbol ?? p.symbol ?? asked }] : [])), decisions = all.flatMap((p) => (p.decision?.legs?.length ? [p.decision] : []));
  return { ...(plans.length ? { plans } : {}), ...(proposals.length ? { proposals } : {}), ...(decisions.length ? { decisions } : {}) };
}
/** The AI analyst chat: asks the server (which holds the key and the engine's current view) and keeps the conversation. */
export function useAi(symbol: string = 'XAUUSD') {
  const [available, setAvailable] = useState<boolean | null>(() => (readSaved<boolean>('ai') === true ? true : null)); const [messages, setMessages] = useState<AiMessage[]>([]); const [busy, setBusy] = useState(false); const [liveSteps, setLiveSteps] = useState<string[]>([]); /** The answer as it is being written. */ const [liveText, setLiveText] = useState(''); const running = useRef<AbortController | null>(null); const [account, setAccount] = useState<Account | null>(null);
  const [layerStore, setLayerStore] = useState<{ sym: string; layer: AiLayer }>(() => ({ sym: symbol, layer: loadLayer(symbol) })); const layer = useMemo(() => (layerStore.sym === symbol ? layerStore.layer : loadLayer(symbol)), [layerStore, symbol]); const symNow = useRef(symbol); symNow.current = symbol; /** Drawings go to their own market, also when another one is on the chart by the time they arrive. */ const putLayer = useCallback((sym: string, l: AiLayer) => { saveLayer(sym, l); if (sym === symNow.current) setLayerStore({ sym, layer: l }); }, []); const setLayer = useCallback((l: AiLayer) => putLayer(symbol, l), [symbol, putLayer]); const [agentMode, setAgentModeState] = useState<boolean>(() => { try { return localStorage.getItem('bwenge.agentmode') !== '0'; } catch { return true; } }); const setAgentMode = (on: boolean) => { setAgentModeState(on); try { localStorage.setItem('bwenge.agentmode', on ? '1' : '0'); } catch { /* ignore */ } };
  const [agent, setAgent] = useState<Agent | null>(null); const [agentBusy, setAgentBusy] = useState(false); const [agentError, setAgentError] = useState<string | null>(null); const [agentLink, setAgentLink] = useState<string | null>(null);
  const refresh = useCallback(() => { fetch('/api/me').then((r) => (r.ok ? r.json() : null)).then((j) => setAccount(j)).catch(() => {}); }, []);
  const log = useRef<AiMessage[]>([]); log.current = messages; const layerRef = useRef(layer); layerRef.current = layer;
  /** The page tells the hook the price and timeframe (so drawing commands work at once) and how to change the view (when the agent asks). */
  const drawCtx = useRef<{ price: number | null; tf: Timeframe; barMs: number } | null>(null); const uiHandler = useRef<((ui: { symbol?: string; timeframe?: Timeframe }) => void) | null>(null);
  /** The page's hands: how a command is done, and what is on the screen. */
  const app = useRef<{ run: (acts: AppAct[], typed: boolean) => Promise<Array<{ ok: boolean; text: string }>>; view: () => AppView } | null>(null);
  useEffect(() => { fetch('/api/alerts/status').then((r) => r.json()).then((j) => { writeSaved('ai', !!j.ai); setAvailable(!!j.ai); }).catch(() => setAvailable(readSaved<boolean>('ai') === true)); refresh(); }, [refresh]);
  const heard = useRef(0); /** The AI wrote first, and nobody has seen it yet. */ const [news, setNews] = useState(0);
  // The conversation goes on where it stopped, after a reload and on another device.
  useEffect(() => { let on = true; fetch('/api/charts/chat').then((r) => (r.ok ? r.json() : null)).then((j) => { if (on && Number.isFinite(j?.at)) heard.current = j.at; if (on && Array.isArray(j?.turns) && j.turns.length) setMessages((m) => (m.length ? m : j.turns.filter((t: AiMessage) => (t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string').map((t: AiMessage) => ({ role: t.role, text: t.text, ...(t.first ? { first: true } : {}), unverified: [] })))); }).catch(() => {}); return () => { on = false; }; }, []);
  // The AI follows what was planned and may write first: looked for every half minute while the page is in front, and when it comes back.
  useEffect(() => {
    const look = () => { if (document.hidden || !heard.current) return; fetch(`/api/charts/chat?after=${heard.current}`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (!Number.isFinite(j?.at)) return; heard.current = j.at; const said: AiMessage[] = (Array.isArray(j.turns) ? j.turns : []).filter((t: { first?: boolean; text?: unknown }) => t.first && typeof t.text === 'string').map((t: { text: string }) => ({ role: 'assistant' as const, text: t.text, first: true, fresh: true, unverified: [] })); if (!said.length) return; setMessages((m) => [...m.map((x) => (x.fresh ? { ...x, fresh: false } : x)), ...said]); setNews((n) => n + said.length); }).catch(() => {}); };
    const t = setInterval(look, 30_000); document.addEventListener('visibilitychange', look); return () => { clearInterval(t); document.removeEventListener('visibilitychange', look); };
  }, []);
  /** `auto` is Auto mode asking on the person's behalf: it uses the agent whatever the chat mode, adds no question to the chat, and marks the answer as Auto's. */
  const ask = useCallback(async (question: string, opts?: { auto?: boolean; /** The same question again, for the main AI. */ main?: boolean }) => {
    const q = question.trim(); if (q.length < 2 || busy) return; const auto = !!opts?.auto, viaAgent = agentMode || auto;
    const said = log.current.filter((m) => !m.error), history = (opts?.main ? said.slice(0, -2) : said).slice(-40).map((m) => ({ role: m.role, text: m.text.slice(0, 6000) }));
    // Hello, thanks, okay: no market report, no steps, no credit.
    const prev = said.at(-1), hello = auto || opts?.main ? null : smallTalk(q, prev?.role === 'assistant' ? prev.text : ''); if (hello) { setMessages((m) => [...m.map((x) => (x.fresh ? { ...x, fresh: false } : x)), { role: 'user', text: q }, { role: 'assistant', fresh: true, text: hello, unverified: [] }]); return; }
    // A command for the app ("add RSI", "replay from January") is done here at once, and "where is the screener" is answered from the map of the app.
    const at = app.current; if (at && !auto && !opts?.main) {
      const v = asksView(q) ? viewLine(at.view(), isSymbolId) : '', tell = v ? `On your screen: ${v}.` : explainApp(q)?.replace(at.view().phone ? /^- Computer: .*\n/m : /^- Phone: .*(?:\n|$)/m, '').replace(/^- (?:Computer|Phone): (.*)$/m, (_, w: string) => `Where: ${w}.`) ?? null, cmd = tell ? null : readApp(q, takeMarket);
      if (tell || (cmd?.acts.length && !cmd.rest)) {
        setMessages((m) => [...m.map((x) => (x.fresh ? { ...x, fresh: false } : x)), { role: 'user', text: q }]); const did = tell ? null : await at.run(cmd!.acts, true);
        setMessages((m) => [...m, { role: 'assistant', fresh: true, text: tell ?? did!.map((d) => d.text).join(' '), ...(did?.some((d) => d.ok) ? { steps: ['Done at once'] } : {}), unverified: [] }]); return;
      }
    }
    // A plain drawing command ("draw a line at 48,000", "clear all drawings") is done here, at once, with no model and no credits.
    const ctx = drawCtx.current, cmd = ctx && !auto ? parseDrawCommand(q, ctx.price) : null;
    if (cmd && ctx) {
      if (cmd.kind === 'clear') setLayer(EMPTY_LAYER); else if (cmd.kind === 'add') setLayer({ drawings: mergeDrawings(layerRef.current.drawings, marksToDrawings(cmd.marks, ctx.price!, Date.now(), ctx.tf, ctx.barMs, Date.now().toString(36))), plan: layerRef.current.plan });
      setMessages((m) => [...m.map((x) => (x.fresh ? { ...x, fresh: false } : x)), { role: 'user', text: q }, { role: 'assistant', fresh: true, text: cmd.reply, steps: cmd.kind === 'refuse' ? undefined : ['Drew instantly'], unverified: [] }]); return;
    }
    setMessages((m) => [...m.map((x) => (x.fresh ? { ...x, fresh: false } : x)), ...(auto || opts?.main ? [] : [{ role: 'user' as const, text: q }])]); setBusy(true); setLiveSteps([]); setLiveText(''); const stopper = new AbortController(); running.current = stopper; const typer = createTyper(setLiveText); stopper.signal.addEventListener('abort', typer.stop);
    try {
      // The agent streams each step as it happens ("Read the market", "Read the technicals"...) so there is never a blank wait; the last line carries the answer.
      const r = await fetch(viaAgent ? '/api/ai/agent' : '/api/ai/chat', { method: 'POST', headers: { ...H, Accept: 'application/x-ndjson' }, signal: stopper.signal, body: JSON.stringify({ question: q, history, symbol, ...(app.current ? { view: app.current.view() } : {}), ...(opts?.main ? { main: true } : {}) }) });
      const j: any = await readReply(r, (s) => { typer.reset(); setLiveSteps((x) => [...x, s]); }, typer.add); const ok = j.__ok; if (ok) await typer.finish(); const shown = typer.text;
      setMessages((m) => [...m, ok ? { role: 'assistant', fresh: !shown, ...(auto ? { auto: true } : {}), text: j.answer, ...(typeof j.run === 'string' ? { run: j.run } : {}), ...(j.lite ? { lite: { more: !!j.lite.more, ...(typeof j.lite.why === 'string' ? { why: j.lite.why } : {}) } } : {}), unverified: j.unverified ?? [], credits: typeof j.credits === 'number' ? j.credits : undefined, steps: Array.isArray(j.steps) ? j.steps : undefined, ...madeFor(j, symbol), alerts: Array.isArray(j.alerts) ? j.alerts : undefined } : { role: 'assistant', text: j.error || 'The AI could not answer right now.', error: true, link: typeof j.upgradeUrl === 'string' ? j.upgradeUrl : undefined, wall: asWall(j.wall) }]); if (!ok && asWall(j.wall)) openWall(asWall(j.wall)!); void loadAccess(); if (ok && viaAgent) for (const p of (Array.isArray(j.parts) ? j.parts : [j]) as Array<{ symbol?: string; plan?: CheckedPlan | null; drawings?: Drawing[]; clearDrawings?: boolean }>) { const on = p.symbol ?? symbol, fresh = Array.isArray(p.drawings) ? p.drawings : []; if (!p.plan && !p.clearDrawings && !fresh.length) continue; const cur = on === symNow.current ? layerRef.current : loadLayer(on); putLayer(on, { drawings: mergeDrawings(p.clearDrawings ? [] : cur.drawings, fresh), plan: p.plan ?? (p.clearDrawings ? null : cur.plan) }); }
      if (ok && j.ui && uiHandler.current) uiHandler.current(j.ui);
      if (ok && Array.isArray(j.ui?.acts) && app.current) { const no = (await app.current.run(j.ui.acts, false)).filter((d) => !d.ok); if (no.length) setMessages((m) => [...m, { role: 'assistant', text: [...new Set(no.map((d) => d.text))].join(' '), unverified: [] }]); }
      if (ok && Array.isArray(j.alerts) && j.alerts.some((a: { ok?: boolean }) => a.ok) && typeof Notification !== 'undefined' && Notification.permission === 'default') void Notification.requestPermission().catch(() => {}); if (ok || j.__status === 402) refresh();
    } catch { const kept = typer.text.trim(); setMessages((m) => (stopper.signal.aborted ? (kept ? [...m, { role: 'assistant', text: kept, stopped: true }] : m) : [...m, { role: 'assistant', text: 'Could not reach the server.', error: true }])); if (stopper.signal.aborted) refresh(); } finally { typer.stop(); setLiveText(''); running.current = null; setBusy(false); }
  }, [busy, refresh, agentMode, symbol]);
  const stop = useCallback(() => running.current?.abort(), []); useEffect(() => () => running.current?.abort(), []);
  /** The instant call on the chart: take or skip the engine's signal, or say the market is closed. */
  const analyse = useCallback(async () => {
    if (agentBusy) return; setAgentBusy(true); setAgentError(null);
    try { const r = await fetch('/api/ai/analyse', { method: 'POST', headers: H, body: JSON.stringify({ symbol }) }); const j = await r.json().catch(() => ({})); void loadAccess(); if (r.ok) void reloadMarkets(); if (asWall(j.wall)) { openWall(asWall(j.wall)!); return; } if (r.ok) { setAgent({ verdict: j.verdict, headline: j.headline, answer: j.answer, signalId: j.signalId, marketClosed: j.marketClosed, credits: typeof j.credits === 'number' ? j.credits : undefined }); refresh(); } else { setAgentError(r.status === 402 ? 'Out of credits' : j.error || 'Could not analyse'); setAgentLink(r.status === 402 && typeof j.upgradeUrl === 'string' ? j.upgradeUrl : null); } }
    catch { setAgentError('Could not reach the server'); } finally { setAgentBusy(false); }
  }, [agentBusy, refresh, symbol]);
  return { agentLink, drawCtx, uiHandler, app, liveSteps, liveText, stop, layer, clearLayer: () => setLayer(EMPTY_LAYER), /** Puts drawings, and a plan if there is one, on the AI layer. */ drawOn: (add: Drawing[], plan: CheckedPlan | null) => setLayer({ drawings: mergeDrawings(layerRef.current.drawings, add), plan: plan ?? layerRef.current.plan }), agentMode, setAgentMode, agent, agentBusy, agentError, analyse, dismissAgent: () => setAgent(null), account, available, messages, busy, ask, news, seen: () => setNews(0), clear: () => { setMessages([]); void fetch('/api/charts/newchat', { method: 'POST', headers: H, body: '{}' }).catch(() => {}); } };
}

/** Reads a normal JSON answer, or a stream of lines (`{step}` as they happen, then `{final, status}`), and reports each step. */
export async function readReply(r: Response, onStep: (s: string) => void, onText?: (t: string) => void): Promise<Record<string, any>> {
  if (!(r.headers.get('content-type') ?? '').includes('ndjson') || !r.body) { const j = await r.json().catch(() => ({})); return { ...j, __ok: r.ok, __status: r.status }; }
  const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '', out: Record<string, any> | null = null;
  const line = (l: string) => { if (!l.trim()) return; try { const o = JSON.parse(l); if (typeof o.step === 'string') onStep(o.step); else if (typeof o.text === 'string') onText?.(o.text); else if (o.final) out = { ...o.final, __ok: o.status < 400, __status: o.status }; } catch { /* skip a bad line */ } };
  for (;;) { const { value, done } = await rd.read(); if (done) break; buf += dec.decode(value, { stream: true }); const parts = buf.split('\n'); buf = parts.pop() ?? ''; parts.forEach(line); }
  line(buf); return out ?? { error: 'The answer was cut off. Please try again.', __ok: false, __status: 502 };
}
