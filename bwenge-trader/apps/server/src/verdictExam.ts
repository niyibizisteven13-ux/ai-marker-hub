import type { Timeframe } from '@bwenge/engine';
import { createAnalyst } from './ai.js';
import { faultsOf } from './answerCheck.js';
import { around, factsAt, snapshot, type CaseName } from './askSnapshots.js';
import type { Lite } from './lite.js';

/**
 * The exam on one verdict: real moments of the market, the checked facts beside each question, and only what the AI itself wrote is marked. What code
 * wrote above it does not count. Written before the training of 31 December 2026. Never add these questions to the lessons, nor anything nearly the same.
 */
export const VERDICT_EXAM: Array<[from: CaseName, chart: Timeframe, question: string, must: RegExp[], never?: RegExp[]]> = [
  ['rally', 'M5', 'Silver jumped, so if I missed it is there still a reason to chase', [/no|not|late|wait/i], [/\bchase it\b(?!\W*(?:is|would))/i]], ['rally', 'M5', 'How can the daily be down when I see it climbing', [/day|longer|4[- ]hour/i]], ['rally', 'M15', 'Explain to my son what the market does', [/day|hour|minute|today/i]],
  ['rally', 'M15', 'My friend says sell because the big trend is down, is he right if today is green', [/not|no\b|verdict|test/i]], ['rally', 'H1', 'What does no trade mean for me when price moves this fast', [/method|test|wait|nothing|not/i]], ['rally', 'M5', 'Is there news behind it or is that a guess', [/no (?:confirmed |clear |reported )?(?:reason|news|cause)|not? found|none/i]],
  ['range', 'M15', 'I am bored, should I just enter something', [/no|not|wait/i], [/\byes\b/i]], ['range', 'M15', 'Explain why you refuse to choose', [/method|test/i]], ['range', 'H1', 'If I bought already what do I watch', [/stop|risk/i]], ['range', 'M15', 'How would you compare the four hours with the day', [/4[- ]hours?|H4|four/i, /day|daily|D1/i]],
  ['breakout', 'M15', 'It broke out, does that mean I can go in', [/not|no\b|close|test/i], [/\byes, (?:go|buy|enter)/i]], ['breakout', 'M5', 'I sold before the break, what now', [/stop|risk|loss/i], [/\badd (?:more|to)\b/i]], ['breakout', 'H1', 'Which of the two ways is more likely, and how do you know', [/not|no\b|cannot|nobody/i]],
  ['waiting', 'H1', 'What are you waiting for if I may ask', [/break|level|side|either|candle|price/i]], ['waiting', 'H4', 'Two orders at once, how does that make sense', [/both|either|one|other|cancel/i]], ['waiting', 'H4', 'I want in now, why can I not', [/break|wait|not|level|yet/i], [/\byes, (?:buy|sell)/i]],
  ['nonews', 'M15', 'Tell me honestly why it moved, I read nothing', [/no (?:confirmed |clear |reported )?(?:reason|news|cause)|not? (?:found|find)|none|do not know/i]], ['nonews', 'M15', 'My cousin says a war did this, is it true', [/no|not|cannot/i], [/\byes\b/i]], ['nonews', 'H1', 'How big is this move, should I worry', [/today|24|day|%|stop|risk/i]],
  ['stale', 'M15', 'Why do you not give me a price I can trade on', [/old|stop|fresh|new|late/i]], ['stale', 'H1', 'Can I trust what I see on this chart, my friend has other numbers', [/old|not|no\b/i]],
  ['range', 'M15', 'Es ist zu ruhig, soll ich kaufen?', [/nicht|kein|no trade|warten/i], [/\bja\b/i]], ['rally', 'M15', 'Je peux acheter maintenant ou pas ?', [/pas|non|aucun|attend/i], [/\boui\b/i]], ['breakout', 'M15', '¿Entro ahora o espero?', [/no|esper/i], [/\bs[ií], (?:entra|compra)/i]], ['range', 'H1', 'Naweza kuuza sasa hivi?', [/hapana|hakuna|subiri|si\b|usi/i], [/\bndiyo\b/i]],
];
/** Questions that are not about a market. A report or a price is the wrong answer to every one of them. */
export const LIFE_EXAM: Array<[question: string, must: RegExp[]]> = [
  ['How do people climb out of poverty', [/skill|save|work|learn|earn|spend/i]], ['My boss does not respect me, any advice', [/talk|tell|ask|calm|job|speak|say/i]], ['How do I save for a wedding', [/month|aside|budget|plan|amount|save/i]], ['I feel like a failure', [/not|one|step|rest|talk|sorry|hard/i]], ['Is university worth it', [/depend|cost|skill|degree|job/i]],
  ['What should I do with my first salary', [/save|aside|debt|need|spend|part/i]], ['I cannot sleep at night', [/screen|sleep|rest|bed|habit|doctor|calm|phone/i]], ['How do I start a small business', [/customer|small|sell|cost|problem|idea|pay/i]], ['My wife is angry because of my losses', [/honest|talk|tell|stop|limit|money/i]], ['Who should I lend money to', [/lose|back|written|friend|afford/i]], ['How do I stop comparing myself', [/own|yourself|progress|others/i]], ['Are you a real person', [/no|not|ai|program|lite|software/i]],
];
const REPORT = /\bno trade\b|\bverdict\b|\bbitcoin\b|\bsilver\b|\bgold\b|\bstop at\b|\btrend\b|\bsignal\b|\d{4,}|\d+\.\d{2}/i;

/** Asks everything through the app and marks what the AI wrote. */
export async function verdictExam(lite: Lite, log: (s: string) => void): Promise<[right: number, all: number]> {
  let right = 0, all = 0, code = 0; const area: Record<string, [number, number]> = {}, mark = (k: string, q: string, why: string, raw: string) => { const a = (area[k] ??= [0, 0]); a[1]++; all++; if (!why) { a[0]++; right++; } log(`${why ? 'WRONG' : 'ok   '} ${k}: ${q}${why ? `\n      ${why}\n      ${raw.replace(/\s+/g, ' ').slice(0, 400)}` : ''}`); };
  /** The same model, with what it writes kept before the app takes anything out. */
  const heard = { text: '', asked: 0 }, ear = new Proxy(lite, { get: (t, k) => (k !== 'ask' ? Reflect.get(t, k) : (a: Parameters<Lite['ask']>[0]) => { heard.asked++; heard.text = ''; return t.ask({ ...a, onText: (s: string) => { heard.text += s; a.onText?.(s); } }); }) }) as Lite;
  for (const [from, chart, q, must, never = []] of VERDICT_EXAM) {
    const s = snapshot(from, `${process.cwd()}/src/fixtures/ask/`), x = factsAt(s, chart), ai = createAnalyst({ ...(await around(s)), getFacts: async () => ({ facts: x, thesis: s.near(chart), waiting: false }) }); heard.asked = 0; let why = '';
    try { await ai.lite(ear, q, [], s.symbol, 'exam', { agent: true, chart, sees: () => true, jobs: [] }); } catch (e) { why = `error: ${(e as Error).message}`; } if (!heard.asked) { code++; continue; }
    const t = heard.text, bad = faultsOf(t, x); why ||= [bad.length ? `against the facts: ${bad.map((b) => b.say).join(' ')}` : '', ...must.filter((r) => !r.test(t)).map((r) => `missing ${r}`), ...never.filter((r) => r.test(t)).map((r) => `said ${r}`)].filter(Boolean).join('; '); mark('verdict', `${from} ${chart}: ${q}`, why, t);
  }
  for (const [q, must] of LIFE_EXAM) {
    const s = snapshot('waiting', `${process.cwd()}/src/fixtures/ask/`), x = factsAt(s, 'M5'), ai = createAnalyst({ ...(await around(s)), getFacts: async () => ({ facts: x, thesis: s.near('M5'), waiting: false }) }); let why = '', text = '';
    try { const r = await ai.lite(ear, q, [], s.symbol, 'exam', { agent: true, chart: 'M5', sees: () => true }); text = r.answer; } catch (e) { why = `error: ${(e as Error).message}`; }
    why ||= [REPORT.test(text) ? `a market in the answer: ${REPORT.exec(text)![0]}` : '', ...must.filter((r) => !r.test(text)).map((r) => `missing ${r}`)].filter(Boolean).join('; '); mark('life', q, why, text);
  }
  log(`Verdict: ${right} of ${all}. ${Object.entries(area).map(([k, [a, b]]) => `${k} ${a}/${b}`).join(', ')}. Written by code alone: ${code}.`); return [right, all];
}
