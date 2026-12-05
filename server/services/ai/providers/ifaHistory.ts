import { createHash } from 'node:crypto';
import type { ChatMessage } from '../types.js';

/**
 * History trimming that keeps llama.cpp's prompt cache useful.
 *
 * llama.cpp reuses work only for the part of a prompt that is IDENTICAL to the previous prompt in its slot, counted from the
 * start. A conversation grows at the end, so as long as the beginning of the prompt does not change, each turn only has to
 * process the new message. A plain sliding window breaks that: once the history is full, every turn drops the oldest
 * exchange, the start of the prompt moves, and the whole prompt is reprocessed on every turn, which on a CPU takes tens of
 * seconds.
 *
 * Here the oldest exchanges are dropped only at fixed anchor points: an exchange is an anchor when a hash of its own text falls
 * on a boundary (about one in `anchorEvery`). The retained history starts at the first anchor that lets everything after it
 * fit, so the start of the prompt stays the same for several consecutive turns and only moves, once, when the next anchor is
 * needed. The result depends only on the conversation text, so it needs no server-side state and is the same on every server.
 */
const size = (messages: ChatMessage[]) => Buffer.byteLength(JSON.stringify(messages));
const isAnchor = (pair: ChatMessage[], every: number) =>
  every <= 1 || createHash('sha1').update(String(pair[0].content)).digest().readUInt16BE(0) % every === 0;

export interface StableTrim { messages: ChatMessage[]; dropped: number }

/** `messages` is [system, user, assistant, ..., user]. Returns it unchanged unless it is plain alternating text and too long. */
export function stableHistoryTrim(messages: ChatMessage[], limitBytes: number, anchorEvery = 2): StableTrim {
  const last = messages[messages.length - 1];
  if (messages.length < 4 || messages[0]?.role !== 'system' || last?.role !== 'user') return { messages, dropped: 0 };
  const history = messages.slice(1, -1);
  if (history.length % 2 !== 0 || history.some((m, i) => m.role !== (i % 2 === 0 ? 'user' : 'assistant') || typeof m.content !== 'string' || m.tool_calls?.length || m.providerState)) return { messages, dropped: 0 };
  if (size(history) <= limitBytes) return { messages, dropped: 0 };
  const pairs = Array.from({ length: history.length / 2 }, (_, i) => history.slice(i * 2, i * 2 + 2));
  const fits = (from: number) => size(pairs.slice(from).flat()) <= limitBytes;
  let start = -1;
  for (let i = 1; i < pairs.length; i++) if (isAnchor(pairs[i], anchorEvery) && fits(i)) { start = i; break; }   // earliest anchor that fits
  if (start < 0) for (let i = 1; i < pairs.length; i++) if (fits(i)) { start = i; break; }                       // no anchor fits: earliest pair that does
  if (start < 0) start = pairs.length;                                                                           // not even the newest exchange fits
  return { messages: [messages[0], ...pairs.slice(start).flat(), last], dropped: start };
}

const intEnv = (value: string | undefined, fallback: number, min: number) => { const n = Number(value); return Number.isInteger(n) && n >= min ? n : fallback; };
/** Bytes of earlier conversation sent to the local model. IFA_LOCAL_HISTORY_BYTES (default 4800, at least 400). */
export const ifaHistoryBytes = (env: Record<string, string | undefined> = process.env) => intEnv(env.IFA_LOCAL_HISTORY_BYTES, 4800, 400);
/** Roughly one exchange in this many can be a cut point (default 3, the best of 2 to 8 in a measured sweep). Larger = the start moves less often but drops more at once. */
export const ifaAnchorEvery = (env: Record<string, string | undefined> = process.env) => intEnv(env.IFA_LOCAL_HISTORY_ANCHOR_PAIRS, 3, 1);
