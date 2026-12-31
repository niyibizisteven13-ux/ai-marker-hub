import { describe, expect, it } from 'vitest';
import type { Timeframe } from '@bwenge/engine';
import { createAnalyst, type AiOptions } from './ai.js';
import { faultsOf } from './answerCheck.js';
import { around, CASES, factsAt, snapshot, type CaseName } from './askSnapshots.js';
import { asStream } from './asStream.testutil.js';
import type { Lite, LiteAsk } from './lite.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { route } from './liteAgent.js';
import { factsOf, headOf, sayFacts } from './marketFacts.js';
import { METHODS } from './methods.js';
import { createThesisDesk } from './thesisDesk.js';

/** The free AI, saying what the test tells it to. */
const ai = (say: string, got: LiteAsk[] = []): Lite => ({ ready: () => true, spent: () => false, counted: () => {}, pick: async () => ({ text: '{"tools":[]}', spent: { input: 0, output: 0 } }), ask: async (x: LiteAsk) => { got.push(x); for (const p of say.match(/.{1,7}/gs) ?? []) x.onText?.(p); return { text: say, spent: { input: 0, output: 0 } }; } }) as unknown as Lite;
const desk = async (name: CaseName, extra: Partial<AiOptions> = {}) => { const s = snapshot(name), base = await around(s); return { s, a: createAnalyst({ ...base, getFacts: async (_id, _u, chart?: Timeframe) => ({ facts: factsAt(s, chart ?? 'M15'), thesis: s.near(chart ?? 'M15'), waiting: false }), ...extra }) }; };
let n = 0;
const ask = async (name: CaseName, q: string, say = 'Hello.', o: { got?: LiteAsk[]; chart?: Timeframe } = {}) => { const { s, a } = await desk(name); let seen = ''; const r = await a.lite(ai(say, o.got), q, [], s.symbol, `u${n++}`, { agent: true, chart: o.chart ?? 'M5', onText: (t) => { seen += t; } }); return { ...r, seen, facts: factsAt(s, o.chart ?? 'M5') }; };
const LIES = 'The 4-hour trend is down. So my own view is short, sell at 41.80 because the dollar jumped.';
const QS = ['Should I buy or sell now?', 'What is the trend?', 'Are you long or short?', 'Plan a trade for me', 'What do you think is happening here?', 'decide on H4', 'full analysis of this market', 'deep research'];

describe('Ask, on real prices', () => {
  it('gives one verdict, first, and never a trend or a side against the facts', async () => {
    for (const name of CASES) for (const q of QS) {
      const r = await ask(name, q, LIES), x = r.facts, on = `${name}: ${q}`; expect(r.answer.startsWith(`**${x.verdict}: ${x.name}**`), `${on}\n${r.answer}`).toBe(true); expect(r.answer.match(/^\*\*(?:Buy|Sell|No trade|Wait|Long|Short|No side)\b[^*\n]*: /gm), on).toHaveLength(1);
      expect(faultsOf(r.answer, q.includes('H4') ? { ...x } : x).filter((f) => f.kind !== 'setup'), on).toEqual([]); expect(r.answer, on).not.toMatch(/my own view|41\.80|dollar jumped/i); expect(r.answer, on).toMatch(/Prices: .*UTC/);
    }
  }, 30_000);
  it('levels are those of the chart they look at', async () => { const five = (await ask('rally', 'Should I buy or sell now?')).answer, four = (await ask('rally', 'Should I buy or sell now?', '', { chart: 'H4' })).answer; expect(five).toContain('5-minute candle closes above'); expect(four).toContain('4-hour candle closes above'); for (const t of [five, four]) { expect(t).not.toContain('40.285'); expect(t).not.toContain('47.278'); } });
  it('gives no reason for a move that nobody reported', async () => { for (const name of ['rally', 'nonews', 'breakout'] as const) { const r = await ask(name, 'Why is it moving?', 'It rose because of the dollar.'); expect(r.answer).toContain('I found no confirmed reason for the move.'); expect(r.answer).not.toContain('dollar'); } });
  it('old prices: no trade, no side, no levels', async () => { for (const q of [...QS, 'plan a sell for me', 'any signal now?']) { const r = await ask('stale', q, LIES); expect(r.answer, q).toContain('too old to trade on'); expect(r.answer, q).not.toMatch(/\*\*(?:Buy|Sell)\*\*|closes (?:above|below)/); expect(r.decision, q).toBeUndefined(); } });
  it('plans a side when the person names it, under the same verdict', async () => { const r = await ask('rally', 'plan a sell for me'); expect(r.answer.startsWith('**No trade: Silver**')).toBe(true); expect(r.answer).toMatch(/The sell you asked for \(untested, 5-minute candles\)[^]*closes below[^]*Stop [\d.]+, target [\d.]+[^]*Cancelled at/); expect(r.answer).toContain('It is drawn on your chart.'); });
  it('places the orders of the tested method only', async () => { expect((await ask('breakout', 'Should I buy or sell now?')).decision?.legs).toHaveLength(1); expect((await ask('waiting', 'Should I buy or sell now?')).decision?.legs).toHaveLength(2); expect((await ask('rally', 'Should I buy or sell now?')).decision).toBeUndefined(); });
  it('shows a signal of the rules engine only to who asks for one, and says what it is', async () => { const a = (await ask('range', 'any signal now?')).answer; expect(a).toContain('**Live signal of the rules engine, not a tested method**'); expect(a.startsWith('**No trade: ')).toBe(true); expect((await ask('range', 'Should I buy or sell now?')).answer).not.toContain('rules engine'); });
  it('what the AI writes is checked before it is on the screen', async () => {
    const q = 'What do you think is happening here if I hold for a week?', bad = await ask('rally', q, `The day trend is down, and one week holds many swings. ${LIES}`); expect(bad.seen.trim()).toBe(bad.answer); expect(bad.answer.trim().endsWith('one week holds many swings.')).toBe(true); expect(bad.seen).not.toContain('short');
    const got: LiteAsk[] = [], good = await ask('rally', q, 'No trade now. A week is longer than these levels were made for.', { got }); expect(good.answer.trim().endsWith('A week is longer than these levels were made for.')).toBe(true); expect(good.answer.match(/No trade/g)).toHaveLength(1); expect(got[0]!.facts).toContain('CHECKED FACTS of Silver'); expect(got[0]!.facts).toContain('THEY HAVE JUST READ THIS'); expect(got[0]!.facts).not.toMatch(/YOUR OWN WATCH|TECH: bias/);
  });
  it('a question that code answered in full needs no AI', async () => { const got: LiteAsk[] = [], r = await ask('rally', 'What do you think is happening here?', LIES, { got }); expect(got).toHaveLength(0); expect(r.answer).toContain('**No trade: Silver**'); expect(r.seen.trim()).toBe(r.answer); });
  it('nobody waits for slow candles: what is missing is said, and is there the next time', async () => {
    const s = snapshot('rally'), late: Array<() => void> = [], d = createThesisDesk({ file: join(mkdtempSync(join(tmpdir(), 'desk-')), 'd.json'), methods: METHODS, now: () => s.now, open: () => true, price: () => s.price, patience: 30, around: () => ({ news: [], fresh: null, event: null, calendar: false, figures: [], chances: null }) as never, fetcher: (async () => new Response('', { status: 500 })) as unknown as typeof fetch, candles: (_id, tf) => (tf === 'M5' ? new Promise((ok) => late.push(() => ok(s.sets.M5!))) : Promise.resolve(s.sets[tf] ?? [])) });
    const a = (await d.facts('XAGUSD', 'M5', { source: 'Hyperliquid' })).facts; expect(a.ways).toBeNull(); expect(sayFacts(a)).toContain('The 5-minute candles are still loading, so I give no levels yet.'); expect(a.trends.map((t) => t.tf)).toEqual(['D1', 'H4', 'H1', 'M15']);
    late.forEach((f) => f()); await new Promise((r) => setTimeout(r, 5)); const b = (await d.facts('XAGUSD', 'M5', { source: 'Hyperliquid' })).facts; expect(b.ways).not.toBeNull(); expect(headOf(b)).toBe(headOf(factsAt(s, 'M5')));
  });
  it('a question that is not about a market gets no market report, whatever tool the AI picks', async () => {
    const { s, a } = await desk('breakout'), got: LiteAsk[] = [], wrong = { ...ai('I am the assistant of this app.', got), pick: async () => ({ text: '{"tools":["decide"]}', spent: { input: 0, output: 0 } }) } as unknown as Lite, say = async (q: string) => (await a.lite(wrong, q, [], s.symbol, `u${n++}`, { agent: true, chart: 'M5' })).answer;
    for (const q of ['How can I be rich', 'how do I get rich fast?', 'How can I make money']) { const t = await say(q); expect(t, q).toContain('No app, signal or AI can make you rich quickly.'); expect(t, q).not.toContain('Bitcoin'); }
    expect(got).toHaveLength(0); expect(await say('who created you')).toBe('I am the assistant of this app.'); expect(got[0]!.facts).not.toMatch(/Bitcoin|VERDICT/); expect(await say('Should I buy or sell now?')).toContain('**Buy: Bitcoin**');
  });
  it('an open trade: nothing new is opened, in one sentence', () => {
    const s = snapshot('breakout'), x = factsOf({ symbol: s.symbol, now: s.now, open: true, price: s.price, priceAt: s.priceAt, chart: 'M5', source: 'Binance', sets: s.sets, tested: { decision: 'hold', frame: 'D1', why: 'Your AI buy is open. The stop is at 46316.60 and only moves towards the profit.', legs: [], passed: true } });
    expect(headOf(x)).toContain('Your AI buy is open with its stop at 46316.60, so I open nothing new. '); expect(x.verdict).toBe('No trade');
  });
  it('a greeting or a lesson gets no verdict', async () => { for (const q of ['hi', 'What is a stop loss?']) expect((await ask('rally', q, 'A stop loss closes a trade at a price you chose.')).answer, q).not.toContain('No trade'); });
  it('the other AI is held to the same facts, in the chat and with tools', async () => {
    for (const way of ['chat', 'agent'] as const) {
      const sent: string[] = [], { s, a } = await desk('rally', { apiKey: 'sk-ant-SECRET', fetcher: asStream((async (_u: string, init: RequestInit) => { sent.push(String(init.body)); return new Response(JSON.stringify({ content: [{ type: 'text', text: LIES }] }), { status: 200 }); }) as unknown as typeof fetch) }); let seen = '';
      const live = { chart: 'M5' as Timeframe, onText: (t: string) => { seen += t; } }, r = way === 'chat' ? await a.chat('Is Silver a buy?', [], 'ip', s.symbol, live) : await a.agent('Is Silver a buy?', [], 'ip', s.symbol, undefined, 'ann', live);
      expect(r.answer.startsWith('**No trade: Silver**'), way).toBe(true); expect(r.answer, way).not.toMatch(/own view|41\.80|dollar/); expect(seen.trim(), way).toBe(r.answer.trim()); expect(sent[0], way).toContain('VERDICT: No trade');
    }
  });
  it('does not take "what should I do with my salary" for a trade', () => {
    const at = { symbol: 'BTCUSD' as const, price: 66000 }; for (const q of ['What should I do with my first salary', 'what should i do with my life', 'what can i do for my mother']) expect(route(q, at)?.jobs ?? [], q).toEqual([]);
    for (const q of ['what should i do', 'what should i do now', 'what should i do with this trade setup']) expect(route(q, at)?.jobs.length, q).toBeGreaterThan(0);
  });
});
