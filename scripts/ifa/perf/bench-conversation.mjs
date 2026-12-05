#!/usr/bin/env node
// Drives ONE multi-turn conversation through a Bwenge chat endpoint and reports, per turn, the time to the first visible token
// and (when the model server is the stub in fake-llama.mjs) how many prompt tokens the model had to process versus reuse from
// its prompt cache. Use identical --turns and --reply-bytes against each endpoint to compare them under equivalent conditions.
//
//   JWT_SECRET=... node scripts/ifa/perf/bench-conversation.mjs --mode homepage --user <id> --base http://127.0.0.1:5055 --turns 6
//   --mode homepage  POST /api/ai/chat        (the main Bwenge chat; history items are {role,text})
//   --users a,b,c   alternate turns between several people, each with their own conversation (they share one model server)
//   --mode ifa       POST /api/ifa/local/stream (the admin /IFA page; history items are {role,content}); needs an ADMIN user
import jwt from 'jsonwebtoken';
const a = Object.fromEntries(process.argv.slice(2).reduce((acc, x, i, all) => (x.startsWith('--') ? [...acc, [x.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? 'true' : all[i + 1]]] : acc), []));
const MODE = a.mode ?? 'homepage', BASE = a.base ?? 'http://127.0.0.1:5055', STUB = a.stub ?? 'http://127.0.0.1:18080', TURNS = Number(a.turns ?? 6);
const QUESTIONS = ['Muraho! Sobanura mu magambo make icyo ari cyo photosynthesis.', 'Explain how plants use sunlight in simple English.', 'Quelle est la différence entre un nom et un verbe ?', 'Give me three study tips for exams.', 'Sobanura icyo inflation ari cyo.', 'Summarise what we discussed so far in two sentences.', 'Thanks! One last question: what is a hypothesis?', 'And what is a theory?'];
async function stubStats() { try { return await (await fetch(`${STUB}/stats`)).json(); } catch { return null; } }
async function readSse(res, onData) {
  const reader = res.body.getReader(), dec = new TextDecoder(); let buf = '';
  for (;;) { const { value, done } = await reader.read(); if (done) return; buf += dec.decode(value, { stream: true });
    let i; while ((i = buf.indexOf('\n\n')) >= 0) { const f = buf.slice(0, i); buf = buf.slice(i + 2); for (const l of f.split('\n')) if (l.startsWith('data:')) onData(l.slice(5).trim()); } }
}
const userIds = (a.users ?? a.user).split(',').filter(Boolean);
const tokens = userIds.map((u) => jwt.sign({ userId: u }, process.env.JWT_SECRET, { algorithm: 'HS256', issuer: 'bwenge', audience: 'bwenge-web', expiresIn: 900 }));
const histories = userIds.map(() => []); const rows = [];
for (let t = 0; t < TURNS; t++) for (let u = 0; u < userIds.length; u++) {
  const history = histories[u], q = QUESTIONS[(t + u) % QUESTIONS.length];
  const before = await stubStats(); const t0 = performance.now(); const sentAt = Date.now(); let first = null, answer = '', error = null;
  const res = MODE === 'ifa'
    ? await fetch(`${BASE}/api/ifa/local/stream`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens[u]}` }, body: JSON.stringify({ question: q, history: history.map((h) => ({ role: h.role, content: h.text })) }) })
    : await fetch(`${BASE}/api/ai/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens[u]}` }, body: JSON.stringify({ query: q, history }) });
  if (!res.ok) { rows.push({ turn: t + 1, user: u + 1, error: `HTTP ${res.status}` }); continue; }
  await readSse(res, (d) => { if (d === '[DONE]') return; try { const o = JSON.parse(d); if (o.type === 'error') error = o.message ?? o.error;
    const text = MODE === 'ifa' ? (o.type === 'delta' ? o.text : '') : (o.type === 'text' && !o.isThinking ? o.text : ''); if (text) { if (first === null) first = performance.now() - t0; answer += text; } } catch {} });
  const total = performance.now() - t0; const after = await stubStats();
  const rec = after && before && after.requests > before.requests ? after.perRequest.slice(-1)[0] : null;
  rows.push({ turn: t + 1, user: u + 1, ttft_ms: first === null ? null : Math.round(first), total_ms: Math.round(total), prompt_tokens: rec?.prompt ?? null, processed: rec?.processed ?? null, reused: rec?.reused ?? null, pre_model_ms: rec?.receivedAt ? rec.receivedAt - sentAt : null, history_msgs: history.length, error });
  history.push({ role: 'user', text: q }, { role: 'assistant', text: answer });
}
const good = rows.filter((r) => !r.error && r.ttft_ms !== null); const med = (xs) => xs.length ? [...xs].sort((x, y) => x - y)[Math.floor(xs.length / 2)] : null;
if (a.json === 'true') console.log(JSON.stringify({ mode: MODE, rows, median_ttft_ms: med(good.map((r) => r.ttft_ms)) }, null, 2));
else {
  console.log(`# ${MODE}: ${a.label ?? ''}  (${userIds.length} user${userIds.length > 1 ? 's' : ''}, ${TURNS} turns each)`);
  console.log('turn  user  history  prompt_tok  processed  reused  pre_model_ms  ttft_ms');
  for (const r of rows) console.log(r.error ? `${r.turn} u${r.user} ERROR ${r.error}` : `${String(r.turn).padStart(4)}  ${String(r.user).padStart(4)}  ${String(r.history_msgs).padStart(7)}  ${String(r.prompt_tokens).padStart(10)}  ${String(r.processed).padStart(9)}  ${String(r.reused).padStart(6)}  ${String(r.pre_model_ms).padStart(12)}  ${String(r.ttft_ms).padStart(7)}`);
  console.log(`median time before the model server receives the request: ${med(good.map((r) => r.pre_model_ms).filter((x) => x !== null))} ms; median time to first token: ${med(good.map((r) => r.ttft_ms))} ms; median prompt tokens processed: ${med(good.map((r) => r.processed))}; turns after the first: median ${med(good.filter((r) => r.turn > 1).map((r) => r.ttft_ms))} ms`);
}
