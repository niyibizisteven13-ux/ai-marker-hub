/**
 * Keeping a student's work safe during a test.
 *
 * Three layers, so no single failure loses answers:
 *  1. the page's own copy (session storage, as before: survives a refresh);
 *  2. a copy in local storage under the student's OWN session id (survives a closed tab or a browser crash; another student on the
 *     same computer has a different session id, so they never see it);
 *  3. a copy on the server, saved every few seconds and retried until it works (survives losing the device or the connection).
 * The page restores whichever copy is newest. The copies are removed once the answers are handed in.
 */

export interface KV { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
export const HANDLE_MAX_AGE_MS = 12 * 3600_000;
export const DRAFT_MAX_AGE_MS = 24 * 3600_000;

export function browserStores(): KV[] {
  const out: KV[] = [];
  for (const kind of ['localStorage', 'sessionStorage'] as const) {
    try { const s = (globalThis as any)[kind] as Storage | undefined; if (s) { s.getItem('__probe'); out.push(s); } } catch { /* blocked (private mode, embedded browser) */ }
  }
  return out;
}

export interface Handle { sid: string; secret: string }
const handleKey = (formId: string) => `exam:${formId}`;

/** Where the student's session is remembered, so reopening the link continues the same attempt. */
export function saveHandle(stores: KV[], formId: string, h: Handle, now = Date.now()) {
  for (const s of stores) { try { s.setItem(handleKey(formId), JSON.stringify({ ...h, at: now })); } catch { /* full or blocked: the other store may work */ } }
}
export function loadHandle(stores: KV[], formId: string, now = Date.now()): Handle | null {
  for (const s of stores) {
    try {
      const raw = JSON.parse(s.getItem(handleKey(formId)) || 'null');
      if (raw && typeof raw.sid === 'string' && typeof raw.secret === 'string') {
        // Older versions stored no time: treat as current. A stored time older than the limit is dropped.
        if (typeof raw.at === 'number' && now - raw.at > HANDLE_MAX_AGE_MS) { s.removeItem(handleKey(formId)); continue; }
        return { sid: raw.sid, secret: raw.secret };
      }
    } catch { /* unreadable: try the next store */ }
  }
  return null;
}
export function clearHandle(stores: KV[], formId: string) { for (const s of stores) { try { s.removeItem(handleKey(formId)); } catch { /* ignore */ } } }

export type Answers = Record<string, unknown>;
export interface LocalDraft { answers: Answers; at: number }
export function writeDraft(s: KV | null | undefined, key: string, answers: Answers, now = Date.now()) {
  if (!s) return;
  try { Object.keys(answers).length ? s.setItem(key, JSON.stringify({ answers, at: now })) : s.removeItem(key); } catch { /* storage full or blocked */ }
}
export function readDraft(s: KV | null | undefined, key: string, now = Date.now()): LocalDraft | null {
  if (!s) return null;
  try {
    const raw = JSON.parse(s.getItem(key) || 'null');
    if (!raw || typeof raw.answers !== 'object' || raw.answers === null || Array.isArray(raw.answers)) return null;
    const at = typeof raw.at === 'number' ? raw.at : 0;
    if (at && now - at > DRAFT_MAX_AGE_MS) { s.removeItem(key); return null; }
    return Object.keys(raw.answers).length ? { answers: raw.answers, at } : null;
  } catch { return null; }
}

/** The newest of the copies, or null when nothing was saved. A copy with no time (older versions) counts as oldest. */
export function newestDraft(copies: Array<LocalDraft | null | undefined>): Answers | null {
  const have = copies.filter((c): c is LocalDraft => !!c && Object.keys(c.answers).length > 0);
  if (!have.length) return null;
  return have.reduce((a, b) => (b.at > a.at ? b : a)).answers;
}

export type SaveState = 'idle' | 'saving' | 'saved' | 'offline';
export interface AutosaverOptions {
  /** Sends the answers to the server; rejects when it could not be saved. */
  save: (answers: Answers) => Promise<unknown>;
  /** Wait after the last change before saving. */
  delayMs?: number;
  /** While changes keep coming, save at least this often. */
  maxWaitMs?: number;
  /** Try again this long after a failure. */
  retryMs?: number;
  onState?: (s: SaveState) => void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
}

/**
 * Saves the latest answers to the server without overlapping requests, retrying until it works. Answers typed while a save is in
 * flight are saved straight after it. Nothing here ever drops answers: a failure only changes the state to "offline" and tries again.
 */
export function createAutosaver(o: AutosaverOptions) {
  const delay = o.delayMs ?? 2000, maxWait = o.maxWaitMs ?? 10_000, retry = o.retryMs ?? 8000;
  const setT = o.setTimer ?? ((fn, ms) => setTimeout(fn, ms)), clearT = o.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
  let latest: Answers | null = null, dirty = false, inFlight = false, timer: unknown = null, firstChangeAt = 0, state: SaveState = 'idle', stopped = false, clock = 0;
  const set = (s: SaveState) => { if (s !== state) { state = s; o.onState?.(s); } };
  const arm = (ms: number) => { if (timer !== null) clearT(timer); timer = setT(() => { timer = null; void run(); }, ms); };

  async function run() {
    if (stopped || inFlight || !dirty || latest === null) return;
    inFlight = true; set('saving');
    const sending = latest; dirty = false;
    try {
      await o.save(sending);
      inFlight = false;
      if (dirty) { arm(delay); } else { firstChangeAt = 0; set('saved'); }
    } catch {
      inFlight = false; dirty = true; set('offline'); arm(retry);
    }
  }
  return {
    /** Call with the full set of answers whenever they change. */
    change(answers: Answers, nowMs = Date.now()) {
      if (stopped) return;
      latest = answers; dirty = true; clock = nowMs;
      if (!firstChangeAt) firstChangeAt = nowMs;
      if (!inFlight) arm(Math.max(0, Math.min(delay, maxWait - (nowMs - firstChangeAt))));
    },
    /** Save now (the connection came back, or the page is being hidden). */
    flush() { if (timer !== null) { clearT(timer); timer = null; } return run(); },
    stop() { stopped = true; if (timer !== null) clearT(timer); },
    get state() { return state; },
    get pending() { return dirty || inFlight; },
    get lastChange() { return clock; },
  };
}
