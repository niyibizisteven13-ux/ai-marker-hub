import test from 'node:test';
import assert from 'node:assert/strict';
import { composerView, composerCentered, type ComposerFacts } from '../src/components/composerState.ts';

const base: ComposerFacts = { online: true, listening: false, uploading: false, generating: false, hasPartialAnswer: false, lastFailed: false, hasText: false, hasAttachments: false, focused: false };
const v = (o: Partial<ComposerFacts> = {}) => composerView({ ...base, ...o });

test('empty input shows the microphone; typing shows send', () => {
  assert.equal(v().primary, 'mic'); assert.equal(v().mode, 'empty'); assert.equal(v().canSubmit, false);
  assert.equal(v({ focused: true }).mode, 'focused');
  const t = v({ hasText: true });
  assert.equal(t.primary, 'send'); assert.equal(t.mode, 'typing'); assert.equal(t.canSubmit, true); assert.equal(t.primaryEnabled, true);
});

test('an attachment alone is enough to send', () => {
  const a = v({ hasAttachments: true });
  assert.equal(a.primary, 'send'); assert.equal(a.mode, 'attached'); assert.equal(a.canSubmit, true);
});

test('generating replaces send with stop, in both the waiting and streaming phases, and never submits a second message', () => {
  const w = v({ generating: true, hasText: true });
  assert.equal(w.primary, 'stop'); assert.equal(w.mode, 'waiting'); assert.equal(w.canSubmit, false); assert.equal(w.primaryEnabled, true);
  assert.equal(v({ generating: true, hasPartialAnswer: true }).mode, 'streaming');
  assert.equal(v({ generating: true }).primary, 'stop');
});

test('when generation ends the normal state returns at once and a draft typed meanwhile is offered as send', () => {
  const during = v({ generating: true, hasText: true });
  const after = v({ generating: false, hasText: true });
  assert.equal(during.primary, 'stop'); assert.equal(after.primary, 'send'); assert.equal(after.canSubmit, true);
  assert.equal(v({ generating: false }).primary, 'mic');
});

test('uploading blocks sending and says why; removing the block restores it', () => {
  const u = v({ hasText: true, uploading: true });
  assert.equal(u.mode, 'uploading'); assert.equal(u.canSubmit, false); assert.equal(u.primaryEnabled, false); assert.match(u.blockedReason ?? '', /Files/);
  assert.equal(v({ hasText: true }).canSubmit, true);
});

test('offline blocks sending with a clear reason, and wins over other states', () => {
  const o = v({ online: false, hasText: true, focused: true });
  assert.equal(o.mode, 'offline'); assert.equal(o.canSubmit, false); assert.match(o.blockedReason ?? '', /offline/i);
  assert.equal(v({ online: true, hasText: true }).canSubmit, true, 'back online: sendable again');
});

test('recording shows its own mode and does not submit', () => {
  const r = v({ listening: true, hasText: true });
  assert.equal(r.mode, 'recording'); assert.equal(r.canSubmit, false);
});

test('a failed answer is flagged, but the composer is never stuck: the person can send again', () => {
  const e = v({ lastFailed: true, hasText: true });
  assert.equal(e.mode, 'error');
  assert.equal(e.canSubmit, true); assert.notEqual(e.primary, 'stop');
  assert.equal(v({ lastFailed: true }).mode, 'error');
  assert.equal(v({ lastFailed: true }).primary, 'mic');
});

test('after cancellation or timeout (generating false) nothing keeps the composer in generating mode', () => {
  for (const f of [{ hasPartialAnswer: true }, { lastFailed: true }, {}]) assert.notEqual(v({ generating: false, ...f }).primary, 'stop');
});

test('the composer is centred only before the first message', () => { assert.equal(composerCentered(0), true); assert.equal(composerCentered(1), false); });
