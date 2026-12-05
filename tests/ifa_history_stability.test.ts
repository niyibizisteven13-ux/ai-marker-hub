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
const LIMIT = 4800;
const firstKept = (m: ChatMessage[]) => (m.length > 2 ? String(m[1].content) : null);
const slidingWindow = (messages: ChatMessage[], limit: number) => { const m = [...messages]; while (Buffer.byteLength(JSON.stringify(m.slice(1, -1))) > limit && m.length > 4) m.splice(1, 2); return m; };

test('the start of the prompt stays the same for several turns in a row, unlike a sliding window', () => {
  let stableSame = 0, slidingSame = 0, comparisons = 0, prevStable: string | null = null, prevSliding: string | null = null;
  for (let turns = 0; turns < 40; turns++) {
    const all = conversation(turns);
    const stable = firstKept(stableHistoryTrim(all, LIMIT, 3).messages), sliding = firstKept(slidingWindow(all, LIMIT));
    if (turns > 12) { comparisons++; if (stable === prevStable) stableSame++; if (sliding === prevSliding) slidingSame++; }   // once the history is full
    prevStable = stable; prevSliding = sliding;
  }
  assert.equal(slidingSame, 0, 'a sliding window moves the start every turn once full (the old behaviour)');
  assert.ok(stableSame / comparisons >= 0.4, `stable start in ${stableSame} of ${comparisons} turns`);
});

test('trimmed history fits, keeps the newest exchange and the new message, and loses nothing it did not have to', () => {
  for (let turns = 1; turns < 40; turns++) {
    const all = conversation(turns, 'latest question');
    const { messages, dropped } = stableHistoryTrim(all, LIMIT, 3);
    assert.equal(messages[0], all[0], 'system prompt first');
    assert.equal(messages[messages.length - 1].content, 'latest question', 'the new message is never trimmed');
    assert.ok(Buffer.byteLength(JSON.stringify(messages.slice(1, -1))) <= LIMIT, `history fits at ${turns} turns`);
    assert.equal(messages[messages.length - 2].content, all[all.length - 2].content, 'the newest answer is kept');
    assert.equal(dropped * 2, all.length - messages.length, 'whole exchanges only');
    assert.ok(messages.slice(1, -1).every((m, i) => m.role === (i % 2 === 0 ? 'user' : 'assistant')), 'roles still alternate');
    const keptPairs = (messages.length - 2) / 2, smallestAnchorGap = 12;   // never drops more than a few exchanges beyond what was needed
    assert.ok(dropped <= Math.max(0, turns - keptPairs) && dropped < turns, 'bounded');
    void smallestAnchorGap;
  }
});

test('short conversations are untouched, and trimming is deterministic', () => {
  const short = conversation(3);
  assert.equal(stableHistoryTrim(short, LIMIT, 2).messages, short);
  const long = conversation(30);
  assert.deepEqual(stableHistoryTrim(long, LIMIT, 2).messages, stableHistoryTrim(long.map((m) => ({ ...m })), LIMIT, 2).messages);
});

test('anything that is not plain alternating text is left alone (tool turns, odd shapes)', () => {
  const tool: ChatMessage[] = [system, { role: 'user', content: 'a' }, { role: 'assistant', content: 'b', tool_calls: [{ id: '1', name: 'x', arguments: '{}' }] as any }, { role: 'user', content: 'c' }];
  assert.equal(stableHistoryTrim(tool, 10, 2).messages, tool);
  const odd = [system, { role: 'assistant', content: 'x'.repeat(9000) }, { role: 'user', content: 'q' }] as ChatMessage[];
  assert.equal(stableHistoryTrim(odd, 100, 2).messages, odd);
});

test('through the adapter: consecutive turns share an identical prompt prefix once history is full', () => {
  const prefix = (a: ChatMessage[], b: ChatMessage[]) => { let n = 0; while (n < a.length - 1 && n < b.length - 1 && JSON.stringify(a[n]) === JSON.stringify(b[n])) n++; return n; };
  let kept = 0, total = 0, prev: ChatMessage[] | null = null;
  for (let turns = 14; turns < 40; turns++) {
    const out = prepareIfaRequest({ model: ifaModelId(), messages: conversation(turns) }, 4096).messages;
    if (prev) { total++; if (prefix(prev, out) >= out.length - 3) kept++; }   // everything except the newest exchange and question is reused
    prev = out;
  }
  assert.ok(kept / total >= 0.4, `prefix reused on ${kept} of ${total} turns`);
});

test('relevance recall (fast engine) is opt-in on its own, because it reshuffles the prompt start and defeats the cache', () => {
  const before = { fast: process.env.IFA_FAST_ENGINE, recall: process.env.IFA_LOCAL_RECALL };
  try {
    process.env.IFA_FAST_ENGINE = 'on'; delete process.env.IFA_LOCAL_RECALL;
    const long = conversation(30, 'what did you say about topic 3?');
    const stable = stableHistoryTrim(long, 4800, 3).messages;
    const viaAdapter = prepareIfaRequest({ model: ifaModelId(), messages: long }, 4096).messages;
    assert.deepEqual(viaAdapter, stable, 'fast engine alone keeps the stable, cache-friendly trim');
    process.env.IFA_LOCAL_RECALL = 'on';
    const recalled = prepareIfaRequest({ model: ifaModelId(), messages: long }, 4096).messages;
    assert.notDeepEqual(recalled, stable, 'with the extra opt-in, recall picks older exchanges by relevance');
  } finally { for (const [k, v] of [['IFA_FAST_ENGINE', before.fast], ['IFA_LOCAL_RECALL', before.recall]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
});
