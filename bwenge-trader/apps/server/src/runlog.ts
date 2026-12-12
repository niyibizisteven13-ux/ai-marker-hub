import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';

export interface TraceStep { tool: string; input: string; result: string }
export interface RunRecord {
  id: string; at: number; kind: 'agent' | 'analyse' | 'chat' | 'explain'; /** Which market (missing = gold, for older records). */ symbol?: string; user: string; question: string; market: 'open' | 'closed'; price: number | null;
  steps: string[]; trace: TraceStep[]; answer: string; verdict?: string; plan: { direction: 'long' | 'short'; entry: number; stop: number; targets: number[]; rr: number } | null; marks: number;
  usage?: { model: string; input: number; output: number }; credits?: number; ms: number; error?: string;
}

/** Every AI run, written down: what was asked, which tools it used and what they returned, what it answered, the plan, tokens and cost. One line of JSON per run, kept on disk. */
export class RunLog {
  private recent: RunRecord[] = [];
  constructor(private file: string, private keep = 400) {
    try { if (existsSync(file)) this.recent = readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-keep).map((l) => JSON.parse(l) as RunRecord); } catch { this.recent = []; }
  }
  add(r: Omit<RunRecord, 'id'>): RunRecord {
    const rec = { id: randomBytes(6).toString('hex'), ...r }; this.recent.push(rec); if (this.recent.length > this.keep) this.recent.shift();
    try { mkdirSync(dirname(this.file), { recursive: true }); appendFileSync(this.file, `${JSON.stringify(rec)}\n`); if (statSync(this.file).size > 2_000_000) { const tmp = `${this.file}.tmp`; writeFileSync(tmp, this.recent.map((x) => JSON.stringify(x)).join('\n') + '\n'); renameSync(tmp, this.file); } } catch { /* logging must never break a reply */ }
    return rec;
  }
  /** Newest first. A person sees their own runs; the owner (user "owner") sees everyone's. */
  list(user: string, limit = 40): RunRecord[] { return this.recent.filter((r) => user === 'owner' || r.user === user).slice(-limit).reverse(); }
  get(user: string, id: string): RunRecord | undefined { return this.recent.find((r) => r.id === id && (user === 'owner' || r.user === user)); }
  all(): RunRecord[] { return [...this.recent]; }
}
