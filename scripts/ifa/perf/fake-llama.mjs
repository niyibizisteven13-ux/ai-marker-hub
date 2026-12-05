#!/usr/bin/env node
// Stand-in for llama-server, for measuring the APPLICATION around the model (never the model itself).
// Speaks the subset of the llama.cpp OpenAI-compatible API that Bwenge uses, with ONE slot like `-np 1`,
// a configurable prompt-processing rate, a configurable generation rate and a prefix-reuse prompt cache.
// Every number it produces is a function of the settings below, so results must be reported as
// "stub with PP=<n> t/s, GEN=<n> t/s", not as inference performance.
//
//   FAKE_PORT=18080 FAKE_PP_TPS=40 FAKE_GEN_TPS=5 FAKE_REPLY_TOKENS=60 node scripts/ifa/perf/fake-llama.mjs
import http from 'node:http';

const PORT = Number(process.env.FAKE_PORT ?? 18080);
const PP_TPS = Number(process.env.FAKE_PP_TPS ?? 40);        // prompt tokens processed per second (assumed)
const GEN_TPS = Number(process.env.FAKE_GEN_TPS ?? 5);       // generated tokens per second (assumed)
const REPLY_TOKENS = Number(process.env.FAKE_REPLY_TOKENS ?? 60);
const ALIAS = process.env.FAKE_ALIAS ?? 'ifa-afrique-4b';
const N_CTX = Number(process.env.FAKE_CTX ?? 4096);
const tokensOf = (s) => Math.max(1, Math.ceil(Buffer.byteLength(s) / 3.5));   // crude: ~3.5 bytes per token
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let busy = false;
const waiting = [];
let lastPrompt = '';
let lastBody = null;
const stats = { requests: 0, cacheHits: 0, promptTokensProcessed: 0, promptTokensReused: 0 };

async function acquire() {
  if (!busy) { busy = true; return; }
  await new Promise((resolve) => waiting.push(resolve));
}
function release() { const next = waiting.shift(); if (next) next(); else busy = false; }
const commonPrefix = (a, b) => { let i = 0; const n = Math.min(a.length, b.length); while (i < n && a[i] === b[i]) i++; return i; };

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && (req.url === '/health' || req.url === '/v1/models')) {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/health') return res.end('{"status":"ok"}');
    return res.end(JSON.stringify({ data: [{ id: ALIAS, meta: { n_ctx: N_CTX } }] }));
  }
  if (req.method === 'GET' && req.url === '/last') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify(lastBody)); }
  if (req.method === 'GET' && req.url === '/stats') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ ...stats, busy, queued: waiting.length })); }
  if (req.method !== 'POST' || !req.url.startsWith('/v1/chat/completions')) { res.statusCode = 404; return res.end(); }
  let raw = ''; for await (const c of req) raw += c;
  const body = JSON.parse(raw);
  lastBody = body;
  const prompt = (body.messages ?? []).map((m) => `${m.role}:${typeof m.content === 'string' ? m.content : JSON.stringify(m.content)}`).join('\n');
  let aborted = false; res.on('close', () => { aborted = true; });
  await acquire();
  try {
    if (aborted) return;
    stats.requests++;
    const total = tokensOf(prompt);
    const reused = body.cache_prompt ? Math.min(total, tokensOf(prompt.slice(0, commonPrefix(prompt, lastPrompt)))) : 0;
    if (reused > 0) stats.cacheHits++;
    const toProcess = Math.max(1, total - reused);
    stats.promptTokensProcessed += toProcess; stats.promptTokensReused += reused;
    lastPrompt = prompt;
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    await sleep((toProcess / PP_TPS) * 1000);                       // prompt processing
    const n = Math.min(body.max_tokens ?? REPLY_TOKENS, REPLY_TOKENS);
    const t0 = Date.now();
    for (let i = 0; i < n && !aborted; i++) {
      await sleep(1000 / GEN_TPS);
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: i === 0 ? { role: 'assistant', content: 'Mu' } : { content: ` w${i}` } }] })}\n\n`);
    }
    if (aborted) return;
    res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: total, completion_tokens: n }, timings: { predicted_per_second: GEN_TPS, prompt_per_second: PP_TPS, predicted_ms: Date.now() - t0 } })}\n\n`);
    res.write('data: [DONE]\n\n'); res.end();
  } finally { release(); }
});
server.listen(PORT, '127.0.0.1', () => console.log(`fake-llama on 127.0.0.1:${PORT} alias=${ALIAS} PP=${PP_TPS} t/s GEN=${GEN_TPS} t/s reply=${REPLY_TOKENS} tokens (STUB: not model performance)`));
