import test from 'node:test';
import assert from 'node:assert/strict';
import { describeChatFailure, failureDetail } from '../server/services/ai/chatFailure.js';
import { ProviderError } from '../server/services/ai/providers/types.js';

// A screenshot from production showed "Hi" failing with the generic AI_UPSTREAM_FAILED, and the log could not say why. The local model being
// unavailable must be reported as exactly that, with the reason in the server log and without leaking anything to the browser.
const providerError = (message: string, status: number, category?: ProviderError['category']) => { const e = new ProviderError(message, status, false); if (category) e.category = category; return e; };

test('every way the local model can be unavailable is reported as IFA_UNAVAILABLE, with an honest message', () => {
  for (const message of ['IFA is offline', 'Expected IFA model is not loaded', 'IFA inference is not enabled', 'IFA model configuration mismatch', 'IFA: fetch failed', 'IFA returned an incomplete response']) {
    const f = describeChatFailure(providerError(message, 503, 'MODEL_UNAVAILABLE'));
    assert.equal(f.code, 'IFA_UNAVAILABLE', message); assert.equal(f.retryable, true); assert.equal(f.timeout, false);
    assert.match(f.message, /no credits were used/); assert.match(f.message, /Haiku 5\.5, which uses credits/);
    assert.equal(f.detail, message, 'the exact reason goes to the log');
    assert.doesNotMatch(f.message, new RegExp(message.slice(4, 14)), 'and not to the browser');
  }
});

test('other failures keep their codes: timeouts, busy queue, other providers', () => {
  const timeout = Object.assign(providerError('IFA: request timed out', 504, 'PROVIDER_TIMEOUT'), { timeout: true });
  assert.equal(describeChatFailure(timeout).code, 'AI_UPSTREAM_TIMEOUT');
  const busy = describeChatFailure(providerError('IFA is busy; retry shortly', 429, 'PROVIDER_BUSY'));
  assert.equal(busy.code, 'AI_UPSTREAM_FAILED'); assert.match(busy.message, /handling a lot of requests/);
  assert.equal(describeChatFailure(providerError('Anthropic: upstream 500', 500)).code, 'AI_UPSTREAM_FAILED');
  assert.equal(describeChatFailure(Object.assign(new Error('x'), { code: 'IFA_PREMIUM_REQUIRED' })).code, 'IFA_PREMIUM_REQUIRED');
});

test('the logged reason never contains a credential', () => {
  assert.equal(failureDetail(new Error('call failed: Bearer sk-abc123DEF api_key=hunter2')).includes('hunter2'), false);
  assert.equal(failureDetail(new Error('x'.repeat(500))).length, 160);
  assert.equal(failureDetail('not an error'), '');
});
