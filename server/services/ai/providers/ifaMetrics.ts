/**
 * Rolling performance metrics for local IFA requests. Numbers only: never prompts, answers or user ids.
 * Kept in memory for the last IFA_METRICS_WINDOW requests (default 500) and read by the admin performance endpoint.
 */
export type IfaOutcome = 'ok' | 'error' | 'cancelled' | 'busy' | 'unavailable';
export interface IfaSample {
  at: number;
  outcome: IfaOutcome;
  /** Which local model served it: the main 4B model or the optional fast model. */
  lane?: 'main' | 'fast';
  /** Time spent waiting for the single inference slot. */
  queueWaitMs: number;
  /** Slot acquired to first generated token (model check, prompt processing, first token). */
  ttftMs: number | null;
  totalMs: number;
  promptTokens: number;
  completionTokens: number;
}

const window = () => { const n = Number(process.env.IFA_METRICS_WINDOW); return Number.isInteger(n) && n >= 10 && n <= 10_000 ? n : 500; };
const samples: IfaSample[] = [];

export function recordIfaSample(sample: IfaSample) {
  samples.push(sample);
  while (samples.length > window()) samples.shift();
}
export function resetIfaMetrics() { samples.length = 0; }

export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
}
const dist = (values: number[]) => ({ n: values.length, p50: percentile(values, 50), p95: percentile(values, 95), p99: percentile(values, 99) });

export function ifaMetricsSnapshot(now = Date.now(), sinceMs = 3_600_000) {
  const recent = samples.filter((s) => now - s.at <= sinceMs);
  const ok = recent.filter((s) => s.outcome === 'ok');
  const count = (o: IfaOutcome) => recent.filter((s) => s.outcome === o).length;
  const tps = ok.filter((s) => s.ttftMs !== null && s.completionTokens > 1 && s.totalMs > s.ttftMs!)
    .map((s) => (s.completionTokens - 1) / ((s.totalMs - s.ttftMs!) / 1000));
  const pps = ok.filter((s) => s.ttftMs && s.promptTokens > 0).map((s) => s.promptTokens / (s.ttftMs! / 1000));
  return {
    windowMs: sinceMs, requests: recent.length,
    lanes: { main: recent.filter((s) => (s.lane ?? 'main') === 'main').length, fast: recent.filter((s) => s.lane === 'fast').length },
    outcomes: { ok: count('ok'), error: count('error'), cancelled: count('cancelled'), busy: count('busy'), unavailable: count('unavailable') },
    queueWaitMs: dist(recent.map((s) => s.queueWaitMs)),
    ttftMs: dist(ok.map((s) => s.ttftMs).filter((v): v is number => v !== null)),
    totalMs: dist(ok.map((s) => s.totalMs)),
    generationTokensPerSecond: dist(tps),
    /** Prompt tokens divided by time to first token: a lower bound on prompt speed (includes the model check). */
    promptTokensPerSecondLowerBound: dist(pps),
    avgCompletionTokens: ok.length ? Math.round(ok.reduce((a, s) => a + s.completionTokens, 0) / ok.length) : null,
    avgPromptTokens: ok.length ? Math.round(ok.reduce((a, s) => a + s.promptTokens, 0) / ok.length) : null,
  };
}
