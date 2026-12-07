import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { ifaLaneFor, ifaOrigin, ifaFastModelId, isIfaModel } from '../server/services/ai/router/ifaPolicy.js';
import { IfaAdapter, resetIfaModelCheck } from '../server/services/ai/providers/ifaAdapter.js';
import { ifaMetricsSnapshot } from '../server/services/ai/providers/ifaMetrics.js';
import { costUsd } from '../server/services/billing/usage.js';

// The optional fast lane: a smaller local model for light requests. It must be opt-in, loopback-only, free of credits,
// fall back to the main LOCAL model (never a paid one) before any output, and never hide a failure after output started.
test('lane choice: only light, tool-free, file-free requests, only when configured', () => {
  const on = { IFA_FAST_MODEL_ID: 'ifa-fast-test', IFA_LOCAL_MODEL_ID: 'ifa-afrique-4b' };
  assert.deepEqual(ifaLaneFor('SIMPLE', {}, on), { lane: 'fast', model: 'ifa-fast-test' });
  for (const task of ['STANDARD', 'COMPLEX', 'DETERMINISTIC', 'ARTIFACT_SPEC'] as const) assert.equal(ifaLaneFor(task, {}, on).lane, 'main', task);
  for (const opts of [{ hasTools: true }, { hasFiles: true }, { hasImages: true }]) assert.equal(ifaLaneFor('SIMPLE', opts, on).lane, 'main');
  assert.deepEqual(ifaLaneFor('SIMPLE', {}, { IFA_LOCAL_MODEL_ID: 'ifa-afrique-4b' }), { lane: 'main', model: 'ifa-afrique-4b' }, 'off by default');
});

test('the fast alias must be a reserved ifa-fast id, so it can never name a paid model; both lanes cost nothing', () => {
  assert.equal(ifaFastModelId({ IFA_FAST_MODEL_ID: 'claude-haiku-5-5' }), null);
  assert.equal(ifaFastModelId({ IFA_FAST_MODEL_ID: 'ifa-fast-qwen-1b' }), 'ifa-fast-qwen-1b');
  assert.equal(isIfaModel('ifa-fast-qwen-1b'), true);
  assert.equal(isIfaModel('ifa-fastest-evil/../x'), false);
  assert.equal(costUsd('ifa-fast-qwen-1b', 1_000_000, 1_000_000), 0);
});

test('origins are loopback only', () => {
  assert.equal(ifaOrigin('main', {}), 'http://127.0.0.1:18080');
  assert.equal(ifaOrigin('fast', {}), 'http://127.0.0.1:18082');
  assert.equal(ifaOrigin('fast', { IFA_FAST_ORIGIN: 'http://127.0.0.1:19000' }), 'http://127.0.0.1:19000');
  for (const bad of ['http://evil.example:80', 'https://127.0.0.1:1', 'http://10.0.0.5:18080', 'http://user:pw@127.0.0.1:1', 'http://127.0.0.1:1/x', 'nonsense']) assert.equal(ifaOrigin('fast', { IFA_FAST_ORIGIN: bad }), 'http://127.0.0.1:18082', bad);
});

// --- adapter behaviour against two real local HTTP servers acting as llama-server
function llama(alias: string, mode: 'ok' | 'dies-after-first-token') {
  const seen: string[] = [];
  const server = http.createServer((req, res) => {
    if (req.url === '/v1/models') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: alias, meta: { n_ctx: 4096 } }] })); }
    let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
      seen.push(JSON.parse(body).model);
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: `from ${alias}` } }] })}\n\n`);
      if (mode === 'dies-after-first-token') return setTimeout(() => res.destroy(), 20);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 3 } })}\n\ndata: [DONE]\n\n`); res.end();
    });
  });
  return new Promise<{ server: http.Server; port: number; seen: string[] }>((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: (server.address() as AddressInfo).port, seen })));
}
const collect = async (adapter: IfaAdapter, model: string) => {
  let text = '';
  for await (const c of adapter.stream({ model, messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'Muraho' }], userId: 'u1' })) if (c.type === 'text') text += c.text;
  return text;
};
const withEnv = async (env: Record<string, string>, fn: () => Promise<void>) => {
  const before = { ...process.env }; Object.assign(process.env, env);
  try { await fn(); } finally { for (const k of Object.keys(env)) { if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k]; } resetIfaModelCheck(); }
};

test('fast lane serves light requests; when it is down the request runs on the main local model, still free', async () => {
  const main = await llama('ifa-afrique-4b', 'ok'); const fast = await llama('ifa-fast-test', 'ok');
  await withEnv({ IFA_ALLOW_LOCAL_MODEL: 'on', IFA_LOCAL_CHAT_ENABLED: '1', IFA_LOCAL_MODEL_ID: 'ifa-afrique-4b', IFA_FAST_MODEL_ID: 'ifa-fast-test', IFA_LOCAL_ORIGIN: `http://127.0.0.1:${main.port}`, IFA_FAST_ORIGIN: `http://127.0.0.1:${fast.port}` }, async () => {
    const adapter = new IfaAdapter();
    assert.equal(await collect(adapter, 'ifa-fast-test'), 'from ifa-fast-test');
    assert.deepEqual(main.seen, [], 'the main model was not used');
    fast.server.close(); fast.server.closeAllConnections(); resetIfaModelCheck();
    assert.equal(await collect(adapter, 'ifa-fast-test'), 'from ifa-afrique-4b', 'fallback is the main LOCAL model');
    assert.deepEqual(main.seen, ['ifa-afrique-4b']);
    const snap = ifaMetricsSnapshot();
    assert.equal(snap.lanes.fast >= 1 && snap.lanes.main >= 1, true, 'both lanes are visible in metrics');
  });
  main.server.close(); main.server.closeAllConnections();
});

test('a failure after the fast model started answering is reported, not silently re-run elsewhere', async () => {
  const main = await llama('ifa-afrique-4b', 'ok'); const fast = await llama('ifa-fast-test', 'dies-after-first-token');
  await withEnv({ IFA_ALLOW_LOCAL_MODEL: 'on', IFA_LOCAL_CHAT_ENABLED: '1', IFA_FAST_MODEL_ID: 'ifa-fast-test', IFA_LOCAL_ORIGIN: `http://127.0.0.1:${main.port}`, IFA_FAST_ORIGIN: `http://127.0.0.1:${fast.port}` }, async () => {
    await assert.rejects(collect(new IfaAdapter(), 'ifa-fast-test'));
    assert.deepEqual(main.seen, [], 'no second generation after output had started');
  });
  main.server.close(); fast.server.close(); main.server.closeAllConnections(); fast.server.closeAllConnections();
});

test('a fast model that is not configured is refused, not guessed', async () => {
  await withEnv({ IFA_ALLOW_LOCAL_MODEL: 'on', IFA_LOCAL_CHAT_ENABLED: '1', IFA_FAST_MODEL_ID: '' }, async () => {
    await assert.rejects(collect(new IfaAdapter(), 'ifa-fast-test'), /configuration mismatch/);
  });
});
