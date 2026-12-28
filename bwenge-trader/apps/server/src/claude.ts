import Anthropic from '@anthropic-ai/sdk';

export type ClaudeMessage = Anthropic.MessageParam;
export interface Spent { input: number; output: number }
/** What went wrong, in words a person can read. `spent` is what the unfinished request had already used. */
export class AiError extends Error { constructor(public code: 'LIMIT' | 'BUSY' | 'FAILED' | 'EMPTY' | 'STOPPED' | /** The person's own key was refused. */ 'KEY' | /** The person's own account has no credit. */ 'PAY', message: string, public spent?: Spent, /** Our own key is refused or has no credit: asking again soon is no use. */ public dead?: 'key' | 'credit') { super(message); } }
export interface ClaudeOptions { apiKey: string; model?: string; baseUrl?: string; fetcher?: typeof fetch; /** Tries after a busy or broken answer (default 2). */ retries?: number; log?: (m: string) => void; /** This is a person's own key, from this company: they are told what is wrong with it. */ own?: string }
export interface Ask { system: string; messages: ClaudeMessage[]; tools?: Anthropic.Tool[]; /** The model must answer now, with no more tools. */ finish?: boolean; effort?: 'low' | 'medium' | 'high'; maxTokens?: number; onText?: (piece: string) => void; signal?: AbortSignal }

/** Cached input is cheaper to read and a little dearer to write: counted as the plain input tokens that cost the same. */
const plainInput = (u: Pick<Anthropic.Usage, 'input_tokens' | 'cache_creation_input_tokens' | 'cache_read_input_tokens'>) => Math.round((u.input_tokens ?? 0) + 1.25 * (u.cache_creation_input_tokens ?? 0) + 0.1 * (u.cache_read_input_tokens ?? 0));

/** The one place that talks to Claude: streaming, retries, caching of the fixed instructions, and plain errors. */
export function createClaude(o: ClaudeOptions) {
  const model = o.model || 'claude-sonnet-5-5', log = o.log ?? ((m: string) => console.warn(`[ai] ${m}`)), effortOk = !/haiku-4|sonnet-4-5|opus-4-1/.test(model);
  const client = new Anthropic({ apiKey: o.apiKey, ...(o.baseUrl ? { baseURL: o.baseUrl.replace(/\/$/, '') } : {}), ...(o.fetcher ? { fetch: o.fetcher as never } : {}), timeout: 90_000, maxRetries: o.retries ?? 2 });
  return {
    model,
    async ask(a: Ask): Promise<{ text: string; content: Anthropic.ContentBlock[]; calls: Anthropic.ToolUseBlock[]; stop: string | null; spent: Spent }> {
      let heard = '', started: Spent | undefined;
      try {
        const stream = client.messages.stream({
          model, max_tokens: a.maxTokens ?? 8000, system: [{ type: 'text', text: a.system, cache_control: { type: 'ephemeral' } }], messages: a.messages, cache_control: { type: 'ephemeral' },
          ...(a.tools?.length ? { tools: a.tools, ...(a.finish ? { tool_choice: { type: 'none' as const } } : {}) } : {}), ...(effortOk ? { output_config: { effort: a.effort ?? 'medium' } } : {}),
        }, a.signal ? { signal: a.signal } : undefined);
        stream.on('streamEvent', (e) => { if (e.type === 'message_start') started = { input: plainInput(e.message.usage), output: 0 }; }); stream.on('text', (t) => { heard += t; a.onText?.(t); });
        const m = await stream.finalMessage(), stop = m.stop_reason as string | null, spent = { input: plainInput(m.usage), output: m.usage.output_tokens ?? 0 };
        if (stop === 'refusal') throw new AiError('EMPTY', 'The AI cannot help with that question.', spent);
        // Only a finished tool turn is safe to run: a call cut off half-way can still look complete.
        const calls = stop === 'tool_use' ? m.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use') : [];
        if (stop === 'max_tokens') log(`answer cut off at ${spent.output} tokens`);
        return { text: m.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join('\n').trim(), content: m.content, calls, stop, spent };
      } catch (e) {
        if (e instanceof AiError) throw e;
        if (e instanceof Anthropic.APIUserAbortError || a.signal?.aborted) throw new AiError('STOPPED', 'Stopped.', started && { input: started.input, output: Math.ceil(heard.length / 3) });
        if (e instanceof Anthropic.RateLimitError || (e instanceof Anthropic.APIError && e.status === 529)) throw new AiError('BUSY', 'The AI is busy. Try again in a minute.');
        if (o.own && (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError)) throw new AiError('KEY', `${o.own} did not accept this key.`);
        if (o.own && e instanceof Anthropic.APIError && /credit balance|billing/i.test(e.message)) throw new AiError('PAY', `Your ${o.own} account has no credit left.`);
        if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) { log('the API key was refused'); throw new AiError('FAILED', 'The AI could not answer right now.', undefined, 'key'); }
        if (e instanceof Anthropic.APIError && /credit balance|billing/i.test(e.message)) { log('the API account has no credit left'); throw new AiError('FAILED', 'The AI could not answer right now.', undefined, 'credit'); }
        if (e instanceof Anthropic.APIConnectionError) throw new AiError('FAILED', 'Could not reach the AI service. Try again in a moment.');
        log(e instanceof Anthropic.APIError ? `request refused (${e.status}): ${e.message.slice(0, 200)}` : `failed: ${(e as Error).message}`); throw new AiError('FAILED', 'The AI could not answer right now.');
      }
    },
  };
}
export type Claude = Pick<ReturnType<typeof createClaude>, 'model' | 'ask'>;
/** The models a person's own Anthropic key can use. */
export async function listClaudeModels(apiKey: string, name: string, fetcher?: typeof fetch): Promise<string[]> {
  const client = new Anthropic({ apiKey, baseURL: 'https://api.anthropic.com', ...(fetcher ? { fetch: fetcher as never } : {}), timeout: 15_000, maxRetries: 0 });
  try { return (await client.models.list({ limit: 50 })).data.map((m) => m.id); }
  catch (e) { if (e instanceof Anthropic.APIError && (e.status === 401 || e.status === 403)) throw new AiError('KEY', `${name} did not accept this key.`); throw new AiError('FAILED', `Could not reach ${name}. Try again in a moment.`); }
}
