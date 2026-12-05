/**
 * Admission control for the local models. `llama-server -np 1` generates for one request at a time, so Bwenge keeps
 * one slot per lane (main model, optional fast model), and a short FIFO queue in front of each.
 *
 * - First come, first served: a freed slot is handed straight to the oldest waiter (no polling, no queue jumping).
 * - Fair: one waiting request per user, so one person cannot fill the queue.
 * - Bounded: at most IFA_QUEUE_MAX waiters (default 2), each for at most IFA_QUEUE_WAIT_MS (default 15000).
 * - Abandoned requests leave the queue the moment their client disconnects.
 * Shared with the administrator chat at /IFA, which uses tryAcquireIfa.
 */
export type IfaRelease = () => void;
interface Waiter { userId?: string; resolve: (release: IfaRelease | null) => void; timer: NodeJS.Timeout; queuedAt: number }

interface Lane { occupied: boolean; queue: Waiter[] }
const lanes: Record<string, Lane> = { main: { occupied: false, queue: [] }, fast: { occupied: false, queue: [] } };
const laneOf = (name: string) => lanes[name] ?? (lanes[name] = { occupied: false, queue: [] });

const intEnv = (value: string | undefined, fallback: number, min: number) => { const n = Number(value); return Number.isInteger(n) && n >= min ? n : fallback; };
export const ifaQueueMax = () => intEnv(process.env.IFA_QUEUE_MAX, 2, 0);
export const ifaQueueWaitMs = () => intEnv(process.env.IFA_QUEUE_WAIT_MS, 15_000, 0);

function makeRelease(lane: Lane): IfaRelease {
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = lane.queue.shift();
    if (next) { clearTimeout(next.timer); next.resolve(makeRelease(lane)); } // the slot passes directly to the oldest waiter
    else lane.occupied = false;
  };
}

/** Takes the slot only if it is free and nobody is already waiting for it. */
export function tryAcquireIfa(laneName = 'main'): IfaRelease | null {
  const lane = laneOf(laneName);
  if (lane.occupied || lane.queue.length) return null;
  lane.occupied = true;
  return makeRelease(lane);
}

export function ifaQueueState(laneName = 'main') { const l = laneOf(laneName); return { occupied: l.occupied, waiting: l.queue.length, max: ifaQueueMax() }; }

export async function acquireIfa(signal?: AbortSignal, waitMs = ifaQueueWaitMs(), userId?: string, laneName = 'main'): Promise<IfaRelease | null> {
  if (signal?.aborted) throw signal.reason;
  const lane = laneOf(laneName);
  const immediate = tryAcquireIfa(laneName);
  if (immediate) return immediate;
  if (waitMs <= 0 || lane.queue.length >= ifaQueueMax()) return null;
  if (userId && lane.queue.some((w) => w.userId === userId)) return null; // one waiting request per user
  return new Promise<IfaRelease | null>((resolve, reject) => {
    const waiter: Waiter = { userId, queuedAt: Date.now(), resolve: () => undefined, timer: setTimeout(() => leave(null), waitMs) };
    const onAbort = () => { leave(undefined); reject(signal!.reason); };
    const leave = (value: IfaRelease | null | undefined) => {
      clearTimeout(waiter.timer);
      signal?.removeEventListener('abort', onAbort);
      const i = lane.queue.indexOf(waiter);
      if (i >= 0) lane.queue.splice(i, 1);
      if (value !== undefined) resolve(value);
    };
    waiter.resolve = (release) => { signal?.removeEventListener('abort', onAbort); resolve(release); };
    signal?.addEventListener('abort', onAbort, { once: true });
    lane.queue.push(waiter);
  });
}
