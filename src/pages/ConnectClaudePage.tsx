import { useEffect, useState } from 'react';
import { authFetch } from '../utils/authFetch';

/**
 * Connect Bwenge to the AI you already pay for (Claude or ChatGPT).
 *  - With ?request=<id>: the consent step. The AI app sends the browser here; the signed-in user approves or denies.
 *  - Without it: setup steps, the connection address, which exams the AI may mark, and the connected apps.
 * Marking runs on the lecturer's own AI plan. Bwenge keeps the records and the lecturer makes every final decision.
 */
const SAFE_BACK = /^(https:\/\/(claude\.ai|claude\.com|chatgpt\.com|chat\.openai\.com)\/|http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\/)/;

type Conn = { id: string; scope: string; createdAt: string; lastUsedAt: string | null };
type Exam = { examId: string; title: string; candidates: number; marked: number; externalAi?: boolean };

const SCOPE_TEXT: Record<string, string[]> = {
  'assignments:read': ['Read your assignments: titles, due dates, and counts of hand-ins and marks. No student names or answers.'],
  'exams:mark': [
    'Read the marking scheme of your exams.',
    'Read the scripts of an exam only after you switch that exam on here. Scripts are identified by registration number. Names and file names are never sent.',
    'Save proposed marks with a reason for each question.',
    'It cannot confirm, change or release marks, change a marking scheme, or see exams you have not switched on. You decide in Bwenge.',
  ],
};

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return <button type="button" onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }} className="rounded-lg border border-white/15 px-3 py-1.5 text-xs hover:bg-white/5">{done ? 'Copied' : 'Copy'}</button>;
}

export default function ConnectClaudePage({ onBack }: { onBack: () => void }) {
  const requestId = new URLSearchParams(window.location.search).get('request') ?? '';
  const [info, setInfo] = useState<{ clientName: string; scopes: string[] } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [conns, setConns] = useState<Conn[] | null>(null);
  const [exams, setExams] = useState<Exam[] | null>(null);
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

  const shell = (children: React.ReactNode, wide = false) => (
    <main className="flex min-h-[100dvh] justify-center bg-[var(--app-sunken)] p-6 text-white">
      <div className={`w-full ${wide ? 'max-w-2xl' : 'max-w-md'} self-start rounded-2xl border border-white/10 bg-white/5 p-6`}>{children}</div>
    </main>
  );
  const back = <button type="button" onClick={onBack} className="mt-6 rounded-xl border border-white/10 px-4 py-2 text-sm hover:bg-white/5">Back to Bwenge</button>;

  if (requestId) {
    if (error) return shell(<><h1 className="text-xl font-semibold">Connect to Bwenge</h1><p role="alert" className="mt-4 text-sm text-red-300">{error}</p>{back}</>);
    if (!info) return shell(<p className="text-sm text-neutral-400">Loading…</p>);
    const lines = info.scopes.flatMap((s) => SCOPE_TEXT[s] ?? []);
    return shell(<>
      <h1 className="text-xl font-semibold">Connect {info.clientName} to Bwenge</h1>
      <p className="mt-3 text-sm leading-6 text-neutral-300">{info.clientName} is asking to use your Bwenge account. If you allow it, it can:</p>
      <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-6 text-neutral-300">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
      {info.scopes.includes('exams:mark') && <p className="mt-3 rounded-lg border border-amber-400/30 bg-amber-400/5 p-3 text-xs leading-5 text-amber-100">Student answers go to your AI provider (Anthropic or OpenAI) under your own plan and its terms. Check that your school allows this before you switch an exam on.</p>}
      <p className="mt-3 text-xs text-neutral-500">The AI does its work under your own plan, so Bwenge pays nothing for it. You can disconnect at any time at bwenge.space/connect.</p>
      <div className="mt-6 flex gap-3">
        <button type="button" disabled={busy} onClick={() => decide(true)} className="rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-semibold text-black hover:bg-amber-300 disabled:opacity-60">Allow</button>
        <button type="button" disabled={busy} onClick={() => decide(false)} className="rounded-xl border border-white/10 px-5 py-2.5 text-sm hover:bg-white/5 disabled:opacity-60">Deny</button>
      </div>
    </>);
  }

  return shell(<>
    <h1 className="text-xl font-semibold">Mark with your own AI</h1>
    <p className="mt-2 text-sm leading-6 text-neutral-300">Bwenge keeps your exams, marking schemes, marks and records. Claude or ChatGPT, on your own plan, reads the scripts and proposes the marks. You review and confirm every mark in Bwenge.</p>
    {error && <p role="alert" className="mt-4 text-sm text-red-300">{error}</p>}

    <h2 className="mt-8 text-sm font-semibold text-neutral-200">1. Add Bwenge to your AI app</h2>
    <div className="mt-2 flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2"><code className="min-w-0 flex-1 truncate text-sm">{url}</code><Copy text={url} /></div>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <div className="rounded-xl border border-white/10 p-3 text-sm leading-6 text-neutral-300"><b className="text-white">Claude</b><ol className="mt-1 list-decimal pl-5"><li>Open Settings, then Connectors.</li><li>Add a custom connector.</li><li>Paste the address above and sign in.</li><li>Choose Allow.</li></ol></div>
      <div className="rounded-xl border border-white/10 p-3 text-sm leading-6 text-neutral-300"><b className="text-white">ChatGPT</b><ol className="mt-1 list-decimal pl-5"><li>Open Settings, then Connectors. Turn on developer mode if asked.</li><li>Create a connector.</li><li>Paste the address above and choose OAuth.</li><li>Sign in and choose Allow.</li></ol></div>
    </div>
    <p className="mt-2 text-xs text-neutral-500">Menu names change between app versions. Then start a chat and use the &quot;Mark exam scripts with Bwenge&quot; prompt, or ask it to mark an exam.</p>

    <h2 className="mt-8 text-sm font-semibold text-neutral-200">2. Choose which exams it may read</h2>
    <p className="mt-1 text-xs leading-5 text-neutral-500">Off by default. When on, the AI sees each script&apos;s answers by registration number only. Nothing leaves Bwenge for an exam that is off.</p>
    {exams && !exams.length && <p className="mt-3 text-sm text-neutral-400">You have no exams yet. Upload a marking scheme and scripts in the chat first.</p>}
    <ul className="mt-3 space-y-2">
      {(exams ?? []).map((x) => (
        <li key={x.examId} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 px-3 py-2 text-sm">
          <span className="min-w-0"><span className="block truncate">{x.title}</span><span className="text-xs text-neutral-500">{x.candidates} scripts, {x.marked} with marks</span></span>
          <label className="flex shrink-0 items-center gap-2 text-xs text-neutral-300"><input type="checkbox" checked={!!x.externalAi} onChange={(e) => void allow(x.examId, e.target.checked)} />{x.externalAi ? 'On' : 'Off'}</label>
        </li>
      ))}
    </ul>

    <h2 className="mt-8 text-sm font-semibold text-neutral-200">3. Connected apps</h2>
    {conns && !conns.length && <p className="mt-2 text-sm text-neutral-400">No apps are connected.</p>}
    <ul className="mt-2 space-y-2">
      {(conns ?? []).map((c) => (
        <li key={c.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 px-3 py-2 text-sm">
          <span className="min-w-0"><span className="block">AI app{c.scope.includes('exams:mark') ? ', can mark exams you switch on' : ', read only'}</span><span className="text-xs text-neutral-500">Connected {new Date(c.createdAt).toLocaleDateString()}{c.lastUsedAt ? `, last used ${new Date(c.lastUsedAt).toLocaleDateString()}` : ', not used yet'}</span></span>
          <button type="button" onClick={() => disconnect(c.id)} className="rounded-lg border border-white/10 px-3 py-1.5 hover:bg-white/5">Disconnect</button>
        </li>
      ))}
    </ul>
    {back}
  </>, true);
}
