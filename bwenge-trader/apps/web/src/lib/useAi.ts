import { useCallback, useEffect, useRef, useState } from 'react';

export interface AiMessage { role: 'user' | 'assistant'; text: string; unverified?: string[]; error?: boolean; credits?: number; link?: string }
export interface Agent { verdict: 'buy' | 'sell' | 'wait'; headline: string; answer: string; signalId?: string; marketClosed?: boolean; credits?: number }
export interface Account { owner: boolean; email: string; credits: { plan: string; wallet: number; dayUsed: number; dayLimit: number | null } | null }
const H = { 'Content-Type': 'application/json', 'X-Requested-With': 'bwenge' };

/** The AI analyst chat: asks the server (which holds the key and the engine's current view) and keeps the conversation. */
export function useAi() {
  const [available, setAvailable] = useState<boolean | null>(null); const [messages, setMessages] = useState<AiMessage[]>([]); const [busy, setBusy] = useState(false); const [account, setAccount] = useState<Account | null>(null);
  const [agent, setAgent] = useState<Agent | null>(null); const [agentBusy, setAgentBusy] = useState(false); const [agentError, setAgentError] = useState<string | null>(null);
  const refresh = useCallback(() => { fetch('/api/me').then((r) => (r.ok ? r.json() : null)).then((j) => setAccount(j)).catch(() => {}); }, []);
  const log = useRef<AiMessage[]>([]); log.current = messages;
  useEffect(() => { fetch('/api/alerts/status').then((r) => r.json()).then((j) => setAvailable(!!j.ai)).catch(() => setAvailable(false)); refresh(); }, [refresh]);
  const ask = useCallback(async (question: string) => {
    const q = question.trim(); if (q.length < 2 || busy) return;
    const history = log.current.filter((m) => !m.error).slice(-6).map((m) => ({ role: m.role, text: m.text }));
    setMessages((m) => [...m, { role: 'user', text: q }]); setBusy(true);
    try {
      const r = await fetch('/api/ai/chat', { method: 'POST', headers: H, body: JSON.stringify({ question: q, history }) }); const j = await r.json().catch(() => ({}));
      setMessages((m) => [...m, r.ok ? { role: 'assistant', text: j.answer, unverified: j.unverified ?? [], credits: typeof j.credits === 'number' ? j.credits : undefined } : { role: 'assistant', text: j.error || 'The AI could not answer right now.', error: true, link: typeof j.upgradeUrl === 'string' ? j.upgradeUrl : undefined }]); if (r.ok || r.status === 402) refresh();
    } catch { setMessages((m) => [...m, { role: 'assistant', text: 'Could not reach the server.', error: true }]); } finally { setBusy(false); }
  }, [busy, refresh]);
  /** The instant call on the chart: take or skip the engine's signal, or say the market is closed. */
  const analyse = useCallback(async () => {
    if (agentBusy) return; setAgentBusy(true); setAgentError(null);
    try { const r = await fetch('/api/ai/analyse', { method: 'POST', headers: H, body: '{}' }); const j = await r.json().catch(() => ({})); if (r.ok) { setAgent({ verdict: j.verdict, headline: j.headline, answer: j.answer, signalId: j.signalId, marketClosed: j.marketClosed, credits: typeof j.credits === 'number' ? j.credits : undefined }); refresh(); } else setAgentError(r.status === 402 ? 'Out of credits' : j.error || 'Could not analyse'); }
    catch { setAgentError('Could not reach the server'); } finally { setAgentBusy(false); }
  }, [agentBusy, refresh]);
  return { agent, agentBusy, agentError, analyse, dismissAgent: () => setAgent(null), account, available, messages, busy, ask, clear: () => setMessages([]) };
}
