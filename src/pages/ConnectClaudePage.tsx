import { useEffect, useState, type ReactNode } from 'react';
import { authFetch } from '../utils/authFetch';

/**
 * Connect Bwenge to the AI you already pay for (Claude or ChatGPT).
 *  - With ?request=<id>: the consent step. The AI app sends the browser here; the signed-in user approves or denies.
 *  - Without it: setup, which exams the AI may mark, and the connected apps.
 * Marking runs on the lecturer's own AI plan. Bwenge keeps the records and the lecturer makes every final decision.
 */
const SAFE_BACK = /^(https:\/\/(claude\.ai|claude\.com|chatgpt\.com|chat\.openai\.com)\/|http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\/)/;

type Conn = { id: string; scope: string; createdAt: string; lastUsedAt: string | null };
type Exam = { examId: string; title: string; candidates: number; marked: number; externalAi?: boolean };

const PATHS: Record<string, ReactNode> = {
  link: <><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" /><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" /></>,
  check: <path d="M20 6L9 17l-5-5" />, x: <path d="M18 6L6 18M6 6l12 12" />, file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /></>,
  book: <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" /></>, edit: <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></>,
  shield: <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />, copy: <><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></>,
  zap: <path d="M13 2L3 14h9l-1 8 10-12h-9z" />, upload: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="M17 8l-5-5-5 5M12 3v12" /></>,
};
const Icon = ({ n, size = 20 }: { n: keyof typeof PATHS; size?: number }) => <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{PATHS[n]}</svg>;
const Mark = () => <svg aria-label="Makdive" role="img" width="34" height="34" viewBox="0 0 64 64" fill="none"><path d="M11 42V12L32 54 53 12v30" stroke="currentColor" strokeWidth="7" strokeLinejoin="miter" /></svg>;

const fmt = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const GLASS = 'border border-white/10 bg-white/[0.055] backdrop-blur-xl';
const SOLID = 'border border-white/[0.07] bg-[#0b0b0c]';
const TAP = 'min-h-[44px]';

const ALLOW: Record<string, Array<[keyof typeof PATHS, string]>> = {
  'assignments:read': [['file', 'See assignment counts']],
  'notebooks:use': [['book', 'Search your notebooks and cite them'], ['edit', 'Add sources and save notes']],
  'exams:mark': [['book', 'Read your marking schemes'], ['file', 'Read scripts, only for exams you switch on'], ['edit', 'Save marks as proposals']],
};
const DENY: Array<[keyof typeof PATHS, string]> = [['x', 'Confirm or release marks'], ['x', 'Change a marking scheme'], ['x', 'Get student names from Makdive']];

function Shell({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <main className="fixed inset-0 z-50 flex justify-center overflow-y-auto overflow-x-hidden overscroll-contain bg-black px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(2rem,env(safe-area-inset-top))] text-white antialiased">
      <div aria-hidden className="pointer-events-none absolute -top-40 right-[-8rem] h-[28rem] w-[28rem] rounded-full bg-white/[0.07] blur-3xl" />
      <div className={`relative my-auto w-full ${wide ? 'max-w-xl' : 'max-w-md'}`}>{children}</div>
    </main>
  );
}

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return <button type="button" aria-label="Copy address" onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1600); }); }} className={`${TAP} inline-flex shrink-0 items-center gap-2 rounded-xl border border-white/15 px-3.5 text-sm transition-colors hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white`}><Icon n={done ? 'check' : 'copy'} size={16} />{done ? 'Copied' : 'Copy'}</button>;
}

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className={`relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${on ? 'bg-white' : 'bg-white/15'}`}><span className={`absolute top-[2px] h-[27px] w-[27px] rounded-full shadow transition-all motion-reduce:transition-none ${on ? 'left-[22px] bg-black' : 'left-[2px] bg-white'}`} /></button>;
}

export default function ConnectClaudePage({ onBack }: { onBack: () => void }) {
  const requestId = new URLSearchParams(window.location.search).get('request') ?? '';
  const [info, setInfo] = useState<{ clientName: string; scopes: string[] } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [conns, setConns] = useState<Conn[] | null>(null);
  const [exams, setExams] = useState<Exam[] | null>(null);
  const [app, setApp] = useState<'claude' | 'chatgpt'>('claude');
  const url = `${window.location.origin}/mcp`;

  const loadConns = () => authFetch('/api/mcp-oauth/connections').then((r) => r.json()).then((j) => setConns(j.connections ?? [])).catch(() => setError('Could not load your connections.'));
  const loadExams = () => authFetch('/api/exams').then((r) => r.json()).then((j) => setExams(j.exams ?? [])).catch(() => setExams([]));
  const disconnect = async (id: string) => { const r = await authFetch(`/api/mcp-oauth/connections/${encodeURIComponent(id)}`, { method: 'DELETE' }); if (r.ok) void loadConns(); else setError('Could not disconnect. Try again.'); };
  const allow = async (examId: string, enabled: boolean) => {
    const r = await authFetch(`/api/exams/${encodeURIComponent(examId)}/external-ai`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled }) });
    if (r.ok) setExams((xs) => (xs ?? []).map((x) => (x.examId === examId ? { ...x, externalAi: enabled } : x))); else setError('Could not change this exam. Try again.');
  };

  useEffect(() => {
    if (!requestId) { void loadConns(); void loadExams(); return; }
    authFetch(`/api/mcp-oauth/request/${encodeURIComponent(requestId)}`)
      .then(async (r) => (r.ok ? setInfo(await r.json()) : setError((await r.json().catch(() => ({}))).message || 'This request has expired. Start again from your AI app.')))
      .catch(() => setError('Could not load the request. Check your connection and try again.'));
  }, [requestId]);

  const decide = async (approve: boolean) => {
    setBusy(true);
    try {
      const r = await authFetch(`/api/mcp-oauth/request/${encodeURIComponent(requestId)}/decision`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ approve }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || typeof j.redirectTo !== 'string' || !SAFE_BACK.test(j.redirectTo)) { setError(j.message || 'Could not complete the request. Start again from your AI app.'); setBusy(false); return; }
      window.location.assign(j.redirectTo);
    } catch { setError('Could not complete the request. Try again.'); setBusy(false); }
  };

  const head = (title: string, sub?: string) => (
    <header className="mb-7 flex items-start gap-4"><span className="mt-1 text-white"><Mark /></span><div><h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em]">{title}</h1>{sub && <p className="mt-1 text-[15px] text-neutral-400">{sub}</p>}</div></header>
  );
  const back = <button type="button" onClick={onBack} className={`${TAP} mt-8 rounded-xl border border-white/15 px-5 text-sm hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white`}>Back</button>;

  // ── Consent ──
  if (requestId) {
    if (error) return <Shell>{head('Connect')}<p role="alert" className={`${SOLID} rounded-2xl p-4 text-sm text-neutral-300`}>{error}</p>{back}</Shell>;
    if (!info) return <Shell><p className="pt-24 text-center text-sm text-neutral-500" role="status">Loading</p></Shell>;
    const allowed = [...new Set(info.scopes)].flatMap((s) => ALLOW[s] ?? []);
    return (
      <Shell>
        {head(`Connect ${info.clientName}`, 'to your account')}
        <section className={`${GLASS} rounded-3xl p-5`} aria-label="What it can do">
          <p className="mb-3 text-xs font-medium uppercase tracking-[0.12em] text-neutral-500">It can</p>
          <ul className="space-y-3">{allowed.map(([i, t]) => <li key={t} className="flex items-center gap-3 text-[15px]"><span className="text-white"><Icon n={i} /></span>{t}</li>)}</ul>
          {info.scopes.includes('exams:mark') && <>
            <div className="my-5 h-px bg-white/10" />
            <p className="mb-3 text-xs font-medium uppercase tracking-[0.12em] text-neutral-500">It cannot</p>
            <ul className="space-y-3 text-neutral-400">{DENY.map(([i, t]) => <li key={t} className="flex items-center gap-3 text-[15px]"><Icon n={i} />{t}</li>)}</ul>
          </>}
        </section>
        {(info.scopes.includes('exams:mark') || info.scopes.includes('notebooks:use')) && <p className="mt-4 flex gap-3 rounded-2xl border border-white/10 p-4 text-[13px] leading-5 text-neutral-400"><span className="mt-0.5 shrink-0 text-white"><Icon n="shield" size={18} /></span>What you ask, and the passages or answers it needs, go to your AI provider under your own plan. Check that your school allows it.</p>}
        <div className="mt-6 grid grid-cols-2 gap-3">
          <button type="button" disabled={busy} onClick={() => decide(false)} className={`${TAP} rounded-2xl border border-white/15 text-[15px] font-medium hover:bg-white/10 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white`}>Deny</button>
          <button type="button" disabled={busy} onClick={() => decide(true)} className={`${TAP} rounded-2xl bg-white text-[15px] font-semibold text-black hover:bg-neutral-200 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white`}>Allow</button>
        </div>
      </Shell>
    );
  }

  // ── Setup ──
  const steps: Record<'claude' | 'chatgpt', string[]> = {
    claude: ['Settings, then Connectors', 'Add custom connector', 'Paste the address, sign in, Allow'],
    chatgpt: ['Settings, then Connectors (developer mode if asked)', 'Create a connector, choose OAuth', 'Paste the address, sign in, Allow'],
  };
  return (
    <Shell wide>
      {head('Mark with your AI', 'Your plan does the thinking. Makdive keeps the record.')}
      {error && <p role="alert" className={`${SOLID} mb-4 rounded-2xl p-4 text-sm text-neutral-300`}>{error}</p>}

      <section className={`${GLASS} rounded-3xl p-5`} aria-labelledby="s1">
        <h2 id="s1" className="flex items-center gap-3 text-[17px] font-semibold tracking-[-0.02em]"><span className="grid h-7 w-7 place-items-center rounded-full bg-white text-[13px] font-bold text-black">1</span>Connect</h2>
        <div className="mt-4 flex items-center gap-2 rounded-2xl border border-white/10 bg-black/40 p-1.5 pl-4"><Icon n="link" size={18} /><code className="min-w-0 flex-1 truncate text-sm text-neutral-200">{url}</code><Copy text={url} /></div>
        <div role="tablist" aria-label="AI app" className="mt-4 grid grid-cols-2 rounded-xl bg-white/[0.06] p-1">
          {(['claude', 'chatgpt'] as const).map((a) => <button key={a} role="tab" aria-selected={app === a} type="button" onClick={() => setApp(a)} className={`${TAP} rounded-lg text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-white ${app === a ? 'bg-white text-black' : 'text-neutral-400 hover:text-white'}`}>{a === 'claude' ? 'Claude' : 'ChatGPT'}</button>)}
        </div>
        <ol className="mt-4 space-y-2.5 text-[15px] text-neutral-300">{steps[app].map((t, i) => <li key={t} className="flex gap-3"><span className="w-4 shrink-0 text-neutral-500">{i + 1}</span>{t}</li>)}</ol>
      </section>

      <section className={`${SOLID} mt-4 rounded-3xl p-5`} aria-labelledby="s2">
        <h2 id="s2" className="flex items-center gap-3 text-[17px] font-semibold tracking-[-0.02em]"><span className="grid h-7 w-7 place-items-center rounded-full bg-white text-[13px] font-bold text-black">2</span>Choose exams</h2>
        <p className="mt-1 text-[13px] text-neutral-500">Off by default. Makdive never sends names.</p>
        {exams && !exams.length && <p className="mt-4 text-sm text-neutral-400">No exams yet.</p>}
        <ul className="mt-2 divide-y divide-white/[0.07]">
          {(exams ?? []).map((x) => (
            <li key={x.examId} className="flex items-center gap-4 py-3.5">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/[0.06]"><Icon n="file" /></span>
              <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-medium">{x.title}</span><span className="text-[13px] text-neutral-500">{x.candidates} scripts · {x.marked} marked</span></span>
              <Switch on={!!x.externalAi} onChange={(v) => void allow(x.examId, v)} label={`Allow your AI to mark ${x.title}`} />
            </li>
          ))}
        </ul>
      </section>

      <section className={`${SOLID} mt-4 rounded-3xl p-5`} aria-labelledby="s3">
        <h2 id="s3" className="flex items-center gap-3 text-[17px] font-semibold tracking-[-0.02em]"><span className="grid h-7 w-7 place-items-center rounded-full bg-white text-[13px] font-bold text-black"><Icon n="zap" size={14} /></span>Connected</h2>
        {conns && !conns.length && <p className="mt-3 text-sm text-neutral-400">Nothing connected yet.</p>}
        <ul className="mt-2 divide-y divide-white/[0.07]">
          {(conns ?? []).map((c) => (
            <li key={c.id} className="flex items-center gap-4 py-3.5">
              <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">{c.scope.includes('exams:mark') ? 'Marks exams you allow' : 'Read only'}</span><span className="text-[13px] text-neutral-500">{fmt(c.createdAt)}{c.lastUsedAt ? ` · used ${fmt(c.lastUsedAt)}` : ' · not used yet'}</span></span>
              <button type="button" onClick={() => disconnect(c.id)} className={`${TAP} rounded-xl border border-white/15 px-4 text-sm hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white`}>Disconnect</button>
            </li>
          ))}
        </ul>
      </section>
      {back}
    </Shell>
  );
}
