import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describeChatFailure } from '../server/services/ai/chatFailure.js';

// A policy decision ("this question needs a premium model") must not be shown as an outage, must not offer a retry that cannot succeed,
// and must never switch to a paid model without the person choosing it.
test('the server reports the premium-required decision with a clear, non-outage message', () => {
  const err = Object.assign(new Error('x'), { code: 'IFA_PREMIUM_REQUIRED' });
  const r = describeChatFailure(err as any);
  assert.equal(r.code, 'IFA_PREMIUM_REQUIRED');
  assert.equal(r.retryable, false, 'a plain retry runs the same local request and fails the same way');
  assert.doesNotMatch(r.message, /Free chat/i, 'does not claim the person is on the free plan');
  assert.match(r.message, /Haiku 5\.5.*uses credits/i, 'says plainly that the premium choice uses credits');
});

test('the chat card gives this decision its own wording and an explicit, labelled premium button, with no silent switch', () => {
  const card = readFileSync(new URL('../src/components/ChatMessage.tsx', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(card, /errorKind === 'premium_required'[\s\S]{0,80}This question needs a premium model/);
  assert.match(card, /onRetry\(messageId, \{ premium: true \}\)/);
  assert.match(card, /uses credits/);
  assert.match(card, /message\.errorKind !== 'premium_required'/, 'the plain Retry button is not shown for this decision');
  // the premium provider is only ever set by the explicit choice, and people without Haiku see the plans dialog
  assert.match(app, /opts\?\.premium \? \{ \.\.\.retry\.options, provider: 'claude-haiku-5-5' \}/);
  assert.match(app, /opts\?\.premium && !uploadLimit\.canUseHaiku/);
});
