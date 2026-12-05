import { useEffect, useState } from 'react';
import { authFetch } from '../utils/authFetch';

/**
 * Consent step for the Claude connector. Claude sends the browser here with ?request=<id>; the signed-in user approves or
 * denies, and the server returns where to send the browser back (Claude's own callback).
 */
const SAFE_BACK = /^(https:\/\/(claude\.ai|claude\.com)\/|http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\/)/;

export default function ConnectClaudePage({ onBack }: { onBack: () => void }) {
  const requestId = new URLSearchParams(window.location.search).get('request') ?? '';
  const [info, setInfo] = useState<{ clientName: string; scopes: string[] } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [conns, setConns] = useState<Array<{ id: string; createdAt: string; lastUsedAt: string | null }> | null>(null);
  const loadConns = () => authFetch('/api/mcp-oauth/connections').then((r) => r.json()).then((j) => setConns(j.connections ?? [])).catch(() => setError('Could not load your connections.'));
  const disconnect = async (id: string) => { const r = await authFetch(`/api/mcp-oauth/connections/${encodeURIComponent(id)}`, { method: 'DELETE' }); if (r.ok) void loadConns(); else setError('Could not disconnect. Try again.'); };

  useEffect(() => {
    if (!requestId) { void loadConns(); return; }
    authFetch(`/api/mcp-oauth/request/${encodeURIComponent(requestId)}`)
      .then(async (r) => (r.ok ? setInfo(await r.json()) : setError((await r.json().catch(() => ({}))).message || 'This request has expired. Start again from Claude.')))
      .catch(() => setError('Could not load the request. Check your connection and try again.'));
  }, [requestId]);

  const decide = async (approve: boolean) => {
    setBusy(true);
    try {
      const r = await authFetch(`/api/mcp-oauth/request/${encodeURIComponent(requestId)}/decision`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ approve }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || typeof j.redirectTo !== 'string' || !SAFE_BACK.test(j.redirectTo)) { setError(j.message || 'Could not complete the request. Start again from Claude.'); setBusy(false); return; }
      window.location.assign(j.redirectTo);
    } catch { setError('Could not complete the request. Try again.'); setBusy(false); }
  };

  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-[var(--app-sunken)] p-6 text-white">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-white/5 p-6">
        <h1 className="text-xl font-semibold">{requestId ? 'Connect Claude to Bwenge' : 'Apps connected to your Bwenge account'}</h1>
        {!requestId ? (
          <>
            {error && <p role="alert" className="mt-4 text-sm text-red-300">{error}</p>}
            {conns && !conns.length && <p className="mt-4 text-sm text-neutral-400">No apps are connected.</p>}
            <ul className="mt-4 space-y-2">
              {(conns ?? []).map((c) => (
                <li key={c.id} className="flex items-center justify-between rounded-xl border border-white/10 px-3 py-2 text-sm">
                  <span>Claude connector<br /><span className="text-xs text-neutral-500">Connected {new Date(c.createdAt).toLocaleDateString()}{c.lastUsedAt ? `, last used ${new Date(c.lastUsedAt).toLocaleDateString()}` : ', not used yet'}</span></span>
                  <button type="button" onClick={() => disconnect(c.id)} className="rounded-lg border border-white/10 px-3 py-1.5 hover:bg-white/5">Disconnect</button>
                </li>
              ))}
            </ul>
            <button type="button" onClick={onBack} className="mt-5 rounded-xl border border-white/10 px-4 py-2 text-sm hover:bg-white/5">Back to Bwenge</button>
          </>
        ) : error ? (
          <>
            <p role="alert" className="mt-4 text-sm text-red-300">{error}</p>
            <button type="button" onClick={onBack} className="mt-5 rounded-xl border border-white/10 px-4 py-2 text-sm hover:bg-white/5">Back to Bwenge</button>
          </>
        ) : !info ? (
          <p className="mt-4 text-sm text-neutral-400">Loading…</p>
        ) : (
          <>
            <p className="mt-3 text-sm leading-6 text-neutral-300"><b>{info.clientName}</b> is asking to connect to your Bwenge account.</p>
            <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-neutral-300">
              <li>It can <b>read</b> your assignments: titles, due dates and counts of hand-ins and marks.</li>
              <li>It cannot see student names or answers, and it cannot change anything.</li>
              <li>You can disconnect it at any time at bwenge.space/connect-claude.</li>
            </ul>
            <p className="mt-3 text-xs text-neutral-500">What you ask Claude is handled by Claude under your Claude plan, not by Bwenge.</p>
            <div className="mt-6 flex gap-3">
              <button type="button" disabled={busy} onClick={() => decide(true)} className="rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-semibold text-black hover:bg-amber-300 disabled:opacity-60">Allow</button>
              <button type="button" disabled={busy} onClick={() => decide(false)} className="rounded-xl border border-white/10 px-5 py-2.5 text-sm hover:bg-white/5 disabled:opacity-60">Deny</button>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
