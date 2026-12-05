import { ThinkFilter } from './util/thinkFilter.js';
import { ifaCapabilitiesPrompt } from './router/ifaPerformance.js';
import type { ProviderAdapter } from './providers/types.js';
import type { ChatMessage } from './types.js';

/**
 * Shared fast path for ordinary conversation with the local IFA model.
 *
 * An ordinary message needs no tools, no planning and no agent loop: it needs a short, stable prompt, the conversation so
 * far, and a stream of tokens from the model. This is exactly that, and nothing else. It is the same inference path the IFA
 * adapter gives every local request (single slot with a fair queue, model check, cancellation, telemetry, prompt cache);
 * the only thing it skips is the general agent runtime wrapped around it, which a plain local chat never used.
 *
 * Who may call it is decided before it runs: the caller (the chat route) has already authenticated the person, checked their
 * plan and fair-use limits and chosen the local model. This service never chooses a model and never falls back to another.
 */
export interface LocalChatInput {
  adapter: ProviderAdapter;
  /** A reserved local model id (ifa-…). The caller resolved it; this service does not substitute another. */
  model: string;
  /** IFA identity plus any per-request extras, already composed. */
  system: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  prompt: string;
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
  requestId?: string;
  userId: string;
  locale?: 'en' | 'rw' | 'fr';
  onToken: (text: string) => void;
  now?: Date;
}
export interface LocalChatResult {
  text: string;
  usage: { input_tokens: number; output_tokens: number };
  timings: { startedAt: number; firstTokenMs: number | null; totalMs: number };
}

/** The exact messages sent to the model. Pure, so the prompt can be tested. */
export function buildLocalChatMessages(i: Pick<LocalChatInput, 'system' | 'history' | 'prompt' | 'locale' | 'now'>): ChatMessage[] {
  return [
    { role: 'system', content: `${i.system}\n\n${ifaCapabilitiesPrompt([], i.locale, i.now)}` },
    ...(i.history ?? []).filter((h) => h.text?.trim()).map((h) => ({ role: h.role, content: h.text }) as ChatMessage),
    { role: 'user', content: i.prompt },
  ];
}

export async function streamLocalChat(i: LocalChatInput): Promise<LocalChatResult> {
  const startedAt = Date.now();
  const filter = new ThinkFilter();
  let text = '', firstTokenMs: number | null = null;
  const usage = { input_tokens: 0, output_tokens: 0 };
  const emit = (visible: string) => { if (!visible) return; if (firstTokenMs === null && visible.trim()) firstTokenMs = Date.now() - startedAt; text += visible; i.onToken(visible); };
  for await (const chunk of i.adapter.stream({
    model: i.model, messages: buildLocalChatMessages(i), maxTokens: i.maxTokens, temperature: i.temperature,
    signal: i.signal, requestId: i.requestId, userId: i.userId, fallbackModel: null,
  })) {
    if (chunk.type === 'text') emit(filter.push(chunk.text));
    else if (chunk.type === 'usage') { usage.input_tokens = chunk.input; usage.output_tokens = chunk.output; }
  }
  emit(filter.flush());
  return { text, usage, timings: { startedAt, firstTokenMs, totalMs: Date.now() - startedAt } };
}
