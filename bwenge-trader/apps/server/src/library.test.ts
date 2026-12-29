import { describe, expect, it } from 'vitest';
import { AGENT_EXAM } from './agentExam.js';
import { emptyRun, type RunState } from '@bwenge/core';
import { createAnalyst } from './ai.js';
import { createLite, type LiteTurn } from './lite.js';
import { findFacts, LIBRARY, lookUp, strangeNames, UNKNOWN } from './library.js';

const about = (q: string, h: LiteTurn[] = []) => lookUp(q, h).facts[0]?.text ?? '';
const soros: LiteTurn[] = [{ role: 'user', text: 'who is george soros' }, { role: 'assistant', text: about('who is george soros') }];
/** A model that notes what it was asked, and says one thing. */
const setUp = async (say: string) => {
  const asked: string[] = []; const f = (async (u: string, i?: { body?: string }) => { if (!String(u).includes('/chat/')) return new Response('{}'); asked.push(JSON.parse(i!.body!).messages.at(-1).content); return new Response(say.match(/\S+\s*/g)!.map((p) => `data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`).join('') + 'data: [DONE]\n\n'); }) as unknown as typeof fetch;
  const lite = createLite({ url: 'http://x', fetcher: f, checkMs: 1e9 }), run = { ...emptyRun('M15'), updatedAt: Date.UTC(2026, 6, 15, 13), price: 2403.7, trends: { H4: 'up', H1: 'up', M15: 'up' }, bias: 'up' } as unknown as RunState, ai = createAnalyst({ apiKey: 'none', getRun: () => run, now: () => Date.UTC(2026, 6, 15, 13) }); await lite.check();
  return { asked, ask: async (q: string, h: LiteTurn[] = []) => { try { return (await ai.lite(lite, q, h, 'XAUUSD', 'u', { agent: true })).answer; } finally { lite.stop(); } } };
};
describe('the library', () => {
  it('answers the plain questions people ask, however they type them', () => {
    for (const [q, right] of [['who is most successful forex trader', /Soros/], ['who is the most succesful forex trader in the world?', /1992/], ['best trader ever', /Soros/], ['who created bitcoin', /Satoshi/], ['what is forex', /one currency for another/], ['when is the next halving', /2028/], ['why did bitcoin crash in 2022', /FTX/], ['what happened in 2008', /Lehman/], ['what is xrp', /Ripple/], ['what moves eurusd', /interest rates/], ['is forex a scam', /fixed or guaranteed/], ['how much do forex traders make', /no honest average/]] as Array<[string, RegExp]>) { const r = lookUp(q); expect(r.whole, q).toBe(true); expect(r.facts[0]!.text, q).toMatch(right); }
  });
  it('leaves everything about this moment to the chart', () => { for (const q of ['what is gold doing', 'how is gold', 'what is the trend', 'what is solana price', 'best crypto to buy now', 'should i buy gold', 'draw levels', 'who are you', 'who is buying gold', 'where is the order book?', 'any news on bitcoin today']) expect(lookUp(q).whole || lookUp(q).unknown, q).toBe(false); });
  it('takes no request away from the tools', () => { for (const [q] of AGENT_EXAM) { const r = lookUp(q); expect(r.whole || r.unknown, q).toBe(false); } });
  it('says so when it does not know a person', () => { for (const q of ['who is John Carter', 'tell me about the trader Peter Vandermolen', 'net worth of peter vandermolen']) expect(lookUp(q).unknown, q).toBe(true); for (const q of ['tell me about the Federal Reserve', 'tell me about gold', 'who is winning, buyers or sellers']) expect(lookUp(q).unknown, q).toBe(false); });
  it('follows the talk, and lets go when the subject changes', () => {
    for (const q of ['how much did he make', 'and in which year?', 'when was that', 'tell me more', 'why?']) { const r = lookUp(q, soros); expect(r.back, q).toBe(true); expect(r.facts[0]!.text, q).toMatch(/Quantum/); }
    for (const q of ['is gold up', 'draw levels', 'leave that, how does the chart look?', 'why is it falling today']) expect(lookUp(q, soros).facts, q).toEqual([]);
  });
  it('puts two markets side by side', () => { const r = lookUp('difference between bitcoin and ethereum'); expect(r.facts).toHaveLength(2); expect(r.whole).toBe(false); });
  it('has no text twice, none that is too long, and none that promises', () => { expect(new Set(LIBRARY.map((f) => f.text)).size).toBe(LIBRARY.length); for (const f of LIBRARY) { expect(f.text.length, f.text.slice(0, 40)).toBeLessThan(760); expect(f.text).not.toMatch(/you (?:should|must) buy|guaranteed profit is|—/); } });
  it('is quick, also with a long question', () => { const t = Date.now(); for (let i = 0; i < 50; i++) findFacts('who is the most successful trader '.repeat(60)); expect(Date.now() - t).toBeLessThan(2_000); });
});
describe('in the chat', () => {
  it('says the text itself, without the model', async () => { const s = await setUp('Nonsense.'); expect(await s.ask('who is most successful forex trader')).toMatch(/George Soros/); expect(s.asked).toEqual([]); });
  it('does not guess about a stranger', async () => { const s = await setUp('Nonsense.'); expect(await s.ask('who is John Carter')).toBe(UNKNOWN); expect(s.asked).toEqual([]); });
  it('gives the model the facts of the talk, and not the chart', async () => { const s = await setUp('About $1 billion.'); expect(await s.ask('how much did he make', soros)).toBe('About $1 billion.'); expect(s.asked[0]).toMatch(/CHECKED FACTS[\s\S]*Quantum/); expect(s.asked[0]).not.toMatch(/TRENDS/); });
  it('stops a name nobody gave', async () => { expect(strangeNames('It was done by Martin Kessler in London', 'George Soros')).toEqual(['Martin Kessler']); expect(strangeNames('The bank fell in 1994.', 'In February 1995')).toEqual(['1994']); expect(strangeNames('In 1995 it lost $2000.', 'In February 1995')).toEqual([]); expect(strangeNames('It was done by George Soros', 'George Soros')).toEqual([]); const s = await setUp('It was his partner Martin Kessler who did it.'); const said = await s.ask('did he do it alone', soros); expect(said).not.toMatch(/Kessler/); expect(said.length).toBeGreaterThan(8); const y = await setUp('1994.'); expect(await y.ask('when was that', soros)).toMatch(/1992/); expect(s.asked.length).toBe(2); });
});
