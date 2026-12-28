import { describe, expect, it } from 'vitest'; import { depthOf, noAddress, smallTalk } from './talk.js';
describe('what was typed', () => {
  it('answers a hello with a hello, and leaves anything more to the AI', () => {
    for (const q of ['hi', 'Hello!', 'okay', 'thanks bro', 'good morning', 'who are you?', 'Bonjour', 'muraho']) expect([q, !!smallTalk(q)]).toEqual([q, true]);
    for (const q of ['hi, is gold up?', 'okay do it', 'thanks, now draw levels', 'yes', 'no', 'good entry?']) expect([q, smallTalk(q)]).toEqual([q, null]);
    expect(smallTalk('okay', 'Shall I set the alert?')).toBeNull(); expect(smallTalk('hi')).not.toMatch(/\d/);
  });
  it('knows a simple question from a deep one', () => {
    for (const q of ['where is support?', 'is it closed?', 'first target?', 'briefly, why is gold falling today']) expect([q, depthOf(q)]).toEqual([q, 'short']);
    for (const q of ['why is gold falling today', 'should I buy now']) expect([q, depthOf(q)]).toEqual([q, 'normal']);
    for (const q of ['analyse gold in detail', 'compare a buy and a sell here', 'Look at the trend, the news and my last trades, and tell me what I should do and what would prove it wrong']) expect([q, depthOf(q)]).toEqual([q, 'deep']);
  });
  it('takes addresses out, with the numbers in them', () => { expect(noAddress('alert at my email joe13@example.com')).toBe('alert at my email my email'); expect(noAddress('see https://x.y/3600 now')).toBe('see a link now'); });
});
