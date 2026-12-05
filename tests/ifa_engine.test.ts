import test from 'node:test';
import assert from 'node:assert/strict';
import { ToolEngine, approvalKey, sanitizeError } from '../server/services/ifa/engine/engine.js';
import { newBudget, type EngineContext, type ToolSpec } from '../server/services/ifa/engine/types.js';

// The engine, not the model, decides whether a tool call happens. These tests pin every gate.
const ctx = (extra: Partial<EngineContext> = {}): EngineContext => ({ userId: 'u1', permissions: new Set(['t.use']), ...extra });
const base = (over: Partial<ToolSpec> = {}): ToolSpec => ({
  id: 'demo.echo', name: 'Echo', description: 'echoes', permissions: ['t.use'], auth: 'user', timeoutMs: 1000, maxOutputBytes: 2000,
  risk: 'low', requiresConfirmation: false, retryable: false, readOnly: true, returnsUntrustedContent: false,
  inputSchema: { type: 'object', additionalProperties: false, required: ['text'], properties: { text: { type: 'string', maxLength: 50 } } },
  outputSchema: { type: 'object', required: ['text'], properties: { text: { type: 'string' } } },
  handler: async (i: any) => ({ text: i.text }), ...over,
});
const codeOf = (r: { ok: boolean }) => (r.ok ? undefined : (r as unknown as { code: string }).code);
const engineWith = (...tools: ToolSpec[]) => { const e = new ToolEngine(); tools.forEach((t) => e.register(t)); return e; };

test('registration refuses unsafe or incomplete tool definitions', () => {
  const e = new ToolEngine();
  assert.throws(() => e.register(base({ id: 'bad id!' })), /Invalid tool id/);
  assert.throws(() => e.register(base({ inputSchema: { type: 'object', properties: {} } })), /additionalProperties:false/);
  assert.throws(() => e.register(base({ requiresConfirmation: true, readOnly: true })), /read-only tool should not need confirmation/);
  assert.throws(() => e.register(base({ readOnly: false, retryable: true, requiresConfirmation: true, risk: 'high' })), /must not be marked retryable/);
  assert.throws(() => e.register(base({ readOnly: false, risk: 'low', requiresConfirmation: false })), /needs risk above low or confirmation/);
  assert.throws(() => e.register(base({ timeoutMs: 0 })), /timeout and output limits/);
  e.register(base()); assert.throws(() => e.register(base()), /Duplicate tool id/);
});

test('a model cannot invent a tool: unknown and disabled tools are refused', async () => {
  const e = engineWith(base());
  const unknown = await e.execute('shell.exec', { cmd: 'rm -rf /' }, ctx());
  assert.deepEqual([unknown.ok, codeOf(unknown)], [false, 'UNKNOWN_TOOL']);
  e.setEnabled('demo.echo', false);
  const off = await e.execute('demo.echo', { text: 'hi' }, ctx());
  assert.equal(codeOf(off), 'DISABLED');
  e.setEnabled('demo.echo', true);
  assert.equal((await e.execute('demo.echo', { text: 'hi' }, ctx())).ok, true);
});

test('authentication, role and permission scopes are enforced from the server-side context', async () => {
  const e = engineWith(base(), base({ id: 'demo.admin', auth: 'admin' }));
  assert.equal(!(await e.execute('demo.echo', { text: 'x' }, ctx({ userId: '' }))).ok && true, true);
  const anon = await e.execute('demo.echo', { text: 'x' }, ctx({ userId: '' })); assert.equal(codeOf(anon), 'UNAUTHENTICATED');
  const noPerm = await e.execute('demo.echo', { text: 'x' }, ctx({ permissions: new Set() })); assert.equal(codeOf(noPerm), 'FORBIDDEN');
  const notAdmin = await e.execute('demo.admin', { text: 'x' }, ctx({ role: 'STUDENT' })); assert.equal(codeOf(notAdmin), 'FORBIDDEN');
  assert.equal((await e.execute('demo.admin', { text: 'x' }, ctx({ role: 'ADMIN' }))).ok, true);
});

test('invalid arguments never reach the handler, including extra and oversized fields', async () => {
  let ran = 0; const e = engineWith(base({ handler: async (i: any) => { ran++; return { text: i.text }; } }));
  for (const bad of [{}, { text: 5 }, { text: 'x', extra: 1 }, { text: 'x'.repeat(51) }, null, 'text', [], { text: 'ok', __proto__: { admin: true }, constructor: 1 }]) {
    const r = await e.execute('demo.echo', bad, ctx());
    if (JSON.stringify(bad) === JSON.stringify({ text: 'ok' })) continue;
    assert.equal(r.ok, false, JSON.stringify(bad));
  }
  assert.equal(ran, 0, 'the handler never ran for invalid arguments');
});

test('a tool that needs confirmation refuses without an approval of those exact arguments', async () => {
  let ran = 0;
  const send = base({ id: 'demo.send', readOnly: false, risk: 'high', requiresConfirmation: true, retryable: false, handler: async (i: any) => { ran++; return { text: i.text }; } });
  const e = engineWith(send);
  const r1 = await e.execute('demo.send', { text: 'hello' }, ctx()); assert.equal(codeOf(r1), 'NEEDS_APPROVAL'); assert.equal(ran, 0);
  const approved = new Set([approvalKey('demo.send', { text: 'hello' })]);
  assert.equal((await e.execute('demo.send', { text: 'hello' }, ctx({ approvals: approved }))).ok, true);
  const r2 = await e.execute('demo.send', { text: 'different' }, ctx({ approvals: approved })); assert.equal(codeOf(r2), 'NEEDS_APPROVAL', 'approval is for those arguments only');
  assert.equal(approvalKey('t', { a: 1, b: 2 }), approvalKey('t', { b: 2, a: 1 }), 'key order does not matter');
  assert.equal(ran, 1);
});

test('the run budget limits how many tools run', async () => {
  const e = engineWith(base()); const budget = newBudget(2, 60_000);
  assert.equal((await e.execute('demo.echo', { text: 'a' }, ctx({ budget }))).ok, true);
  assert.equal((await e.execute('demo.echo', { text: 'b' }, ctx({ budget }))).ok, true);
  const third = await e.execute('demo.echo', { text: 'c' }, ctx({ budget })); assert.equal(codeOf(third), 'BUDGET_EXCEEDED');
});

test('slow tools time out, and cancellation stops a running tool', async () => {
  // A real slow handler holds a resource (a socket, a timer) until it is aborted; model that, so the event loop stays alive.
  const slow = base({ id: 'demo.slow', timeoutMs: 80, handler: ((_i: any, c: EngineContext) => new Promise((_res, rej) => { const t = setTimeout(() => rej(new Error('late')), 5000); c.signal?.addEventListener('abort', () => { clearTimeout(t); rej(new Error('aborted')); }); })) as any });
  const e = engineWith(slow);
  const t = await e.execute('demo.slow', { text: 'x' }, ctx()); assert.equal(codeOf(t), 'TIMEOUT');
  const ctl = new AbortController(); const p = e.execute('demo.slow', { text: 'x' }, ctx({ signal: ctl.signal })); setTimeout(() => ctl.abort(new Error('stop')), 10);
  const c = await p; assert.equal(codeOf(c), 'CANCELLED');
  const pre = new AbortController(); pre.abort(); const d = await e.execute('demo.slow', { text: 'x' }, ctx({ signal: pre.signal })); assert.equal(codeOf(d), 'CANCELLED');
});

test('a malformed or oversized result is rejected, not passed on', async () => {
  const bad = base({ id: 'demo.bad', handler: async () => ({ nope: true }) as any });
  const big = base({ id: 'demo.big', maxOutputBytes: 100, handler: async () => ({ text: 'x'.repeat(500) }) });
  const e = engineWith(bad, big);
  assert.equal(codeOf(await e.execute('demo.bad', { text: 'x' }, ctx())), 'INVALID_OUTPUT');
  assert.equal(codeOf(await e.execute('demo.big', { text: 'x' }, ctx())), 'OUTPUT_TOO_LARGE');
});

test('only retryable tools are retried, and at most three attempts', async () => {
  let calls = 0; const flaky = base({ id: 'demo.flaky', retryable: true, handler: async (i: any) => { if (++calls < 3) throw new Error('blip'); return { text: i.text }; } });
  const once = base({ id: 'demo.once', handler: async () => { calls++; throw new Error('boom'); } });
  const e = engineWith(flaky, once);
  const ok = await e.execute('demo.flaky', { text: 'a' }, ctx()); assert.equal(ok.ok && ok.attempts, 3);
  calls = 0; const no = await e.execute('demo.once', { text: 'a' }, ctx()); assert.equal(no.ok, false); assert.equal(calls, 1, 'a tool not marked retryable runs once');
});

test('the audit log records what happened without argument values or secrets', async () => {
  const e = engineWith(base()); await e.execute('demo.echo', { text: 'my private message' }, ctx());
  await e.execute('demo.echo', { text: 5 }, ctx());
  const rec = e.auditLog; assert.equal(rec.length, 2); assert.equal(rec[0].ok, true); assert.equal(rec[1].code, 'INVALID_ARGUMENTS');
  assert.ok(!JSON.stringify(rec).includes('my private message'), 'argument values are never logged');
  assert.ok(!JSON.stringify(rec).includes('u1'), 'the user id is hashed');
  assert.deepEqual(rec[0].argShape, { text: 'string(18)' });
  assert.match(sanitizeError(new Error('call failed: Bearer sk-abc123DEF api_key=hunter2')), /\[redacted\]/);
  assert.ok(!/sk-abc123DEF|hunter2/.test(sanitizeError(new Error('Bearer sk-abc123DEF api_key=hunter2'))));
});
