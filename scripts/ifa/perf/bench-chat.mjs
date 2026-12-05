#!/usr/bin/env node
// Measures time-to-first-token and total time for one chat message, three ways, and reports median/p95:
//   direct   -> llama-server (or the stub) on 127.0.0.1:18080
//   backend  -> Bwenge POST /api/ai/chat (full pipeline: auth, usage checks, memory, prompt, adapter, SSE)
// The difference backend - direct is the overhead the application adds. Run against a real llama-server
// for model speed, or against fake-llama.mjs to isolate application overhead.
//
//   JWT_SECRET=... node scripts/ifa/perf/bench-chat.mjs --user <userId> [--reps 8] [--concurrency 1] [--base http://127.0.0.1:5055]
//   --users a,b,c  rotate requests across several users (queue fairness is per user)
//   --message "text"  --history N (prior turns of ~300 chars each)  --label name  --json
import jwt from 'jsonwebtoken';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? 'true' : all[i + 1]]] : a), []));
const BASE = args.base ?? 'http://127.0.0.1:5055';
const DIRECT = args.direct ?? 'http://127.0.0.1:18080';
const REPS = Number(args.reps ?? 8), CONC = Number(args.concurrency ?? 1), HISTORY = Number(args.history ?? 0);
const MESSAGE = args.message ?? 'Muraho! Sobanura mu magambo make icyo ari cyo photosynthesis.';
const userIds = (args.users ?? args.user ?? '').split(',').filter(Boolean);
const authTokens = userIds.map((u) => jwt.sign({ userId: u }, process.env.JWT_SECRET, { algorithm: 'HS256', issuer: 'bwenge', audience: 'bwenge-web', expiresIn: 600 }));
const token = authTokens[0] ?? null;
let nextToken = 0;   // requests rotate through --users so concurrent requests come from different people
const pct = (xs, p) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]; };
const summary = (xs) => ({ n: xs.length, p50: pct(xs, 50), p95: pct(xs, 95), max: Math.max(...xs, 0) });
const history = Array.from({ length: HISTORY }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `Turn ${i}: ${'lorem ipsum dolor sit amet '.repeat(11)}`.slice(0, 300) }));

async function readSse(res, onData) {
  const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
  for (;;) { const { value, done } = await reader.read(); if (done) return; buf += dec.decode(value, { stream: true });
    let i; while ((i = buf.indexOf('\n\n')) >= 0) { const frame = buf.slice(0, i); buf = buf.slice(i + 2); for (const l of frame.split('\n')) if (l.startsWith('data:')) onData(l.slice(5).trim()); } }
}

async function oneDirect() {
  const t0 = performance.now(); let first = null, tokens = 0;
  const res = await fetch(`${DIRECT}/v1/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'ifa-afrique-4b', stream: true, cache_prompt: true, max_tokens: 512, messages: [{ role: 'system', content: 'You are Bwenge IFA.' }, ...history.map((h) => ({ role: h.role, content: h.text })), { role: 'user', content: MESSAGE }] }) });
  const headers = performance.now() - t0;
  await readSse(res, (d) => { if (d === '[DONE]') return; try { const o = JSON.parse(d); if (o.choices?.[0]?.delta?.content) { tokens++; if (first === null) first = performance.now() - t0; } } catch {} });
  return { headers, first, total: performance.now() - t0, tokens, ok: first !== null };
}
async function oneBackend() {
  const t0 = performance.now(); let firstEvent = null, first = null, tokens = 0, error = null;
  const res = await fetch(`${BASE}/api/ai/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authTokens[nextToken++ % authTokens.length]}` }, body: JSON.stringify({ query: MESSAGE, history }) });
  const headers = performance.now() - t0;
  if (!res.ok) return { ok: false, headers, error: `HTTP ${res.status}` };
  await readSse(res, (d) => { if (firstEvent === null) firstEvent = performance.now() - t0; if (d === '[DONE]') return; try { const o = JSON.parse(d); if (o.type === 'error') error = o.message; if (o.type === 'text' && !o.isThinking && o.text) { tokens++; if (first === null) first = performance.now() - t0; } } catch {} });
  return { headers, firstEvent, first, total: performance.now() - t0, tokens, ok: first !== null, error };
}

async function run(name, fn) {
  const rows = []; let next = 0;
  await Promise.all(Array.from({ length: CONC }, async () => { while (next < REPS) { next++; try { rows.push(await fn()); } catch (e) { rows.push({ ok: false, error: String(e.message ?? e) }); } } }));
  const good = rows.filter((r) => r.ok);
  const errors = {}; for (const r of rows) if (!r.ok) errors[r.error ?? 'unknown'] = (errors[r.error ?? 'unknown'] ?? 0) + 1;
  return { name, requests: rows.length, failures: rows.length - good.length, errors, firstError: rows.find((r) => !r.ok)?.error ?? null,
    headers_ms: summary(good.map((r) => r.headers)), first_event_ms: good[0]?.firstEvent !== undefined ? summary(good.map((r) => r.firstEvent)) : undefined,
    ttft_ms: summary(good.map((r) => r.first)), total_ms: summary(good.map((r) => r.total)), tokens_per_reply: good.length ? Math.round(good.reduce((a, r) => a + r.tokens, 0) / good.length) : 0 };
}

const out = { label: args.label ?? '', reps: REPS, concurrency: CONC, history_turns: HISTORY, message_chars: MESSAGE.length, results: [] };
if (args.skipDirect !== 'true') out.results.push(await run('direct', oneDirect));
if (token) out.results.push(await run('backend', oneBackend));
if (args.json === 'true') console.log(JSON.stringify(out, null, 2));
else { console.log(`# ${out.label} reps=${REPS} concurrency=${CONC} history=${HISTORY}`); for (const r of out.results) { const f = (s) => (s ? `p50=${s.p50?.toFixed(0)} p95=${s.p95?.toFixed(0)}` : '-'); console.log(`${r.name.padEnd(8)} ok=${r.requests - r.failures}/${r.requests}  ttft_ms ${f(r.ttft_ms)}  total_ms ${f(r.total_ms)}  tokens/reply=${r.tokens_per_reply}${r.failures ? '  errors=' + JSON.stringify(r.errors) : ''}`); } }
