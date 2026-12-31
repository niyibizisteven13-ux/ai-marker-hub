import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createHash, randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createMcpPublicRouter, createMcpAccountRouter, mcpConnectorEnabled } from '../server/routes/mcpRoutes.ts';
import { memoryStore } from '../server/services/mcp/oauth.ts';
import { assignmentTools } from '../server/services/mcp/tools.ts';

const CB = 'https://claude.ai/api/mcp/auth_callback';
const reader = {
  async list(o: string) { return [{ id: 'a1', title: `Essay of ${o}`, dueAt: null, open: true, submitted: 2, late: 0, autoMark: false, lastSubmissionAt: null }]; },
  async get() { throw new Error('x'); },
};

async function boot() {
  const store = memoryStore();
  const app = express();
  app.use(express.json()); app.use(express.urlencoded({ extended: false }));
  const issuer = 'http://127.0.0.1';
  app.use(createMcpPublicRouter({ store, tools: assignmentTools(reader as any), issuer, appUrl: issuer }));
  // stand-in for requireAuth: the test says who is signed in with a header
  app.use('/api/mcp-oauth', (req, _res, next) => { (req as any).user = { userId: String(req.get('x-test-user') ?? 'u1') }; next(); }, createMcpAccountRouter({ store, issuer }));
  const server = app.listen(0); const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, close: () => server.close() };
}

test('the flag is off unless set to "on"', () => {
  assert.equal(mcpConnectorEnabled({}), false); assert.equal(mcpConnectorEnabled({ MCP_CONNECTOR_ENABLED: '1' }), false); assert.equal(mcpConnectorEnabled({ MCP_CONNECTOR_ENABLED: 'on' }), true);
});

test('end to end over HTTP: discovery, register, authorize, consent, token, /mcp tool call, revoke', async () => {
  const { base, close } = await boot();
  try {
    const j = (path: string, init?: RequestInit) => fetch(base + path, { redirect: 'manual', ...init });
    // /mcp without a token: 401 pointing at the metadata
    const un = await j('/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(un.status, 401); assert.match(un.headers.get('www-authenticate') ?? '', /resource_metadata=/);
    assert.equal((await (await j('/.well-known/oauth-authorization-server')).json() as any).code_challenge_methods_supported[0], 'S256');

    const reg: any = await (await j('/oauth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: [CB] }) })).json();
    const v = randomBytes(32).toString('base64url'); const ch = createHash('sha256').update(v).digest('base64url');
    const q = new URLSearchParams({ client_id: reg.client_id, redirect_uri: CB, response_type: 'code', code_challenge: ch, code_challenge_method: 'S256', state: 'xyz', resource: `${base.replace(/:\d+$/, '')}/mcp` });
    const auth = await j(`/oauth/authorize?${q}`);
    assert.equal(auth.status, 302);
    const requestId = new URL(auth.headers.get('location')!).searchParams.get('request')!;
    assert.match(auth.headers.get('location')!, /\/connect-claude\?request=/);

    const info: any = await (await j(`/api/mcp-oauth/request/${requestId}`)).json();
    assert.equal(info.clientName, 'Claude');
    const dec: any = await (await j(`/api/mcp-oauth/request/${requestId}/decision`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-user': 'teacher-7' }, body: JSON.stringify({ approve: true }) })).json();
    const code = new URL(dec.redirectTo).searchParams.get('code')!;
    assert.equal(new URL(dec.redirectTo).searchParams.get('state'), 'xyz');

    const tok: any = await (await j('/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: v, client_id: reg.client_id, redirect_uri: CB }) })).json();
    assert.match(tok.access_token, /^bwa_/);

    const call = await (await j('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${tok.access_token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'makdive_list_assignments', arguments: {} } }) })).json() as any;
    assert.match(call.result.content[0].text, /Essay of teacher-7/);

    const conns: any = await (await j('/api/mcp-oauth/connections', { headers: { 'x-test-user': 'teacher-7' } })).json();
    assert.equal(conns.connections.length, 1);
    assert.equal((await j(`/api/mcp-oauth/connections/${conns.connections[0].id}`, { method: 'DELETE', headers: { 'x-test-user': 'someone-else' } })).status, 404);
    assert.equal((await j(`/api/mcp-oauth/connections/${conns.connections[0].id}`, { method: 'DELETE', headers: { 'x-test-user': 'teacher-7' } })).status, 204);
    const after = await j('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${tok.access_token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'ping' }) });
    assert.equal(after.status, 401);
  } finally { close(); }
});

test('an untrusted redirect at /authorize shows an error page and never redirects', async () => {
  const { base, close } = await boot();
  try {
    const bad = await fetch(`${base}/oauth/authorize?client_id=nope&redirect_uri=https://evil.example/cb&response_type=code`, { redirect: 'manual' });
    assert.equal(bad.status, 400);
    assert.equal(bad.headers.get('location'), null);
  } finally { close(); }
});
