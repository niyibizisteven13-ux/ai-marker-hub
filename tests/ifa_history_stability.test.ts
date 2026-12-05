import test from 'node:test';
import assert from 'node:assert/strict';
import { stableHistoryTrim } from '../server/services/ai/providers/ifaHistory.js';
import { prepareIfaRequest } from '../server/services/ai/providers/ifaAdapter.js';
import { ifaModelId } from '../server/services/ai/router/ifaPolicy.js';
import type { ChatMessage } from '../server/services/ai/types.js';

// llama.cpp only reuses the unchanged START of a prompt. These tests check that history trimming keeps the start stable
// across turns, which is what makes follow-up messages fast. A sliding window fails this on every turn.
const system: ChatMessage = { role: 'system', content: 'You are IFA.' };
const turn = (i: number): ChatMessage[] => [{ role: 'user', content: `Question ${i}: ${'tell me more about topic '.repeat(8)}${i}` }, { role: 'assistant', content: `Answer ${i}: ${'here is a fairly detailed explanation. '.repeat(14)}${i}` }];
const conversation = (turns: number, ask = 'next question') => [system, ...Array.from({ length: turns }, (_, i) => turn(i)).flat(), { role: 'user', content: ask } as ChatMessage];
const CAP = 3200, KEEP = 1000;   // the defaults: grow to 3.2 KB, then keep the newest 1 KB
const firstKept = (m: ChatMessage[]) => (m.length > 2 ? String(m[1].content) : null);
const slidingWindow = (messages: ChatMessage[], limit: number) => { const m = [...messages]; while (Buffer.byteLength(JSON.stringify(m.slice(1, -1))) > limit && m.length > 4) m.splice(1, 2); return m; };

test('the start of the prompt stays the same for most turns, unlike a sliding window', () => {
  let stableSame = 0, slidingSame = 0, comparisons = 0, prevStable: string | null = null, prevSliding: string | null = null;
  for (let turns = 0; turns < 40; turns++) {
    const all = conversation(turns);
    const stable = firstKept(stableHistoryTrim(all, CAP, KEEP).messages), sliding = firstKept(slidingWindow(all, 4800));
    if (turns > 12) { comparisons++; if (stable === prevStable) stableSame++; if (sliding === prevSliding) slidingSame++; }   // once the history is full
    prevStable = stable; prevSliding = sliding;
  }
  assert.equal(slidingSame, 0, 'a sliding window moves the start every turn once full (the old behaviour)');
  assert.ok(stableSame / comparisons >= 0.4, `stable start in ${stableSame} of ${comparisons} turns`);
});

test('trimmed history fits, keeps the newest exchange and the new message, and loses nothing it did not have to', () => {
  for (let turns = 1; turns < 40; turns++) {
    const all = conversation(turns, 'latest question');
    const { messages, dropped } = stableHistoryTrim(all, CAP, KEEP);
    assert.equal(messages[0], all[0], 'system prompt first');
    assert.equal(messages[messages.length - 1].content, 'latest question', 'the new message is never trimmed');
    assert.ok(Buffer.byteLength(JSON.stringify(messages.slice(1, -1))) <= CAP, `history fits at ${turns} turns`);
    assert.equal(messages[messages.length - 2].content, all[all.length - 2].content, 'the newest answer is kept');
    assert.equal(dropped * 2, all.length - messages.length, 'whole exchanges only');
    assert.ok(messages.slice(1, -1).every((m, i) => m.role === (i % 2 === 0 ? 'user' : 'assistant')), 'roles still alternate');
    assert.ok(dropped < turns || turns === 0, 'the newest exchange is always kept');
  }
});

test('short conversations are untouched, and trimming is deterministic', () => {
  const short = conversation(3);
  assert.equal(stableHistoryTrim(short, CAP, KEEP).messages, short);
  const long = conversation(30);
  assert.deepEqual(stableHistoryTrim(long, CAP, KEEP).messages, stableHistoryTrim(long.map((m) => ({ ...m })), CAP, KEEP).messages);
});

test('anything that is not plain alternating text is left alone (tool turns, odd shapes)', () => {
  const tool: ChatMessage[] = [system, { role: 'user', content: 'a' }, { role: 'assistant', content: 'b', tool_calls: [{ id: '1', name: 'x', arguments: '{}' }] as any }, { role: 'user', content: 'c' }];
  assert.equal(stableHistoryTrim(tool, 10, 5).messages, tool);
  const odd = [system, { role: 'assistant', content: 'x'.repeat(9000) }, { role: 'user', content: 'q' }] as ChatMessage[];
  assert.equal(stableHistoryTrim(odd, 100, 50).messages, odd);
});

test('through the adapter: consecutive turns share an identical prompt prefix once history is full', () => {
  const prefix = (a: ChatMessage[], b: ChatMessage[]) => { let n = 0; while (n < a.length - 1 && n < b.length - 1 && JSON.stringify(a[n]) === JSON.stringify(b[n])) n++; return n; };
  let kept = 0, total = 0, prev: ChatMessage[] | null = null;
  for (let turns = 14; turns < 40; turns++) {
    const out = prepareIfaRequest({ model: ifaModelId(), messages: conversation(turns) }, 4096).messages;
    if (prev) { total++; if (prefix(prev, out) >= out.length - 3) kept++; }   // everything except the newest exchange and question is reused
    prev = out;
  }
  assert.ok(kept / total >= 0.6, `prefix reused on ${kept} of ${total} turns`);
});

test('relevance recall (fast engine) is opt-in on its own, because it reshuffles the prompt start and defeats the cache', () => {
  const before = { fast: process.env.IFA_FAST_ENGINE, recall: process.env.IFA_LOCAL_RECALL };
  try {
    process.env.IFA_FAST_ENGINE = 'on'; delete process.env.IFA_LOCAL_RECALL;
    const long = conversation(30, 'please remind me about the zebrafish habitat');
    (long[1 + 2 * 3] as { content: string }).content = 'Question 3: tell me about the zebrafish habitat';   // one old exchange is the only one that mentions it
    const stable = stableHistoryTrim(long, 3200, 1000).messages;
    const viaAdapter = prepareIfaRequest({ model: ifaModelId(), messages: long }, 4096).messages;
    assert.deepEqual(viaAdapter, stable, 'fast engine alone keeps the stable, cache-friendly trim');
    process.env.IFA_LOCAL_RECALL = 'on';
    const recalled = prepareIfaRequest({ model: ifaModelId(), messages: long }, 4096).messages;
    assert.notDeepEqual(recalled, stable, 'with the extra opt-in, recall picks older exchanges by relevance');
  } finally { for (const [k, v] of [['IFA_FAST_ENGINE', before.fast], ['IFA_LOCAL_RECALL', before.recall]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
});

test('cuts are rare, keep the newest exchanges, and replay is fast even for a very long conversation', () => {
  let cuts = 0, prev = -1;
  for (let turns = 1; turns <= 60; turns++) { const d = stableHistoryTrim(conversation(turns), CAP, KEEP).dropped; if (d !== prev && prev !== -1 && turns > 15) cuts++; prev = d; }
  assert.ok(cuts <= 30, `${cuts} cuts in 45 turns`);                                    // a sliding window would "cut" on every one of them
  const long = conversation(100);                                                       // the browser sends up to 100 exchanges
  const t0 = performance.now(); for (let i = 0; i < 50; i++) stableHistoryTrim(long, CAP, KEEP); const ms = (performance.now() - t0) / 50;
  assert.ok(ms < 5, `${ms.toFixed(2)} ms per call`);
  const cut = stableHistoryTrim(long, CAP, KEEP).messages;
  assert.ok(Buffer.byteLength(JSON.stringify(cut.slice(1, -1))) <= CAP);
  assert.equal(cut[cut.length - 2].content, long[long.length - 2].content);
});

test('one exchange larger than the cap is dropped rather than sent', () => {
  const huge: ChatMessage[] = [system, { role: 'user', content: 'x'.repeat(9000) }, { role: 'assistant', content: 'y'.repeat(100) }, { role: 'user', content: 'q' }];
  assert.deepEqual(stableHistoryTrim(huge, CAP, KEEP).messages, [system, huge[3]]);
});
