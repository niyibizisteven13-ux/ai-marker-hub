import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const studio = read('src/components/CreateStudio.tsx');
const message = read('src/components/ChatMessage.tsx');
const app = read('src/App.tsx');

// These are source checks for decisions that cannot be unit tested without a browser. The behaviour itself was exercised in a real
// browser with scripts/qa/composer/composer-qa.cjs (see docs/COMPOSER_REDESIGN.md).

test('composer is about 768px wide, rounded 28px, flat, and measured so it never covers the last answer', () => {
  assert.match(studio, /pointer-events-auto relative mx-auto w-full max-w-3xl/);
  assert.match(studio, /rounded-\[28px\]/);
  assert.doesNotMatch(studio, /bw-glass-composer[^"]*shadow-\[/, 'no drop shadow on the composer');
  assert.match(studio, /new ResizeObserver\(read\)/);
  assert.match(studio, /paddingBottom: sizes\.footer \+/, 'the conversation reserves the measured composer height');
});

test('the greeting and composer are centred together before the first message, then the composer moves to the bottom', () => {
  assert.match(studio, /composerCentered\(messages\.length\)/);
  assert.match(studio, /bottom: centered \? centeredBottom : 0/);
  assert.match(studio, /transition-\[bottom\]/);
  assert.match(studio, /motion-reduce:transition-none/);
});

test('one primary button: stop while generating, send with content, dictation when empty; the draft is never sent mid-generation', () => {
  assert.match(studio, /view\.primary === 'stop'/);
  assert.match(studio, /if \(isTyping \|\| !online\) return;/);
  assert.match(studio, /aria-label=\{speech\.listening \? 'Stop voice input' : 'Dictate message'\}/);
});

test('scrolling: a wheel-up gesture stops auto-follow at once, and a round button returns to the latest message', () => {
  assert.match(studio, /e\.deltaY < 0\) stickToBottomRef\.current = false/);
  assert.match(studio, /Date\.now\(\) < userScrollUntil\.current\) return;/);
  assert.match(studio, /aria-label="Scroll to latest message"/);
});

test('answer actions: copy, rate, read aloud, regenerate, share, more', () => {
  for (const label of ['title="Copy"', 'title="Try again"', 'title="Good response"', 'title="Bad response"', "'Read aloud'", 'title="Share"', 'title="More options"']) assert.ok(message.includes(label), label);
});

test('stopping keeps the partial answer as a normal message instead of replacing it with an error card', () => {
  assert.match(app, /if \(stopped && message\.text\?\.trim\(\)\) return \{ \.\.\.message, isStreaming: false, isWaiting: false, stopped: false, errorKind: undefined \}/);
});
