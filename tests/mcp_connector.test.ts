import test from 'node:test';
import assert from 'node:assert/strict';
import { createMcpHandler, MAX_RESULT_CHARS, type McpPrincipal, type McpTool } from '../server/services/mcp/protocol.ts';
import { assignmentTools, SCOPE_ASSIGNMENTS_READ, type AssignmentReader } from '../server/services/mcp/tools.ts';
import { z } from 'zod';

const calls: string[] = [];
const reader: AssignmentReader = {
  async list(owner) { calls.push(`list:${owner}`); return [
    { id: 'a1', title: 'Essay', dueAt: null, open: true, submitted: 3, late: 1, autoMark: false, lastSubmissionAt: null },
    { id: 'a2', title: 'Quiz', dueAt: null, open: false, submitted: 0, late: 0, autoMark: true, lastSubmissionAt: null }]; },
  async get(owner, id) {
    calls.push(`get:${owner}:${id}`);
    if (id !== 'a1' || owner !== 'u1') throw new Error('nope');
    return { id: 'a1', title: 'Essay', open: true, submissions: [
      { late: true, marking: { state: 'marked', percent: 80, released: true } },
      { marking: { state: 'marked', percent: 60, released: false } },
      { marking: { state: 'marking', percent: null } }, {}] };
  },
};
const info = { name: 'makdive', version: '1' };
const who = (scopes: string[], userId = 'u1'): McpPrincipal => ({ userId, scopes: new Set(scopes) });
const rpc = (method: string, params?: unknown, id: number | null = 1) => (id === null ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id, method, params });
const text = (r: any) => r.body.result.content[0].text as string;

test('initialize negotiates a known version and advertises only tools', async () => {
  const h = createMcpHandler(assignmentTools(reader), info);
  const r: any = await h(rpc('initialize', { protocolVersion: '2025-03-26' }), who([SCOPE_ASSIGNMENTS_READ]));
  assert.equal(r.body.result.protocolVersion, '2025-03-26');
  assert.deepEqual(Object.keys(r.body.result.capabilities), ['tools']);
  const r2: any = await h(rpc('initialize', { protocolVersion: '1999-01-01' }), who([]));
  assert.equal(r2.body.result.protocolVersion, '2025-06-18');
});

test('notifications get 202 and no body', async () => {
  const h = createMcpHandler(assignmentTools(reader), info);
  const r = await h(rpc('notifications/initialized', undefined, null), who([]));
  assert.equal(r.status, 202); assert.equal(r.body, null);
});

test('tools/list shows only tools the token has scope for, all read-only', async () => {
  const h = createMcpHandler(assignmentTools(reader), info);
  const none: any = await h(rpc('tools/list'), who([]));
  assert.deepEqual(none.body.result.tools, []);
  const some: any = await h(rpc('tools/list'), who([SCOPE_ASSIGNMENTS_READ]));
  assert.equal(some.body.result.tools.length, 2);
  for (const t of some.body.result.tools) { assert.equal(t.annotations.readOnlyHint, true); assert.equal(t.annotations.destructiveHint, false); assert.equal(t.inputSchema.type, 'object'); }
});

test('a tool outside the scopes looks exactly like a missing tool and never runs', async () => {
  calls.length = 0;
  const h = createMcpHandler(assignmentTools(reader), info);
  const noScope: any = await h(rpc('tools/call', { name: 'makdive_list_assignments', arguments: {} }), who([]));
  const missing: any = await h(rpc('tools/call', { name: 'does_not_exist', arguments: {} }), who([SCOPE_ASSIGNMENTS_READ]));
  assert.deepEqual(noScope.body.error, missing.body.error);
  assert.deepEqual(calls, []);
});

test('tools only ever act for the principal, and results carry no student data', async () => {
  calls.length = 0;
  const h = createMcpHandler(assignmentTools(reader), info);
  const l = await h(rpc('tools/call', { name: 'makdive_list_assignments', arguments: { openOnly: true } }), who([SCOPE_ASSIGNMENTS_READ], 'u1'));
  assert.deepEqual(calls, ['list:u1']);
  assert.equal(JSON.parse(text(l)).count, 1);
  const s = await h(rpc('tools/call', { name: 'makdive_assignment_summary', arguments: { id: 'a1' } }), who([SCOPE_ASSIGNMENTS_READ]));
  assert.deepEqual(JSON.parse(text(s)), { id: 'a1', title: 'Essay', open: true, dueAt: null, submissions: 4, late: 1, marked: 2, released: 1, percent: { average: 70, min: 60, max: 80 } });
});

test("another user's assignment is reported as not found, with no detail", async () => {
  const h = createMcpHandler(assignmentTools(reader), info);
  const r: any = await h(rpc('tools/call', { name: 'makdive_assignment_summary', arguments: { id: 'a1' } }), who([SCOPE_ASSIGNMENTS_READ], 'u2'));
  assert.equal(r.body.result.isError, true);
  assert.equal(text(r), 'No such assignment.');
});

test('bad arguments are an error result, not a crash', async () => {
  const h = createMcpHandler(assignmentTools(reader), info);
  const r: any = await h(rpc('tools/call', { name: 'makdive_assignment_summary', arguments: { id: 5 } }), who([SCOPE_ASSIGNMENTS_READ]));
  assert.equal(r.body.result.isError, true);
  assert.match(text(r), /^Invalid arguments/);
});

test('internal errors never leak their message; oversized results are cut', async () => {
  const boom: McpTool = { name: 'boom', title: 'b', description: 'b', scope: 's', input: z.object({}), readOnly: true, async run() { throw new Error('secret db password'); } };
  const big: McpTool = { name: 'big', title: 'b', description: 'b', scope: 's', input: z.object({}), readOnly: true, async run() { return 'x'.repeat(MAX_RESULT_CHARS + 10); } };
  const h = createMcpHandler([boom, big], info);
  const e: any = await h(rpc('tools/call', { name: 'boom', arguments: {} }), who(['s']));
  assert.doesNotMatch(text(e), /secret/); assert.equal(e.body.result.isError, true);
  const b: any = await h(rpc('tools/call', { name: 'big', arguments: {} }), who(['s']));
  assert.ok(text(b).length < 3000); assert.equal(JSON.parse(text(b)).truncated, true);
});

test('malformed and batch requests are handled', async () => {
  const h = createMcpHandler(assignmentTools(reader), info);
  assert.equal(((await h({ nope: 1 }, who([]))).body as any).error.code, -32600);
  assert.equal((await h([], who([]))).status, 400);
  const batch: any = await h([rpc('ping', undefined, 1), rpc('notifications/x', undefined, null), rpc('ping', undefined, 2)], who([]));
  assert.equal(batch.body.length, 2);
  assert.equal(((await h(rpc('resources/list'), who([]))).body as any).error.code, -32601);
});
