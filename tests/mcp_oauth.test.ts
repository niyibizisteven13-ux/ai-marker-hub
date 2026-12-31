import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createMcpOAuth, memoryStore, redirectAllowed, ACCESS_TTL_MS, CODE_TTL_MS, OAuthError } from '../server/services/mcp/oauth.ts';

const CB = 'https://claude.ai/api/mcp/auth_callback';
const verifier = () => randomBytes(32).toString('base64url');
const challenge = (v: string) => createHash('sha256').update(v).digest('base64url');
function setup(clock = { t: Date.now() }) {
  const store = memoryStore();
  const o = createMcpOAuth(store, { issuer: 'https://www.bwenge.space', now: () => new Date(clock.t) });
  return { o, store, clock };
}
async function consent(o: ReturnType<typeof setup>['o'], opts: { v?: string; user?: string; approve?: boolean; scope?: string } = {}) {
  const reg: any = await o.register({ client_name: 'Claude', redirect_uris: [CB] });
  const v = opts.v ?? verifier();
  const start: any = await o.startAuthorization({ client_id: reg.client_id, redirect_uri: CB, response_type: 'code', code_challenge: challenge(v), code_challenge_method: 'S256', state: 's1', scope: opts.scope ?? 'assignments:read', resource: o.resource });
  const dec = await o.decide(start.requestId, opts.user ?? 'u1', opts.approve ?? true);
  const code = new URL(dec.redirectTo).searchParams.get('code');
  return { reg, v, start, dec, code };
}
const rejects = async (p: Promise<unknown>, code: string) => assert.rejects(p, (e: any) => e instanceof OAuthError && e.code === code);

test('redirect URIs: Claude and loopback only', () => {
  assert.ok(redirectAllowed(CB)); assert.ok(redirectAllowed('http://127.0.0.1:33418/callback')); assert.ok(redirectAllowed('http://localhost:1/x'));
  for (const bad of ['https://evil.example/cb', 'http://claude.ai/api/mcp/auth_callback', `${CB}?x=1`, `${CB}#f`, 'javascript:alert(1)', 'http://evil.com:80/', 'https://claude.ai.evil.com/api/mcp/auth_callback']) assert.equal(redirectAllowed(bad), false, bad);
});

test('registration rejects bad redirects and sanitises the name', async () => {
  const { o } = setup();
  await rejects(o.register({ redirect_uris: ['https://evil.example/cb'] }), 'invalid_redirect_uri');
  await rejects(o.register({ redirect_uris: [] }), 'invalid_redirect_uri');
  const r: any = await o.register({ client_name: '<script>x</script> Claude', redirect_uris: [CB] });
  assert.doesNotMatch(r.client_name, /[<>]/);
});

test('metadata advertises S256 only, public clients, and the /mcp resource', () => {
  const { o } = setup();
  const m: any = o.metadata.authorizationServer();
  assert.deepEqual(m.code_challenge_methods_supported, ['S256']); assert.deepEqual(m.token_endpoint_auth_methods_supported, ['none']);
  assert.equal((o.metadata.protectedResource() as any).resource, 'https://www.bwenge.space/mcp');
});

test('full flow: consent, code exchange, authenticated principal, refresh rotation', async () => {
  const { o } = setup();
  const { reg, v, code } = await consent(o);
  const t: any = await o.token({ grant_type: 'authorization_code', code, code_verifier: v, client_id: reg.client_id, redirect_uri: CB });
  assert.match(t.access_token, /^bwa_/); assert.equal(t.scope, 'assignments:read');
  const p = await o.authenticate(t.access_token);
  assert.equal(p?.userId, 'u1'); assert.deepEqual([...p!.scopes], ['assignments:read']);
  const t2: any = await o.token({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: reg.client_id });
  assert.notEqual(t2.access_token, t.access_token);
  assert.equal(await o.authenticate(t.access_token), null, 'old access token stops working after rotation');
  await rejects(o.token({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: reg.client_id }), 'invalid_grant');
  assert.equal((await o.authenticate(t2.access_token))?.userId, 'u1');
});

test('wrong PKCE verifier, wrong client or redirect, and replay all fail', async () => {
  const { o } = setup();
  const a = await consent(o);
  await rejects(o.token({ grant_type: 'authorization_code', code: a.code, code_verifier: verifier(), client_id: a.reg.client_id, redirect_uri: CB }), 'invalid_grant');
  const b = await consent(o);
  await rejects(o.token({ grant_type: 'authorization_code', code: b.code, code_verifier: b.v, client_id: 'other', redirect_uri: CB }), 'invalid_grant');
  const c = await consent(o);
  const ok: any = await o.token({ grant_type: 'authorization_code', code: c.code, code_verifier: c.v, client_id: c.reg.client_id, redirect_uri: CB });
  await rejects(o.token({ grant_type: 'authorization_code', code: c.code, code_verifier: c.v, client_id: c.reg.client_id, redirect_uri: CB }), 'invalid_grant');
  assert.equal(await o.authenticate(ok.access_token), null, 'a replayed code revokes what it issued');
});

test('codes and access tokens expire', async () => {
  const s = setup();
  const e = await consent(s.o);
  s.clock.t += CODE_TTL_MS + 1000;
  await rejects(s.o.token({ grant_type: 'authorization_code', code: e.code, code_verifier: e.v, client_id: e.reg.client_id, redirect_uri: CB }), 'invalid_grant');
  const f = await consent(s.o);
  const t: any = await s.o.token({ grant_type: 'authorization_code', code: f.code, code_verifier: f.v, client_id: f.reg.client_id, redirect_uri: CB });
  s.clock.t += ACCESS_TTL_MS + 1000;
  assert.equal(await s.o.authenticate(t.access_token), null);
});

test('denied consent redirects with access_denied and no code', async () => {
  const { o } = setup();
  const d = await consent(o, { approve: false });
  const u = new URL(d.dec.redirectTo);
  assert.equal(u.searchParams.get('error'), 'access_denied'); assert.equal(u.searchParams.get('code'), null); assert.equal(u.searchParams.get('state'), 's1');
});

test('authorize validation: unknown client and redirect mismatch are not redirected; bad PKCE and scope are', async () => {
  const { o } = setup();
  const reg: any = await o.register({ redirect_uris: [CB] });
  await rejects(o.startAuthorization({ client_id: 'nope', redirect_uri: CB }), 'invalid_client');
  await rejects(o.startAuthorization({ client_id: reg.client_id, redirect_uri: 'https://claude.com/api/mcp/auth_callback' }), 'invalid_request');
  const base = { client_id: reg.client_id, redirect_uri: CB, response_type: 'code', code_challenge: challenge('x'.repeat(43)), code_challenge_method: 'S256' };
  assert.equal(((await o.startAuthorization({ ...base, code_challenge_method: 'plain' })) as any).redirectError.error, 'invalid_request');
  assert.equal(((await o.startAuthorization({ ...base, scope: 'admin' })) as any).redirectError.error, 'invalid_scope');
  assert.equal(((await o.startAuthorization({ ...base, resource: 'https://evil.example/mcp' })) as any).redirectError.error, 'invalid_target');
});

test('revoking a connection stops its tokens, and only its owner can revoke it', async () => {
  const { o, store } = setup();
  const { reg, v, code } = await consent(o);
  const t: any = await o.token({ grant_type: 'authorization_code', code, code_verifier: v, client_id: reg.client_id, redirect_uri: CB });
  const [conn] = await o.listConnections('u1');
  assert.equal(await o.revokeConnection(conn.id, 'u2'), false);
  assert.ok(await o.authenticate(t.access_token));
  assert.equal(await o.revokeConnection(conn.id, 'u1'), true);
  assert.equal(await o.authenticate(t.access_token), null);
  await rejects(o.token({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: reg.client_id }), 'invalid_grant');
  assert.equal((await store.listTokens('u1')).length, 0);
});

test('garbage bearer tokens are rejected', async () => {
  const { o } = setup();
  for (const b of ['', 'abc', 'bwa_', 'bwa_' + 'x'.repeat(500)]) assert.equal(await o.authenticate(b), null);
});

const GPT = 'https://chatgpt.com/connector_platform_oauth_redirect';
test('ChatGPT: its callbacks register, look-alikes do not', async () => {
  for (const ok of [GPT, 'https://chatgpt.com/connector/oauth/abc123_X-y', 'https://chat.openai.com/aip/g-123/oauth/callback']) assert.ok(redirectAllowed(ok), ok);
  for (const bad of ['https://chatgpt.com.evil.example/connector_platform_oauth_redirect', 'https://chatgpt.com/connector/oauth/a/b', `${GPT}?a=1`, 'http://chatgpt.com/connector_platform_oauth_redirect', 'https://evilchatgpt.com/connector/oauth/abc'])
    assert.ok(!redirectAllowed(bad), bad);
  const { o } = setup(); const reg: any = await o.register({ client_name: 'ChatGPT', redirect_uris: [GPT] }); assert.deepEqual(reg.redirect_uris, [GPT]);
});
test('ChatGPT: issuer in the response, offline_access and a trailing-slash resource are accepted', async () => {
  const { o } = setup();
  const meta: any = o.metadata.authorizationServer();
  assert.equal(meta.authorization_response_iss_parameter_supported, true); assert.ok(meta.scopes_supported.includes('offline_access'));
  const reg: any = await o.register({ client_name: 'ChatGPT', redirect_uris: [GPT] });
  const v = verifier();
  const start: any = await o.startAuthorization({ client_id: reg.client_id, redirect_uri: GPT, response_type: 'code', code_challenge: challenge(v), code_challenge_method: 'S256', state: 'z', scope: 'exams:mark offline_access', resource: 'https://www.bwenge.space/mcp/' });
  assert.ok(start.requestId, JSON.stringify(start));
  const to = new URL((await o.decide(start.requestId, 'u1', true)).redirectTo);
  assert.equal(to.searchParams.get('iss'), 'https://www.bwenge.space'); assert.equal(to.searchParams.get('state'), 'z'); assert.ok(to.searchParams.get('code'));
  const tok: any = await o.token({ grant_type: 'authorization_code', code: to.searchParams.get('code'), client_id: reg.client_id, redirect_uri: GPT, code_verifier: v, resource: 'https://www.bwenge.space/mcp' });
  assert.ok(tok.access_token && tok.refresh_token); assert.equal(tok.scope, 'exams:mark');
});
