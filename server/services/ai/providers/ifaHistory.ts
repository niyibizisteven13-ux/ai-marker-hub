import type { ChatMessage } from '../types.js';

/**
 * History trimming that keeps llama.cpp's prompt cache useful.
 *
 * llama.cpp reuses work only for the part of a prompt that is IDENTICAL to the previous prompt in its slot, counted from the
 * start. A conversation grows at the end, so as long as the start of the prompt does not change, each turn only has to process
 * the new message. A plain sliding window breaks that: once the history is full, every turn drops the oldest exchange, the start of
 * the prompt moves, and the whole prompt is reprocessed on every turn. On a CPU that is tens of seconds per message.
 *
 * Hysteresis instead: let the history grow until it passes `capBytes`, then keep only the newest exchanges that fit `keepBytes`
 * and let it grow again. The start of the prompt then stays the same for many turns and moves once per cut. The person sees the
 * same amount of conversation on average as with a sliding window, but the model has to reread it only on a cut.
 *
 * This is stateless and deterministic: the cut points are found by replaying the conversation from its first exchange, so they
 * depend only on the conversation text. Every server computes the same result and no per-user state is stored.
 */
const len = (m: ChatMessage) => Buffer.byteLength(JSON.stringify(m));

export interface StableTrim { messages: ChatMessage[]; dropped: number }

/** `messages` is [system, user, assistant, ..., user]. Returned unchanged unless it is plain alternating text that exceeds the cap. */
export function stableHistoryTrim(messages: ChatMessage[], capBytes: number, keepBytes: number): StableTrim {
  const last = messages[messages.length - 1];
  if (messages.length < 4 || messages[0]?.role !== 'system' || last?.role !== 'user') return { messages, dropped: 0 };
  const history = messages.slice(1, -1);
  if (history.length % 2 !== 0 || history.some((m, i) => m.role !== (i % 2 === 0 ? 'user' : 'assistant') || typeof m.content !== 'string' || m.tool_calls?.length || m.providerState)) return { messages, dropped: 0 };
  const n = history.length / 2;
  // P[k] = sum over the first k exchanges of (bytes of both messages + 2 separators). The JSON array of exchanges s..k has 1 + P[k] - P[s] bytes.
  const P = [0]; for (let i = 0; i < n; i++) P.push(P[i] + len(history[2 * i]) + len(history[2 * i + 1]) + 2);
  const bytes = (s: number, k: number) => 1 + P[k] - P[s];
  if (bytes(0, n) <= capBytes) return { messages, dropped: 0 };
  let start = 0;
  for (let k = 1; k <= n; k++) {
    if (bytes(start, k) > capBytes) {
      let s = k;                                              // the newest exchanges that fit the keep budget, at least the newest one
      while (s - 1 > start && bytes(s - 1, k) <= keepBytes) s--;
      start = Math.min(s, k - 1);
    }
  }
  if (start >= n || bytes(start, n) > capBytes) start = n;     // even the newest exchange alone is too large: send no history
  return { messages: [messages[0], ...history.slice(2 * start), last], dropped: start };
}

const intEnv = (value: string | undefined, fallback: number, min: number) => { const x = Number(value); return Number.isInteger(x) && x >= min ? x : fallback; };
/**
 * Most earlier conversation, in bytes, sent to the local model before a cut. IFA_LOCAL_HISTORY_BYTES (default 3200, at least 400).
 *
 * Why not larger: one llama.cpp slot holds one conversation's cache. When several people take turns, most requests find another
 * person's prompt in the cache, and then the cost of a request is simply the size of its prompt, history included. Measured
 * (docs/IFA_HOMEPAGE_LATENCY.md, simulated at 40 prompt tokens/s): cache hits on every turn favour a large cap, a miss on every
 * turn favours a small one. 3200/1000 improves on the old 2400-byte sliding window in both cases. With several cache slots
 * (`llama-server -np 3`) larger values such as 8000/1600 are worth trying.
 */
export const ifaHistoryBytes = (env: Record<string, string | undefined> = process.env) => intEnv(env.IFA_LOCAL_HISTORY_BYTES, 3200, 400);
/** How much of the newest conversation survives a cut. IFA_LOCAL_HISTORY_KEEP_BYTES (default 1000). Smaller = a cheaper reread after each cut, less memory right after it. */
export const ifaHistoryKeepBytes = (env: Record<string, string | undefined> = process.env) => intEnv(env.IFA_LOCAL_HISTORY_KEEP_BYTES, 1000, 100);
