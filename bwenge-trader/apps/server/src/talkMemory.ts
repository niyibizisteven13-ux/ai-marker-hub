import type { Job, Route } from './liteAgent.js';

/** What a chat remembers: the plan that was just made, what "it" points to, and what somebody says about themselves. */
export interface Turn { role: 'user' | 'assistant'; text: string }
export interface SaidPlan { side: 'long' | 'short'; name: string; entry: number; stop: number; target: number; /** Answers given since. 0: it is the last thing that was said. */ ago: number }
const n = (s: string) => Number(s.replace(/,/g, ''));
/** The newest plan in the conversation, read from the answer it was told in. */
export function lastPlan(history: Turn[], side?: 'long' | 'short', name?: string): SaidPlan | null {
  const told = history.filter((h) => h.role === 'assistant').slice(-8).reverse();
  // One answer can hold a plan for each of several markets: then the one that was asked for counts.
  for (const [ago, h] of told.entries()) { const all = [...h.text.matchAll(/\*\*(Buy|Sell) ([^*\n,]{2,40}), waiting at ([\d.,]+)\*\*\s*\n[-*] Stop ([\d.,]+)\s*\n[-*] Target ([\d.,]*\d)/g)].filter((m) => !side || (m[1] === 'Buy') === (side === 'long')), m = all.find((x) => x[2] === name) ?? all[0]; if (m) return { side: m[1] === 'Buy' ? 'long' : 'short', name: m[2]!, entry: n(m[3]!), stop: n(m[4]!), target: n(m[5]!), ago }; }
  return null;
}
const ASK = /^(?:(?:ok(?:ay)?|yes|yeah|yep|sure|please|pls|now|then|and|so|great|good|can you|could you|will you|let'?s|just|go ahead(?: and)?)[ ,]+)*/;
/** A request that only makes sense after what was said before: "do a buy too", "sell it when it gets there", "move the stop to 3605". Null when it stands alone. */
export function followUp(typed: string, history: Turn[], name: string): Route | null {
  const p = lastPlan(history, undefined, name), t = typed.toLowerCase().replace(/\s+/g, ' ').trim(), words = t.split(' ').length; if (!p || p.name !== name || words > 18 || /\b(?:why|explain|backtest|should i|signals?)\b/.test(t)) return null;
  const go = (tool: string, input: Job['input']): Route => ({ jobs: [{ tool, input }], exact: true }), same = { direction: p.side, entry: p.entry, stop: p.stop, target: p.target }, rest = t.replace(ASK, ''), sides = [...new Set([...t.matchAll(/\b(buy|long|sell|short)\b/g)].map((m) => (m[1] === 'buy' || m[1] === 'long' ? 'long' : 'short')))];
  const tell = /\b(?:tell|alert|notify|e-?mail|remind|message|ping|let me know)\b/.test(t), when = /\b(?:when|once|if|as soon as|after)\b.*\b(?:reach\w*|hits?|gets?|touch\w*|comes?|arriv\w*|there|target|entry)\b/.test(t), digits = /\d{2,}/.test(t);
  if (tell && !digits && p.ago < 3 && /\b(?:it|there|entry|price|that|this)\b/.test(t)) return go('set_watch', { at: 'plan', price: p.entry });
  const part = (re: string) => { const m = new RegExp(String.raw`\b(?:${re})\b\D{0,16}?(\d[\d,]*(?:\.\d+)?)`).exec(t); return m ? n(m[1]!) : undefined; }, stop = part('stop(?: ?loss)?|sl'), target = part('target|tp|take ?profit'), entry = part('entry|enter at');
  if (p.ago < 3 && (stop ?? target ?? entry) !== undefined && /\b(?:move|change|make|set|put|use|with|raise|lower|tighten|widen|but)\b/.test(t)) return go('plan_trade', { given: { ...same, ...(entry ? { entry } : {}), ...(stop ? { stop } : {}), ...(target ? { target } : {}) } });
  if (digits || tell) return null;
  if (p.ago < 3 && when && /\b(?:sell|buy|enter|open|close|exit|take|place|execute|trade|do it|get (?:in|out))\b/.test(t)) { const named = sides.length === 1 && sides[0] !== p.side && !/\btarget\b/.test(t) ? lastPlan(history, sides[0], name) : null, use = named && named.name === name && named.ago < 3 ? named : p; return go('wait_trade', { direction: use.side, entry: use.entry, stop: use.stop, target: use.target }); }
  if (p.ago === 0 && (/^(?:place|take|open|execute|enter|confirm|activate|do|start|use|follow|trade|buy|sell|set) (?:it|this|that|(?:the|this|that) (?:trade|order|plan|idea|position|one|entry))\b/.test(rest) || (words <= 3 && /^(?:do it|go ahead|yes(?: please)?|yes do it|let'?s do it)$/.test(t.replace(/[.!,]/g, ''))))) return go('wait_trade', same);
  if (/\b(?:the )?(?:other side|opposite(?: side)?|reverse (?:it|that)|other way)\b/.test(t)) return go('plan_trade', { direction: p.side === 'long' ? 'short' : 'long' });
  if (words <= 10 && sides.length === 1 && (/\b(?:also|too|as well|instead|what about|how about|and|another)\b/.test(t) || /^(?:do|make|plan|give|show|find|a|the)\b.*\b(?:buy|long|sell|short)\b/.test(rest))) return go('plan_trade', { direction: sides[0]! });
  return null;
}

/** What the AI wrote by itself when a plan changed, while people are still talking about it. */
export function planChange(history: Turn[]): { text: string; market: string; why: string; next: string | null; order: boolean } | null {
  const told = history.filter((h) => h.role === 'assistant').slice(-4).reverse(); for (const h of told) {
    const m = /^\*\*(?:I changed the (.+?) plan|The (.+?) (?:buy|sell) plan is off|There is a new (.+?) entry)\.\*\* ([^\n]+)/.exec(h.text); if (m) return { text: h.text, market: (m[1] ?? m[2] ?? m[3])!, why: m[4]!, next: /\*\*(?:Buy|Sell) [^\n]+waiting at[^\n]+\n[^]*?(?=\n\n(?!Why here)|$)/.exec(h.text)?.[0] ?? null, order: /still waits/.test(h.text) };
    if (/\*\*(?:Buy|Sell) [^*\n]+, waiting at/.test(h.text)) return null;
  } return null;
}
/** "Do it", when something else was said since the plan: the plan is shown again and asked about, never taken for granted. */
export function whichPlan(typed: string, history: Turn[]): string | null {
  const p = lastPlan(history); if (!p || p.ago === 0 || p.ago > 3 || !/^(?:(?:ok|okay|yes|please|now|so) )*(?:do it|go ahead|place it|take it|place the order)(?: please| now)?$/.test(typed.toLowerCase().replace(/[.!,?]/g, '').trim())) return null;
  const m = history.filter((h) => h.role === 'assistant').slice(-1 - p.ago)[0]!, block = /\*\*(?:Buy|Sell) [^\n]+, waiting at [^\n]+\n[-*] Stop [^\n]+\n[-*] Target [^\n]+/.exec(m.text)?.[0]; return block ? `Do you mean this one?\n\n${block}\n\nSay "do it" again and I prepare the order.` : null;
}
/** "Why did you change it", "where do I enter now": answered from that message, so no number can go wrong. */
export function aboutChange(typed: string, history: Turn[]): string | null {
  const c = planChange(history); if (!c) return null; const t = typed.toLowerCase().replace(/[?.!,]/g, ' ').replace(/\s+/g, ' ').trim(); if (t.split(' ').length > 14) return null;
  if (/^(?:(?:but|and|so|ok|okay) )*(?:why|how come|what happened|what changed|what s the reason|what is the reason|because of what|the reason|reason)(?: (?:did|do|have|has|is|was|you|the|it|this|that|my|our|your|of|for|to|with|a|an|new|old|plan|entry|trade|idea|setup|target|stop|chang\w*|move[ds]?|cancel\w*|remove[ds]?|off|again|now|then|here|there|gold|bitcoin|from|before|what|happened|take|took|down|different|so))*$/.test(t)) return `${c.why}\n\n${c.next ? 'So I moved the entry to a place that fits what the market shows now. If a candle closes past the new stop, that one is wrong too, and I will tell you.' : 'So there is no entry I can stand behind right now. I look again after every closed candle and write when there is one.'}`;
  if (/^(?:(?:but|and|so|ok|okay) )*(?:(?:are you|you) (?:really )?sure|(?:is|will) (?:this|it|that|the new)(?: new)?(?: one| plan| entry)? (?:be )?(?:better|good|safe|right|sure|work\w*)|can i trust|how sure)\b/.test(t)) { const stop = c.next && /\n- Stop ([\d.,]*\d)/.exec(c.next)?.[1], long = c.next?.startsWith('**Buy'); return c.next && stop ? `No, and nobody can be. It fits what the market shows now, and the old one no longer did.\n\nIf a candle closes ${long ? 'below' : 'above'} ${stop}, it is wrong too. So risk the same small part as before, about 1% of your account.` : `I am sure of one thing only: the old place did not hold. A new one has to form first, and I would rather wait than guess.`; }
  if (/^(?:(?:but|and|so|ok|okay|then) )*(?:where|what|which|show|give|tell)\b.*\b(?:entry|enter|new plan|new one|new entry|buy|sell|get in|stop|target|now what|should i do|do i do|do now)\b/.test(t) && !/\d/.test(t)) return c.next ? `${c.next}\n\nSay "do it" and I prepare the order.${c.order ? ' Your old order still waits. Take it off under Trades first.' : ''}` : `Nothing to enter on ${c.market} right now. The last plan broke, and I do not have a better place yet.${c.order ? ' Your old order still waits, so take it off under Trades if you agree.' : ''}\n\nI look after every closed candle and write the moment there is one.`;
  return null;
}
/** Something a person says about how they trade, worth keeping. One per topic: a new one takes the place of the old. */
export function factsIn(q: string): Array<{ topic: string; text: string }> {
  const out: Array<{ topic: string; text: string }> = [], take = (topic: string, re: RegExp) => { const m = re.exec(q); if (m && !/\b(?:this|that) (?:trade|one|time|order)\b/i.test(q.slice(m.index, m.index + m[0].length + 24))) { const text = m[0].replace(/\s+/g, ' ').trim(); out.push({ topic, text: text[0]!.toUpperCase() + text.slice(1) }); } };
  if (/\b(?:should|would|could|can|if|what if|suppose|when) i\b/i.test(q)) return out;
  take('risk', /\bi (?:only |never |always |usually |want to |like to )?risk (?:only |about |around |at most |up to |no more than |more than |max(?:imum)? )*\$?\d[\d.,]*(?:\s?(?:%|percent\b|dollars\b|usd\b))?(?: (?:per|a|each|every) (?:trade|day|week))?/i);
  take('account', /\bmy (?:account|balance|capital|deposit)(?: size)? (?:is|has) (?:only |about |around )?\$?\d[\d.,]*k?(?:\s?(?:dollars|usd)\b)?/i);
  take('style', /\bi(?:'m| am) (?:a |an )?(?:complete |total )?(?:beginner|new to (?:trading|this)|scalper|swing trader|day trader|position trader|long[- ]term (?:trader|investor))\b/i);
  take('name', /\b(?:please )?(?:call me|my name is) [\p{L}][\p{L}'-]{1,24}\b/iu);
  take('answers', /\b(?:i (?:want|like|prefer)|give me|keep) (?:your |the )?(?:answers? )?(?:short|long|detailed|simple)(?: answers?)?(?: (?:always|from now on|please))?\b/i.test(q) && /\banswers?\b/i.test(q) && /\b(?:always|from now on|prefer|like)\b/i.test(q) ? /\b(?:i (?:want|like|prefer)|give me|keep)\b[^.?!,;]{3,60}/i : /$^/);
  take('habit', /\bi (?:only|mostly|always|usually|never|mainly|don'?t|do not) (?:trade|scalp|swing|hold|buy|sell|short|use)\b[^.?!,;]{2,70}/i);
  return out;
}
/** The end of a conversation that fits, whole turns only, the newest kept first. It starts with the person, also when the AI wrote first. */
export function recentTurns(raw: unknown, most: { turns: number; each: number; all: number }): Turn[] {
  const list = (Array.isArray(raw) ? raw.slice(-most.turns) : []).filter((t: any) => t && (t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string' && t.text.trim()).map((t: any): Turn => ({ role: t.role, text: String(t.text).slice(0, most.each) })), out: Turn[] = []; let left = most.all;
  for (const t of list.reverse()) { left -= t.text.length; if (left < 0) break; out.unshift(t); } if (out[0]?.role === 'assistant') { if (out.length === list.length) out.unshift({ role: 'user', text: '(You wrote first.)' }); else out.shift(); } return out;
}
/** The trade memory's warning, in the words a person uses. */
export function plainWarning(raw?: string | null): string {
  if (!raw) return ''; const m = /: (\d+) past (buys|sells) on (.+?) in these conditions .* won only (\d+)/.exec(raw); if (!m) return raw.replace(/^TRADE MEMORY WARNING:\s*/, 'Careful: ');
  return `**Careful:** ${m[4] === '0' ? `the last ${m[1]} ${m[2]} like this on ${m[3]} all lost` : `of ${m[1]} past ${m[2]} like this on ${m[3]}, only ${m[4]} won`}. Risk less, or leave it.`;
}
