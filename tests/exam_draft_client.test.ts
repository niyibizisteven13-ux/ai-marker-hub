import test from 'node:test';
import assert from 'node:assert/strict';
import { createAutosaver, loadHandle, saveHandle, clearHandle, readDraft, writeDraft, newestDraft, HANDLE_MAX_AGE_MS, DRAFT_MAX_AGE_MS, type KV, type SaveState } from '../src/utils/examDraft.ts';

const kv = (): KV & { map: Map<string, string> } => { const map = new Map<string, string>(); return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) }; };
/** A fake clock that runs timers when told to. */
function fakeTimers() {
  let now = 0, id = 0; const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    setTimer: (fn: () => void, ms: number) => { const i = ++id; timers.set(i, { at: now + ms, fn }); return i; },
    clearTimer: (t: unknown) => void timers.delete(t as number),
    async advance(ms: number) { const end = now + ms; for (;;) { const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!due) break; now = due[1].at; timers.delete(due[0]); due[1].fn(); await Promise.resolve(); await Promise.resolve(); } now = end; },
    get now() { return now; },
  };
}

test('the session handle survives a closed tab (local storage) and expires after 12 hours', () => {
  const local = kv(), session = kv();
  saveHandle([local, session], 'F1', { sid: 's1', secret: 'k1' }, 1000);
  assert.deepEqual(loadHandle([kv(), kv()], 'F1', 1000), null);
  assert.deepEqual(loadHandle([local], 'F1', 2000), { sid: 's1', secret: 'k1' }, 'the tab (session storage) is gone, local storage still has it');
  assert.equal(loadHandle([local], 'F1', 1000 + HANDLE_MAX_AGE_MS + 1), null);
  assert.equal(local.map.size, 0, 'an expired handle is removed');
  saveHandle([local], 'F1', { sid: 's2', secret: 'k2' }, 5);
  clearHandle([local, session], 'F1');
  assert.equal(loadHandle([local, session], 'F1', 6), null);
  local.map.set('exam:F2', 'not json'); assert.equal(loadHandle([local], 'F2'), null, 'unreadable data is ignored');
  local.map.set('exam:F3', JSON.stringify({ sid: 'old', secret: 'old' })); assert.deepEqual(loadHandle([local], 'F3'), { sid: 'old', secret: 'old' }, 'a handle saved by an older version still works');
});

test('drafts: written, read back, expired, and the newest copy wins', () => {
  const s = kv();
  writeDraft(s, 'k', { q1: 'A' }, 100);
  assert.deepEqual(readDraft(s, 'k', 200), { answers: { q1: 'A' }, at: 100 });
  assert.equal(readDraft(s, 'k', 100 + DRAFT_MAX_AGE_MS + 1), null); assert.equal(s.map.size, 0);
  writeDraft(s, 'k', { q1: 'A' }, 1); writeDraft(s, 'k', {}, 2); assert.equal(s.map.size, 0, 'empty answers clear the copy');
  assert.equal(readDraft(null, 'k'), null); writeDraft(null, 'k', { a: 1 });
  assert.deepEqual(newestDraft([{ answers: { q1: 'old' }, at: 1 }, { answers: { q1: 'new' }, at: 9 }, null]), { q1: 'new' });
  assert.equal(newestDraft([null, undefined, { answers: {}, at: 5 }]), null);
  assert.deepEqual(newestDraft([{ answers: { q1: 'legacy' }, at: 0 }, null]), { q1: 'legacy' }, 'a copy with no time is used when it is the only one');
});

test('autosave: typing is saved after a short pause, and the state follows saving then saved', async () => {
  const t = fakeTimers(); const sent: unknown[] = []; const states: SaveState[] = [];
  const a = createAutosaver({ save: async (x) => { sent.push(x); }, onState: (s) => states.push(s), setTimer: t.setTimer, clearTimer: t.clearTimer });
  a.change({ q1: 'A' }, t.now); a.change({ q1: 'AB' }, t.now);
  await t.advance(1500); assert.equal(sent.length, 0, 'not yet');
  await t.advance(600); assert.deepEqual(sent, [{ q1: 'AB' }], 'one save with the latest answers');
  assert.deepEqual(states, ['saving', 'saved']); assert.equal(a.pending, false);
});

test('autosave: while the connection is down answers are kept and retried; nothing is lost when it returns', async () => {
  const t = fakeTimers(); let online = false; const sent: unknown[] = []; const states: SaveState[] = [];
  const a = createAutosaver({ save: async (x) => { if (!online) throw new Error('offline'); sent.push(x); }, onState: (s) => states.push(s), setTimer: t.setTimer, clearTimer: t.clearTimer, retryMs: 8000 });
  a.change({ q1: 'A' }, t.now); await t.advance(2100);
  assert.equal(a.state, 'offline'); assert.equal(a.pending, true, 'still waiting to be saved');
  a.change({ q1: 'A', q2: 'B' }, t.now); // more answers typed while offline
  await t.advance(8000); assert.equal(a.state, 'offline', 'still offline: tried again and failed');
  online = true; await a.flush();
  assert.deepEqual(sent, [{ q1: 'A', q2: 'B' }], 'the newest answers were saved when the connection came back');
  assert.equal(a.state, 'saved'); assert.equal(a.pending, false);
});

test('autosave: answers typed during a save are saved right after it, and saves never overlap', async () => {
  const t = fakeTimers(); const sent: unknown[] = []; let release!: () => void; let active = 0; let maxActive = 0;
  const a = createAutosaver({ save: async (x) => { active++; maxActive = Math.max(maxActive, active); sent.push(x); if (sent.length === 1) await new Promise<void>((r) => { release = r; }); active--; }, setTimer: t.setTimer, clearTimer: t.clearTimer });
  a.change({ q1: 'A' }, t.now); await t.advance(2100); assert.equal(sent.length, 1);
  a.change({ q1: 'AB' }, t.now); await t.advance(3000); assert.equal(sent.length, 1, 'the first save is still running, so no second one starts');
  release(); await new Promise((r) => setImmediate(r)); await t.advance(2500);
  assert.deepEqual(sent, [{ q1: 'A' }, { q1: 'AB' }]); assert.equal(maxActive, 1);
});

test('autosave: continuous typing is still saved at least every maxWait, and a stopped saver never saves', async () => {
  const t = fakeTimers(); const sent: unknown[] = [];
  const a = createAutosaver({ save: async (x) => { sent.push(x); }, setTimer: t.setTimer, clearTimer: t.clearTimer, delayMs: 2000, maxWaitMs: 6000 });
  for (let i = 0; i < 10; i++) { a.change({ n: i }, t.now); await t.advance(1000); }
  assert.ok(sent.length >= 1, 'saved while still typing');
  a.stop(); a.change({ n: 99 }, t.now); await t.advance(20_000);
  assert.ok(!sent.some((x: any) => x.n === 99));
});
