import { useEffect, useState } from 'react';
export interface RunRec { id: string; at: number; kind: 'agent' | 'analyse' | 'chat' | 'explain'; question: string; market: 'open' | 'closed'; price: number | null; steps: string[]; trace: Array<{ tool: string; input: string; result: string }>; answer: string; verdict?: string; plan: { direction: 'long' | 'short'; entry: number; stop: number; targets: number[]; rr: number } | null; marks: number; usage?: { model: string; input: number; output: number }; credits?: number; ms: number; error?: string }
/** The agent run log from the server (your own runs). */
export function useRuns(bump: unknown = 0) {
  const [runs, setRuns] = useState<RunRec[] | null>(null);
  useEffect(() => { let alive = true; fetch('/api/agent/runs?limit=40').then((r) => (r.ok ? r.json() : null)).then((j) => { if (alive && j) setRuns(j.runs); }).catch(() => {}); return () => { alive = false; }; }, [bump]);
  return runs;
}
