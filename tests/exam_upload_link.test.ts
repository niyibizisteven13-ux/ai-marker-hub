import test from 'node:test';
import assert from 'node:assert/strict';
import { signUploadLink, verifyUploadLink, uploadPageHtml, livePageHtml, UPLOAD_LINK_TTL_MS } from '../server/services/exams/uploadLink.ts';

const S = 'x'.repeat(40), NOW = 1_800_000_000_000;

test('a link works for its lecturer and exam, and only until it expires', () => {
  const t = signUploadLink('u1', 'e1', S, NOW);
  assert.deepEqual(verifyUploadLink(t, S, NOW + 1000), { u: 'u1', e: 'e1', x: NOW + UPLOAD_LINK_TTL_MS, p: 'upload' });
  assert.equal(verifyUploadLink(t, S, NOW + UPLOAD_LINK_TTL_MS + 1), null);
});
test('a link cannot be altered, signed with another secret, or used for another purpose', () => {
  const t = signUploadLink('u1', 'e1', S, NOW); const [body, sig] = t.split('.');
  const forged = Buffer.from(JSON.stringify({ u: 'u2', e: 'e1', x: NOW + 9e9, p: 'upload' })).toString('base64url');
  assert.equal(verifyUploadLink(`${forged}.${sig}`, S, NOW), null);
  assert.equal(verifyUploadLink(t, 'y'.repeat(40), NOW), null);
  assert.equal(verifyUploadLink(`${body}.${sig}.x`, S, NOW), null); assert.equal(verifyUploadLink('garbage', S, NOW), null);
  assert.equal(verifyUploadLink(t, S, NOW, 'live'), null, 'an upload link does not open the live screen');
  assert.ok(verifyUploadLink(signUploadLink('u1', 'e1', S, NOW, undefined, 'live'), S, NOW, 'live'));
});
test('a link can never live longer than two hours, whatever is asked', () => {
  const c = verifyUploadLink(signUploadLink('u', 'e', S, NOW, 999 * 3600_000), S, NOW)!; assert.equal(c.x - NOW, UPLOAD_LINK_TTL_MS);
});
test('the pages escape the exam title and carry the token as data, not markup', () => {
  const h = uploadPageHtml('tok.en', '<img src=x onerror=alert(1)> & "q"'); assert.ok(!h.includes('<img') && h.includes('/api/upload-link/'));
  const l = livePageHtml('tok.en', '<script>x</script>'); assert.ok(!l.includes('<script>x') && l.includes('/api/live-link/'));
  assert.ok(!/REG|Alice/.test(l), 'the live page itself carries no student data');
});
