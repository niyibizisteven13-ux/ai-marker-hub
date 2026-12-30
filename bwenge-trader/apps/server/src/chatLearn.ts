import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { isSymbolId, marketIn, specOf } from '@bwenge/data';
import { writeWhole } from './file.js';
import type { RunRecord } from './runlog.js';

/**
 * Learning from the chat. It notices answers that went wrong: somebody pressed thumbs down, said "that is wrong", asked the same thing again, or a price was not in the
 * facts. They wait, without anything that says who asked, until the owner writes the right answer or picks the right tool. Nothing a person says teaches the AI by itself.
 * A checked answer to a plain question is used at once; all checked ones can be taken along to the next training.
 */
export type Sign = 'down' | 'said' | 'again' | 'price';
const WEIGHT: Record<Sign, number> = { down: 3, said: 3, price: 2, again: 1 }, DAY = 86_400_000, KEEP = 60 * DAY, MOST = 400;
/** What it may be taught to open. Nothing here places an order, sends a letter or changes a setting. */
export const TEACHABLE: Record<string, string> = {
  technical_read: 'Read the chart', signal_now: 'Live signal', scan_markets: 'Best signals on every market', decide: 'Full decision', deep_research: 'Deep research', my_watch: 'Its own side', market_state: 'Chances from the past', why_move: 'Why it moved', news_brief: 'News and calendar', news_effect: 'What news does', weekly_brief: 'The week',
  research: 'Look on the internet', read_candles: 'Read candles', pattern_read: 'Patterns', my_orders: 'Their orders', trade_memory: 'How signals did', chart_memory: 'Their saved charts', past_conversations: 'Earlier chats', bot_status: 'The bot', run_backtest: 'Backtest', draw_levels: 'Draw levels', draw_trend: 'Draw a trend line', draw_fib: 'Draw Fibonacci', clear_drawings: 'Clear drawings', open_market: 'Open a market', set_view: 'Change the timeframe', app_help: 'Help with the app',
};
/** Tools that read somebody's own things. Such an answer is not kept, only the question. */
const PRIVATE = new Set(['my_orders', 'chart_memory', 'past_conversations', 'about_me', 'my_plan', 'forget', 'trade_memory']);

/** Takes out what could say who somebody is. Prices stay. */
export function scrub(text: string): string {
  return text.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]').replace(/\bhttps?:\/\/\S+|\bwww\.\S+/gi, '[link]').replace(/(?<![\w-])(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{20,}(?![\w-])/gi, '[code]').replace(/(^|[^\w@])@[a-z]\w{2,}/gi, '$1[name]')
    .replace(/\b((?:my|mon|mi) (?:full |first |last )?(?:name|nom|nombre)(?: is|'s| est| es)?|call me|je m['’]appelle|me llamo|(?:jina langu|naitwa|nitwa)(?: ni)?)\s+[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+)*/giu, '$1 [name]')
    .replace(/\+\d[\d\s().-]{7,}\d/g, '[number]').replace(/(?<![\d.,])0\d{8,}(?!\d)|(?<![\d.,])\d(?:[ -]?\d){9,}(?![\d.])/g, '[number]')
    .replace(/\b(account|login|password|pass|pin|passport|card|iban|compte|mot de passe|akaunti|nenosiri)\b([^\d\n]{0,12}?(?:is|:|=|#|no\.?|number)?\s*)(\S*\d\S*)/gi, '$1$2[number]').trim();
}
const EMPTY = new Set('a an the is are was be do does did can could would will me please pls so and ok okay hey hi lite to of for in on at it this that there just tell give show what whats which'.split(' ')), flat = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{N}.:%/]+/gu, ' ').replace(/[.:]+(?=\s|$)/g, '').trim();
/** The words that carry the meaning, without order. */
export const wordsOf = (q: string) => [...new Set(flat(q).split(' ').filter((w) => w && !EMPTY.has(w)))].sort();
export function alike(a: string, b: string): number { const x = wordsOf(a), y = new Set(wordsOf(b)); if (!x.length || !y.size) return flat(a) === flat(b) ? 1 : 0; const both = x.filter((w) => y.has(w)).length; return both / (x.length + y.size - both); }
const same = (a: string, b: string) => { const n = (s: string) => (s.match(/\d+(?:\.\d+)?/g) ?? []).join(' '), no = (s: string) => /\b(?:not|no|never|without|dont|cant|wont)\b/.test(flat(s)); return n(a) === n(b) && no(a) === no(b) && marketIn(a) === marketIn(b) && alike(a, b) >= 0.7; };
/** "That is wrong", about the answer just given. Not about a trade or a price that went wrong. */
export function saysWrong(q: string): boolean {
  const t = flat(q); if (t.split(' ').length > 14) return false;
  return /^(?:no |nope |but |sorry )*(?:thats?|this|it|you|your (?:answer|numbers?|price)|the answer)(?: (?:is|was|are|were|sounds|looks))? (?:just |totally |completely |all |so )*(?:wrong|incorrect|false|not (?:true|right|correct|what i (?:asked|meant|said|want(?:ed)?)))\b(?! (?:that|to|for|if|when)\b)|^(?:wrong|incorrect|wrong answer|not what i asked|(?:thats? |its )?nonsense|bad answer|you (?:did not|didnt) (?:answer|understand)|you misunderstood|i (?:did not|didnt) ask|thats? not (?:my question|an answer)|answer my question|cest faux|ce nest pas (?:juste|vrai|ma question)|si sahihi|sio sahihi|umekosea|eso (?:es falso|esta mal))\b/.test(t);
}
/** The right answer changes with the market or needs what was said before: that is for the training, not a text to say again. */
const CHANGES = /\b(?:now|today|tonight|tomorrow|yesterday|currently|current|latest|price|prices|buy|sell|long|short|signal|signals|trend|up|down|week|month|news|why (?:is|did|are|was)|should i|my|mine|here|chart|market|leo|sasa|maintenant|aujourdhui|ahora|hoy)\b/;
export const steady = (q: string) => wordsOf(q).length >= 1 && flat(q).split(' ').length >= 3 && !marketIn(q) && !CHANGES.test(flat(q)) && !/\b(?:that|it|this|those|these|he|she|they|same|again|more|other|else)\b/.test(flat(q));

export interface Item { id: string; at: number; last: number; q: string; a: string; symbol?: string; tools: string[]; lite: boolean; signs: Partial<Record<Sign, number>>; /** Who, as a code that only this server can make. Removed once it is checked. */ by: string[]; /** What they say it should have been. */ said: string[]; state: 'open' | 'done' | 'dropped'; fix?: { answer?: string; tool?: string; at: number } }
export interface Lesson { q: string; answer?: string; tool?: string; market?: string }
export interface ChatLearnOptions { file: string; log: (m: string) => void; now?: () => number }
export function createChatLearn(o: ChatLearnOptions) {
  const now = o.now ?? Date.now; let salt = randomBytes(16).toString('hex'), items: Item[] = [], off: string[] = [], good = 0, bad = 0; const rated = new Set<string>();
  try { if (existsSync(o.file)) { const j = JSON.parse(readFileSync(o.file, 'utf8')); if (typeof j.salt === 'string') salt = j.salt; if (Array.isArray(j.items)) items = j.items; if (Array.isArray(j.off)) off = j.off; good = Number(j.good) || 0; bad = Number(j.bad) || 0; } } catch (e) { o.log(`chat lessons not read: ${String(e)}`); }
  const save = () => { try { writeWhole(o.file, JSON.stringify({ salt, items, off, good, bad })); } catch (e) { o.log(`chat lessons not saved: ${String(e)}`); } }, code = (user: string) => createHash('sha256').update(`${salt}:${user}`).digest('hex').slice(0, 16), on = (user: string) => !off.includes(code(user));
  const day = { d: 0, n: new Map<string, number>() }, room = (c: string) => { const d = Math.floor(now() / DAY); if (day.d !== d) { day.d = d; day.n.clear(); } const n = day.n.get(c) ?? 0; day.n.set(c, n + 1); return n < 30; };
  const score = (x: Item) => (Object.entries(x.signs) as Array<[Sign, number]>).reduce((a, [k, n]) => a + WEIGHT[k] * n, 0) * (1 + 0.5 * Math.max(0, x.by.length - 1));
  const tidy = () => { items = items.filter((x) => (x.state === 'done' ? true : now() - x.last < KEEP)); const open = items.filter((x) => x.state !== 'done'); if (open.length > MOST) { const cut = new Set([...open].sort((a, b) => Number(b.state === 'dropped') - Number(a.state === 'dropped') || score(a) - score(b) || a.last - b.last).slice(0, open.length - MOST)); items = items.filter((x) => !cut.has(x)); } };
  /** Notes that an answer went wrong. */
  function note(r: RunRecord, sign: Sign, said?: string): boolean {
    if (!on(r.user) || (r.kind !== 'chat' && r.kind !== 'agent') || r.question.trim().length < 2) return false; const c = code(r.user); if (!room(c)) return false;
    const q = scrub(r.question).slice(0, 500), tools = [...new Set((r.trace ?? []).map((t) => t.tool))], a = tools.some((t) => PRIVATE.has(t)) ? '' : scrub(r.answer).slice(0, 900), words = said ? scrub(said).slice(0, 500) : '', was = items.find((x) => same(x.q, q));
    if (was) {
      const mine = was.by.includes(c); if (mine && was.signs[sign] && !words) return true; if (was.state === 'dropped') return true; // looked at already, and nothing was wrong with it
      if (!(mine && was.signs[sign])) was.signs[sign] = (was.signs[sign] ?? 0) + 1; was.last = now(); if (!mine && was.by.length < 50) was.by.push(c); if (words && !was.said.includes(words)) was.said = [...was.said, words].slice(-5); if (was.state === 'open' || !was.fix?.answer) { was.a = a; was.tools = tools; }
      if (was.state === 'done' && sign !== 'again') was.state = 'open'; // the answer it was taught is not good either
    } else items.push({ id: randomBytes(6).toString('hex'), at: now(), last: now(), q, a, ...(r.symbol ? { symbol: r.symbol } : {}), tools, lite: r.usage?.model === 'lite', signs: { [sign]: 1 }, by: [c], said: words ? [words] : [], state: 'open' });
    tidy(); save(); return true;
  }
  /** What is said instead of asking a model: only the same question, word for word in meaning. */
  function fix(q: string): { answer?: string; tool?: string } | null {
    const key = wordsOf(scrub(q)).join(' '); if (!key) return null;
    for (const x of items) if (x.state === 'done' && x.fix && wordsOf(x.q).join(' ') === key && same(x.q, q)) { if (x.fix.answer && steady(x.q)) return { answer: x.fix.answer }; if (x.fix.tool && Object.hasOwn(TEACHABLE, x.fix.tool) && wordsOf(x.q).length >= 2) return { tool: x.fix.tool }; }
    return null;
  }
  const lessons = (): Lesson[] => items.filter((x) => x.state === 'done' && x.fix).map((x) => ({ q: x.q, ...(x.fix!.answer ? { answer: x.fix!.answer } : {}), ...(x.fix!.tool ? { tool: x.fix!.tool } : {}), ...(isSymbolId(x.symbol) ? { market: x.symbol } : {}) }));
  const plain = (x: Item) => ({ id: x.id, at: x.last, q: x.q, a: x.a, market: isSymbolId(x.symbol) ? specOf(x.symbol).name : null, tools: x.tools.map((t) => TEACHABLE[t] ?? t.replace(/_/g, ' ')), lite: x.lite, signs: x.signs, people: Math.max(1, x.by.length), said: x.said, steady: steady(x.q), ...(x.fix ? { fix: { ...(x.fix.answer ? { answer: x.fix.answer } : {}), ...(x.fix.tool ? { tool: x.fix.tool } : {}), at: x.fix.at } } : {}) });
  return {
    on, fix, lessons,
    /** Turning it off also takes back what is still waiting from that person. */
    set(user: string, yes: boolean) { const c = code(user); off = off.filter((x) => x !== c); if (!yes) { off.push(c); items = items.filter((x) => { if (x.state === 'done' || !x.by.includes(c)) return true; x.by = x.by.filter((b) => b !== c); return x.by.length > 0; }); } save(); },
    /** Thumbs up or down on one answer. */
    rate(r: RunRecord, up: boolean, said?: string): boolean { if (!on(r.user)) return false; const first = !rated.has(r.id); rated.add(r.id); if (up) { if (first) { good++; save(); } return true; } if (first) bad++; return note(r, 'down', said); },
    /** Looks at a new question next to the one before it, and at the answer. `before`: the question above it in the same chat. */
    hear(r: RunRecord, earlier: RunRecord | undefined, before: string | undefined, prices: number) {
      if (!r.error && prices > 0) note(r, 'price'); if (!earlier || !before || earlier.error || r.at - earlier.at > 10 * 60_000 || flat(before).slice(0, 200) !== flat(earlier.question).slice(0, 200)) return;
      if (saysWrong(r.question)) note(earlier, 'said'); else if (steady(earlier.question) && alike(earlier.question, r.question) >= 0.7) note(earlier, 'again');
    },
    /** The owner's word. Returns what is wrong with it, or null. */
    teach(id: string, x: { answer?: string; tool?: string }): string | null {
      const it = items.find((y) => y.id === id); if (!it) return 'That one is gone.'; const answer = x.answer?.trim().slice(0, 2000), tool = x.tool || undefined; if (!answer && !tool) return 'Write the right answer or choose what it should open.'; if (tool && !Object.hasOwn(TEACHABLE, tool)) return 'It cannot be taught to open that.';
      if (answer && answer.length < 3) return 'Write a full answer.'; it.fix = { ...(answer ? { answer } : {}), ...(tool ? { tool } : {}), at: now() }; it.state = 'done'; it.by = []; it.said = []; save(); return null;
    },
    drop(id: string): boolean { const it = items.find((y) => y.id === id); if (!it) return false; it.state = 'dropped'; it.by = []; it.said = []; delete it.fix; save(); return true; },
    view: () => { tidy(); const open = items.filter((x) => x.state === 'open' && score(x) >= 2).sort((a, b) => score(b) - score(a) || b.last - a.last); return { waiting: open.length, taught: items.filter((x) => x.state === 'done').length, good, bad, open: open.slice(0, 40).map(plain), done: items.filter((x) => x.state === 'done').sort((a, b) => b.fix!.at - a.fix!.at).slice(0, 40).map(plain), tools: Object.entries(TEACHABLE).map(([id, name]) => ({ id, name })) }; },
  };
}
export type ChatLearn = ReturnType<typeof createChatLearn>;
