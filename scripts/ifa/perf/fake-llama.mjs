#!/usr/bin/env node
// Stand-in for llama-server, for measuring the APPLICATION around the model (never the model itself).
// Speaks the subset of the llama.cpp OpenAI-compatible API that Bwenge uses, with ONE slot like `-np 1`,
// a configurable prompt-processing rate, a configurable generation rate and a prefix-reuse prompt cache.
// FAKE_SLOTS=N models N prompt-cache slots (best-prefix slot, else least recently used); generation is still one at a time.
// cache_prompt defaults to TRUE when the request omits it, like recent llama.cpp builds (older builds defaulted to false).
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
const SLOTS = Number(process.env.FAKE_SLOTS ?? 1);   // prompt-cache slots, like `llama-server -np N`: each keeps one conversation's cache
const slots = Array.from({ length: SLOTS }, () => ({ prompt: '', used: 0 }));
let clock = 0;
let lastPrompt = '';
let lastBody = null;
const stats = { requests: 0, cacheHits: 0, promptTokensProcessed: 0, promptTokensReused: 0 };
const perRequest = [];   // {prompt, processed, reused} for each request, newest last (token counts are estimates: bytes / 3.5)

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
  if (req.method === 'GET' && req.url === '/stats') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ ...stats, busy, queued: waiting.length, perRequest })); }
  if (req.method !== 'POST' || !req.url.startsWith('/v1/chat/completions')) { res.statusCode = 404; return res.end(); }
  let raw = ''; for await (const c of req) raw += c;
  const receivedAt = Date.now();
  const body = JSON.parse(raw);
  lastBody = body;
  const prompt = (body.messages ?? []).map((m) => `${m.role}:${typeof m.content === 'string' ? m.content : JSON.stringify(m.content)}`).join('\n');
  let aborted = false; res.on('close', () => { aborted = true; });
  await acquire();
  try {
    if (aborted) return;
    stats.requests++;
    const total = tokensOf(prompt);
    // llama.cpp gives a request the slot whose cached prompt shares the longest prefix with it, else the least recently used slot.
    const pick = slots.reduce((best, sl) => { const c = commonPrefix(prompt, sl.prompt); return !best || c > best.c || (c === best.c && sl.used < best.sl.used) ? { sl, c } : best; }, null);
    const slot = pick.sl;
    const reused = body.cache_prompt !== false ? Math.min(total, tokensOf(prompt.slice(0, pick.c))) : 0;
    if (reused > 0) stats.cacheHits++;
    const toProcess = Math.max(1, total - reused);
    stats.promptTokensProcessed += toProcess; stats.promptTokensReused += reused;
    slot.prompt = prompt; slot.used = ++clock; lastPrompt = prompt;
    perRequest.push({ prompt: total, processed: toProcess, reused, receivedAt }); if (perRequest.length > 500) perRequest.shift();
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    await sleep((toProcess / PP_TPS) * 1000);                       // prompt processing
    const n = Math.min(body.max_tokens ?? REPLY_TOKENS, REPLY_TOKENS);
    const t0 = Date.now();
    for (let i = 0; i < n && !aborted; i++) {
      await sleep(1000 / GEN_TPS);
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: i === 0 ? { role: 'assistant', content: 'Mu' } : { content: ` w${i}` } }] })}\n\n`);
    }
    if (aborted) return;
    // The slot's cache now holds the prompt AND the answer it just generated, so a follow-up that repeats both reuses both
    // (approximation: real llama.cpp compares token sequences, and chat-template tokens between turns can differ slightly).
    slot.prompt = lastPrompt = prompt + '\nassistant:' + Array.from({ length: n }, (_, i) => (i === 0 ? 'Mu' : ` w${i}`)).join('');
    res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: total, completion_tokens: n }, timings: { predicted_per_second: GEN_TPS, prompt_per_second: PP_TPS, predicted_ms: Date.now() - t0 } })}\n\n`);
    res.write('data: [DONE]\n\n'); res.end();
  } finally { release(); }
});
server.listen(PORT, '127.0.0.1', () => console.log(`fake-llama on 127.0.0.1:${PORT} alias=${ALIAS} PP=${PP_TPS} t/s GEN=${GEN_TPS} t/s reply=${REPLY_TOKENS} tokens (STUB: not model performance)`));
