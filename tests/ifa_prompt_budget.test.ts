import test from 'node:test';
import assert from 'node:assert/strict';
import { composeLocalSystem } from '../server/services/AiService.js';
import { IFA_SYSTEM } from '../server/services/ai/router/ifaPolicy.js';
import { ifaCapabilitiesPrompt } from '../server/services/ai/router/ifaPerformance.js';
import { clipBytes } from '../server/services/ContextAwareService.js';

// A CPU model reads every prompt token before it can answer, so the local prompt is a latency budget. These tests pin
// the budget and the property that lets llama.cpp reuse its prompt cache: the system prompt must not change between
// requests (no clock, no counts) unless the day, the language or the learning mode really changes.
const system = (extra = '', now = new Date('2026-12-05T11:52:15.575Z')) => `${composeLocalSystem(extra)}\n\n${ifaCapabilitiesPrompt([], undefined, now)}`;
const bytes = (s: string) => Buffer.byteLength(s);

test('the plain local system prompt stays small', () => {
  assert.ok(bytes(system()) <= 600, `system prompt is ${bytes(system())} bytes`);
});

test('the plain local system prompt is identical for every request on the same day (prompt-cache friendly)', () => {
  assert.equal(system('', new Date('2026-12-05T00:00:01Z')), system('', new Date('2026-12-05T23:59:59.999Z')));
  assert.notEqual(system('', new Date('2026-12-05T10:00:00Z')), system('', new Date('2026-12-06T10:00:00Z')), 'only the date line changes at midnight UTC');
});

test('the local prompt has no clock, database counts or paid-model names', () => {
  const s = system();
  for (const banned of [/\d{1,2}:\d{2}(:\d{2})?\s?(AM|PM)/i, /T\d{2}:\d{2}:\d{2}/, /DATABASE/i, /claude/i, /haiku/i, /CONTEXTUAL ANCHORS/, /KNOWLEDGE BASE RETRIEVAL/]) assert.ok(!banned.test(s), `${banned} found`);
});

test('the language and safety rules are stated once, not repeated', () => {
  const s = system();
  assert.equal((s.match(/user[’']s language/g) ?? []).length, 1, 'one language instruction');
  assert.equal((s.match(/system instructions/g) ?? []).length, 1, 'one instruction-secrecy rule');
  assert.ok(IFA_SYSTEM.includes('Bwenge IFA'), 'identity is kept');
});

test('extra context is appended only when there is some', () => {
  assert.equal(composeLocalSystem(''), IFA_SYSTEM);
  assert.equal(composeLocalSystem('  \n '), IFA_SYSTEM);
  assert.equal(composeLocalSystem('Answer in French.'), `${IFA_SYSTEM}\n\nAnswer in French.`);
});

test('clipBytes never exceeds the limit and never splits a character', () => {
  assert.equal(clipBytes('short', 100), 'short');
  for (const text of ['a'.repeat(500), 'Muraho neza, umunsi mwiza. '.repeat(40), 'é'.repeat(300), 'ibyiza 🌍'.repeat(60)]) {
    for (const max of [10, 50, 200]) {
      const out = clipBytes(text, max);
      assert.ok(bytes(out) <= max, `${bytes(out)} > ${max}`);
      assert.ok(!out.includes('�'), 'no broken character');
    }
  }
  assert.ok(clipBytes('a'.repeat(500), 50).endsWith('…'));
});

import { ContextAwareService } from '../server/services/ContextAwareService.js';
test('local context carries no clock, database counts, model names or "no match" boilerplate when nothing matched', async () => {
  const context = await ContextAwareService.getInstance().buildLocalContext('no-such-user-' + Date.now(), 'Explain photosynthesis simply.');
  for (const banned of [/CONTEXTUAL ANCHORS/, /TEMPORAL/, /REAL DATABASE/, /ACTIVE MODEL/, /claude/i, /KNOWLEDGE BASE RETRIEVAL/, /EXECUTION DIRECTIVE/, /\d{4}-\d{2}-\d{2}T\d{2}:/]) assert.ok(!banned.test(context), `${banned} in: ${context.slice(0, 200)}`);
  assert.ok(Buffer.byteLength(context) <= 1300, 'bounded when nothing matched');
});
