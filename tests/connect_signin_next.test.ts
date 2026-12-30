import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeNext as client } from '../src/auth/sanitizeNext.ts';
import { sanitizeNext as server } from '../src/auth/validators.ts';
import { getGoogleAuthUrl } from '../server/auth/googleAuth.ts';

// A person who is not signed in is sent to sign in and must come back to the same connection request, not to the chat.
const REQ = `/connect?request=${'a'.repeat(43)}`;

test('the return address of a connection request survives both sign-in routes', () => {
  assert.equal(client(REQ), REQ); assert.equal(server(REQ), REQ);
  assert.equal(getGoogleAuthUrl(REQ).sanitizedNext, REQ);
});
test('a return address pointing at another site or a script is refused', () => {
  for (const bad of ['https://evil.example/connect', '//evil.example', '/connect\\..', 'javascript:alert(1)', '/' + 'x'.repeat(250)]) {
    assert.equal(client(bad), '/chat'); assert.equal(server(bad), null);
  }
});
