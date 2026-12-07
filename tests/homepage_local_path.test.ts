import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { buildLocalChatMessages } from '../server/services/ai/localChat.js';
import { resetIfaModelCheck } from '../server/services/ai/providers/ifaAdapter.js';

// Acceptance: an ordinary homepage message to the local Qwen model takes the SAME lean path as /IFA: one model call, a small
// stable prompt, history sent as it is, genuine token streaming, no agent runtime, no tools and no paid model.
const servers: http.Server[] = [];
async function llama(opts: { delayMs?: number } = {}) {
  const seen: any[] = [];
  const server = http.createServer((req, res) => {
    if (req.url === '/v1/models') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'ifa-afrique-4b', meta: { n_ctx: 4096 } }] })); }
    let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
      seen.push(JSON.parse(body));
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Muraho' } }] })}\n\n`);
      setTimeout(() => {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: ' neza' } }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 40, completion_tokens: 2 } })}\n\ndata: [DONE]\n\n`); res.end();
      }, opts.delayMs ?? 300);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); servers.push(server);
  return { seen, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}
test.after(() => { for (const s of servers) { s.closeAllConnections(); s.close(); } });
const withEnv = async (env: Record<string, string | undefined>, fn: () => Promise<void>) => {
  const before = { ...process.env };
  for (const [k, v] of Object.entries(env)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { await fn(); } finally { for (const k of Object.keys(env)) { if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k]; } }
};

test('the local prompt is small, stable and carries the conversation unchanged', () => {
  const history = [{ role: 'user' as const, text: 'Muraho' }, { role: 'assistant' as const, text: 'Muraho! Nabafasha iki?' }];
  const a = buildLocalChatMessages({ system: 'You are Bwenge IFA.', history, prompt: 'Sobanura photosynthesis', now: new Date('2026-12-05T01:00:00Z') });
  const b = buildLocalChatMessages({ system: 'You are Bwenge IFA.', history, prompt: 'Sobanura photosynthesis', now: new Date('2026-12-05T23:59:59Z') });
  assert.deepEqual(a, b, 'identical for the whole day, so the prompt cache can reuse it');
  assert.ok(Buffer.byteLength(String(a[0].content)) < 600, 'small system prompt');
  assert.deepEqual(a.slice(1).map((m) => [m.role, m.content]), [['user', 'Muraho'], ['assistant', 'Muraho! Nabafasha iki?'], ['user', 'Sobanura photosynthesis']]);
  assert.ok(!/\d{1,2}:\d{2}|claude|haiku|DATABASE/i.test(String(a[0].content)), 'no clock, no paid-model name, no database text');
});

test('a plain homepage chat reaches the local model directly, streams tokens as they arrive, and uses no tools or paid model', async (t) => {
  const model = await llama({ delayMs: 400 });
  await withEnv({ AI_IFA_ROUTING: 'on', IFA_ALLOW_LOCAL_MODEL: 'on', IFA_LOCAL_CHAT_ENABLED: '1', IFA_LOCAL_MODEL_ID: 'ifa-afrique-4b', IFA_LOCAL_ORIGIN: model.origin, AI_IFA_CANARY_USER_IDS: undefined, IFA_FAST_MODEL_ID: undefined, NODE_ENV: 'test' }, async () => {
    const { AiService, bwengeAgent } = await import('../server/services/AiService.js');
    const ai = AiService.getInstance ? (AiService as any).getInstance() : new (AiService as any)();
    const agentCalls: unknown[] = [];
    t.mock.method(bwengeAgent, 'run', async (...a: unknown[]) => { agentCalls.push(a); throw new Error('the general agent runtime must not run for a plain local chat'); });
    const arrivals: Array<{ at: number; text: string }> = []; const started = Date.now();
    const done = await ai.streamUserChat('Muraho! Sobanura mu magambo make icyo ari cyo photosynthesis.', {
      userId: 'homepage-test-user', planId: 'FREE', tierRouting: true, routingPrompt: 'Muraho! Sobanura mu magambo make icyo ari cyo photosynthesis.',
      localSystem: '', history: [{ role: 'user', text: 'Hello' }, { role: 'assistant', text: 'Hello! How can I help?' }],
      onToken: (text: string) => arrivals.push({ at: Date.now() - started, text }),
    });
    assert.equal(agentCalls.length, 0, 'bypassed the agent runtime');
    assert.equal(done.provider, 'ifa'); assert.equal(done.model, 'ifa-afrique-4b');
    assert.equal(model.seen.length, 1, 'exactly one model call for one message');
    const request = model.seen[0];
    assert.equal(request.tools, undefined, 'no tools offered');
    assert.equal(request.cache_prompt, true, 'prompt cache requested');
    assert.ok(Buffer.byteLength(request.messages[0].content) < 700, `system prompt is ${Buffer.byteLength(request.messages[0].content)} bytes`);
    assert.deepEqual(request.messages.slice(1, 3).map((m: any) => m.content), ['Hello', 'Hello! How can I help?'], 'history sent as it is');
    assert.equal(arrivals.map((a) => a.text).join(''), 'Muraho neza');
    assert.ok(arrivals[0].at < 300, `first token shown after ${arrivals[0].at} ms, before the model finished`);
    assert.ok(arrivals[arrivals.length - 1].at >= 350, 'the rest followed later: genuinely incremental, not buffered');
    assert.deepEqual(done.usage, { input_tokens: 40, output_tokens: 2 });
  });
});

test('when the local model is unavailable the request fails clearly; it is never sent to a paid model', async () => {
  await withEnv({ AI_IFA_ROUTING: 'on', IFA_ALLOW_LOCAL_MODEL: 'on', IFA_LOCAL_CHAT_ENABLED: '1', IFA_LOCAL_ORIGIN: 'http://127.0.0.1:9', AI_IFA_CANARY_USER_IDS: undefined, NODE_ENV: 'test' }, async () => {
    resetIfaModelCheck();
    const { AiService } = await import('../server/services/AiService.js');
    const ai = AiService.getInstance ? (AiService as any).getInstance() : new (AiService as any)();
    await assert.rejects(ai.streamUserChat('Hello there', { userId: 'u', planId: 'FREE', tierRouting: true, routingPrompt: 'Hello there', onToken: () => undefined }), /offline|not loaded|unavailable|fetch failed/i);
  });
});
