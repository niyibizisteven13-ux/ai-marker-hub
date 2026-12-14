/**
 * One queue for every request to the data vendor, so the server never goes over its per-minute limit (Twelve Data's free plan: 8 a minute).
 * Requests for a person (the agent, the chart, the scanner, alerts) go first; background work (history downloads, the bitcoin paper feed,
 * rebuilding old plans) only uses the slots people leave free, and always leaves a couple for them. When the vendor still says
 * "rate limit", the queue waits for the next minute and tries that request once more.
 */
export type Priority = 'now' | 'later';
interface Job { prio: Priority; attempts: number; go: () => void }

export function createPacer(o: { perMinute: number; now?: () => number; sleep?: (ms: number) => Promise<void>; log?: (m: string) => void }) {
  const now = o.now ?? Date.now, sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const limit = Math.max(1, Math.floor(o.perMinute)), reserve = Math.min(2, limit - 1), stamps: number[] = [], queue: Job[] = [];
  let blockedUntil = 0, pumping = false, limited = 0, wake: (() => void) | null = null;
  /** Sleeps, but wakes early when new work arrives (a person's request may fit a slot background work could not use). */
  const nap = (ms: number) => new Promise<void>((r) => { wake = r; void sleep(ms).then(r); }).finally(() => { wake = null; });
  const enqueue = (j: Job, front = false) => { if (front) queue.unshift(j); else if (j.prio === 'now') { const i = queue.findIndex((x) => x.prio === 'later'); queue.splice(i < 0 ? queue.length : i, 0, j); } else queue.push(j); if (wake) wake(); else void pump(); };
  async function pump() {
    if (pumping) return; pumping = true;
    try {
      while (queue.length) {
        const t = now(); while (stamps.length && t - stamps[0]! >= 60_000) stamps.shift();
        if (t < blockedUntil) { await nap(blockedUntil - t); continue; }
        const i = queue.findIndex((j) => stamps.length < (j.prio === 'now' ? limit : limit - reserve));
        if (i < 0) { await nap(Math.max(50, 60_000 - (t - stamps[0]!) + 50)); continue; }
        const [job] = queue.splice(i, 1); stamps.push(t); job!.go();
      }
    } finally { pumping = false; }
  }
  return {
    /** Runs `fn` when a slot is free. `now` for a person waiting, `later` for background work. With retry off, a rate limit fails at once (the caller has another source). */
    run<T>(fn: () => Promise<T>, prio: Priority = 'now', retry = true): Promise<T> {
      return new Promise<T>((ok, no) => {
        const job: Job = { prio, attempts: 0, go: () => { fn().then(ok, (e: unknown) => {
          if ((e as { code?: string })?.code === 'RATE_LIMIT' && retry && job.attempts++ < 1) { limited++; blockedUntil = Math.max(blockedUntil, now() + 61_000); o.log?.('data vendor rate limit: waiting a minute, then retrying'); enqueue(job, true); }
          else { if ((e as { code?: string })?.code === 'RATE_LIMIT' && !retry) { limited++; blockedUntil = Math.max(blockedUntil, now() + 61_000); } no(e); }
        }); } };
        enqueue(job);
      });
    },
    /** How busy the queue is: waiting requests, requests used in the last minute, and how often the vendor said "rate limit". */
    status: () => { const t = now(); return { waiting: queue.length, lastMinute: stamps.filter((s) => t - s < 60_000).length, limit, rateLimited: limited, blockedFor: Math.max(0, blockedUntil - t) }; },
  };
}
