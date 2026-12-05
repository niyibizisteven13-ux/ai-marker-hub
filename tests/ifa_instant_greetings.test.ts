import test from 'node:test';
import assert from 'node:assert/strict';
import { ifaInstantReply } from '../server/services/ai/router/ifaPerformance.js';

// Exact greetings are answered without the model (IFA_INSTANT_GREETINGS), so a slow or unavailable model cannot break "Hi".
// With tools off (the greeting-only mode) nothing else may be answered this way.
test('exact greetings get an instant reply in English, Kinyarwanda and French', () => {
  for (const g of ['Hi', 'hello', 'Hey!', 'Muraho', 'mwaramutse.', 'Mwiriwe', 'Bonjour', 'salut!', 'Bonsoir'])
    assert.equal(typeof ifaInstantReply(g, false), 'string', g);
  assert.match(String(ifaInstantReply('Hi', false)), /How can I help/); assert.match(String(ifaInstantReply('Muraho', false)), /Nabafasha/); assert.match(String(ifaInstantReply('Bonjour', false)), /Comment puis-je/);
});

test('in greeting-only mode nothing but an exact greeting is answered without the model', () => {
  for (const q of ['2+2', 'calculate 12*7', 'Hi there, can you explain photosynthesis?', 'Hello world program in python', 'What is inflation?', 'Hi, what is the news today?', 'hello hello', '', '   '])
    assert.equal(ifaInstantReply(q, false), null, JSON.stringify(q));
});
