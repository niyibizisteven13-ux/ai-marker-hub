/** Reading what somebody typed before any market comes into it: hello and thanks, how deep the question goes, and addresses that hold numbers. */

/** Email and web addresses hold digits that are no prices. */
export const noAddress = (q: string) => q.replace(/\S+@\S+/g, 'my email').replace(/\b(?:https?:\/\/|www\.)\S+/gi, 'a link');

const HELLO: Array<[RegExp, string]> = [
  [/^(?:hi+|hey+|hello+|yo|hi there|hello there|hey there|good (?:morning|afternoon|evening|day)|gm)$/, 'Hello. What do you want to look at?'],
  [/^(?:bonjour|salut|bonsoir)$/, 'Bonjour. Que voulez-vous regarder ?'], [/^(?:habari(?: yako| gani)?|mambo|hujambo|jambo)$/, 'Habari. Unataka kuangalia nini?'],
  [/^(?:muraho|mwaramutse|mwiriwe|amakuru|bite)$/, 'Muraho. Urashaka kureba iki?'], [/^(?:hola|buen(?:os|as) (?:dias|días|tardes|noches))$/, 'Hola. ¿Qué quieres ver?'],
  [/^(?:how are you(?: doing)?(?: today)?|how(?:'s| is) it going|what'?s up|sup)$/, 'Ready. Ask about a market, a signal or your trades.'],
  [/^(?:who|what) are you$/, 'I am the AI in Fidxtrade. I read the chart, draw on it, plan trades, set alerts and work the app for you. You press the last button on any order.'],
  [/^(?:thanks?|thank you|thx|ty|merci|asante|murakoze|gracias)(?: (?:you|so much|a lot|very much|sana|cyane|bro))?$/, 'You are welcome.'],
  [/^(?:bye|goodbye|good night|see you|later)$/, 'See you.'],
];
const NOD = /^(?:ok(?:ay)?|k|cool|nice|great|good|perfect|alright|all right|got it|i see|understood|fine)(?: (?:thanks?|thank you|bro|then))?$/;
/** The whole answer to a hello, a thank you or an "okay". Null when there is more in it, or when "okay" answers a question the AI asked. */
export function smallTalk(q: string, last?: string): string | null {
  const t = q.toLowerCase().replace(/[^\p{L}\p{N}' ]/gu, ' ').replace(/\s+/g, ' ').trim(); if (!t || t.length > 40) return null; const hit = HELLO.find(([re]) => re.test(t)); if (hit) return hit[1];
  return NOD.test(t) && !/\?\s*$/.test(last?.trim() ?? '') ? 'Good. Ask when you want the next step.' : null;
}

export type Depth = 'short' | 'normal' | 'deep';
/** How much answer a question wants. "Where is support?" is one line. "Compare both sides and tell me what would change your mind" is not. */
export function depthOf(q: string): Depth {
  const t = noAddress(q).toLowerCase().replace(/\s+/g, ' ').trim(), n = t.split(' ').length;
  if (/\b(?:briefly|in short|short answer|quick(?:ly)?|one (?:line|sentence|word)|yes or no|tl;?dr)\b/.test(t)) return 'short';
  if (/\b(?:in (?:more )?detail|detailed|deep(?:ly|er)?|full (?:analysis|plan|picture|breakdown)|break ?down|step by step|(?:every|each|all the) steps?|check ?list|(?:whole|full|complete) (?:procedure|process)|top down|big picture .*\bplan|pros and cons|scenarios?|compare|strategy for|everything|walk me through|analy[sz]e|analysis|what would (?:change|make)|both sides)\b/.test(t) || n >= 24 || (n >= 14 && /[,;?].*\b(?:and|then|also|but)\b/.test(t))) return 'deep';
  return n <= 7 && !/\b(?:why|how|explain|should|think|plan|pourquoi|comment|kwa nini|kuki)\b/.test(t) ? 'short' : 'normal';
}
