import type { AgentEvent, AgentResult, AttachmentRef, ChatMessage, ContentPart, KnowledgePassage, ToolCall, ToolContext, ToolOutput } from './types.js';
import { isRetryable, type ProviderAdapter } from './providers/types.js';
import type { ToolRegistry } from './tools/registry.js';
import { ThinkFilter } from './util/thinkFilter.js';
import { truncate } from './util/text.js';

const envInt = (v: string | undefined, d: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 1 ? Math.min(max, Math.floor(n)) : d;
};

export interface RunOptions {
  system: string;
  /** Conversation so far (no system message). The last item is normally the new user message. */
  messages: ChatMessage[];
  ctx: ToolContext;
  model: string;
  onEvent?: (e: AgentEvent) => void;
  temperature?: number;
  maxTokens?: number;
  maxTurns?: number;
  /** Internal local-only shortcut for a validated standalone arithmetic expression. */
  directArithmetic?: string;
  /** Restrict which tools the model may use in this run. */
  toolNames?: string[];
  onRetry?: () => void;
  /** Correlation id passed to the provider layer for logs/metrics. */
  requestId?: string;
  /** Per-run fallback model from the routing policy; null disables fallback. */
  fallbackModel?: string | null;
}

export interface RuntimeConfig {
  maxRetries?: number;
  retryDelayMs?: number;
  toolTimeoutMs?: number;
  maxToolResultChars?: number;
  maxParallelTools?: number;
  /** Label for UI events, e.g. "Claude". Never shown to normal users by default. */
  providerLabel?: string;
}

/**
 * One provider-agnostic agent loop: stream -> collect tool calls -> run tools -> repeat.
 * Replaces the separate provider-specific loops with a single tested implementation.
 */
export class AgentRuntime {
  private cfg: Required<RuntimeConfig>;

  constructor(private adapter: ProviderAdapter, private tools: ToolRegistry, cfg: RuntimeConfig = {}) {
    this.cfg = {
      maxRetries: cfg.maxRetries ?? 3,
      retryDelayMs: cfg.retryDelayMs ?? 800,
      toolTimeoutMs: cfg.toolTimeoutMs ?? 90_000,
      maxToolResultChars: cfg.maxToolResultChars ?? 20_000,
      maxParallelTools: cfg.maxParallelTools ?? envInt(process.env.AGENT_PARALLEL_TOOLS, 6, 16),
      providerLabel: cfg.providerLabel ?? adapter.name,
    };
  }

  async run(opts: RunOptions): Promise<AgentResult> {
    const emit = (e: AgentEvent) => { try { opts.onEvent?.(e); } catch { /* UI errors must not break the loop */ } };
    const history: ChatMessage[] = [...opts.messages];
    const attachments: AttachmentRef[] = [];
    const sources: KnowledgePassage[] = [];
    const usage = { input_tokens: 0, output_tokens: 0 };
    // Big tasks (a report from several datasets, many files) need many steps; tools of one step run in parallel.
    const maxTurns = opts.maxTurns ?? envInt(process.env.AGENT_MAX_TURNS, 24, 60);
    const defs = this.tools.definitions(opts.toolNames);
    let finalText = '';

    // A deterministic numeric answer needs neither an initial model call nor a synthesis call.
    if (opts.directArithmetic && defs.some(d => d.name === 'calculate_arithmetic')) {
      if (opts.ctx.signal?.aborted) throw opts.ctx.signal.reason;
      const id = 'ifa_arithmetic_' + Date.now().toString(36);
      const call: ToolCall = { id, type: 'function', function: { name: 'calculate_arithmetic', arguments: JSON.stringify({ expression: opts.directArithmetic }) } };
      const result = await this.runOne(call, opts.ctx, emit, new Set(['calculate_arithmetic']));
      const text = result.text.startsWith('ERROR:') ? result.text : opts.directArithmetic + ' = ' + result.text;
      history.push({ role: 'assistant', content: text });
      emit({ type: 'text', data: { text, provider: this.cfg.providerLabel } });
      emit({ type: 'usage', data: { ...usage, model: opts.model } });
      emit({ type: 'done', data: {} });
      return { text, messages: history, attachments, sources, usage, hitMaxTurns: false };
    }

    for (let turn = 0; turn < maxTurns; turn++) {
      const { text, calls, providerState } = await this.streamTurn(opts, history, defs, emit, usage);
      finalText = text;

      if (!calls.length) {
        history.push({ role: 'assistant', content: text });
        emit({ type: 'usage', data: { ...usage, model: opts.model } });
        emit({ type: 'done', data: {} });
        return { text, messages: history, attachments, sources, usage, hitMaxTurns: false };
      }

      history.push({ role: 'assistant', content: text || null, tool_calls: calls, ...(providerState ? { providerState } : {}) });
      const results = await this.runTools(calls, opts.ctx, emit, new Set(defs.map(d=>d.name)));
      const shown: ContentPart[] = [];
      for (const r of results) {
        history.push({ role: 'tool', tool_call_id: r.id, name: r.name, content: r.text });
        for (const a of r.attachments) { attachments.push(a); emit({ type: 'attachment', data: a }); }
        if (r.sources.length) { sources.push(...r.sources); emit({ type: 'sources', data: { passages: r.sources } }); }
        for (const img of r.images) shown.push({ type: 'text', text: img.label ?? 'Image' }, { type: 'image_url', image_url: { url: `data:${img.mime};base64,${img.base64}` } });
      }
      // Images from tools (PDF pages) follow the tool results as a user turn, the only place models accept them.
      if (shown.length) history.push({ role: 'user', content: shown });
    }

    // Out of turns: ask once for a final answer without tools so the user is never left with nothing.
    history.push({ role: 'user', content: 'You have used all available tool steps. Reply to the user now with what you have, without calling tools.' });
    const final = await this.streamTurn({ ...opts, toolNames: [] }, history, [], emit, usage);
    history.push({ role: 'assistant', content: final.text });
    emit({ type: 'usage', data: { ...usage, model: opts.model } });
    emit({ type: 'done', data: { hitMaxTurns: true } });
    return { text: final.text || finalText, messages: history, attachments, sources, usage, hitMaxTurns: true };
  }

  private async streamTurn(
    opts: RunOptions,
    history: ChatMessage[],
    defs: ReturnType<ToolRegistry['definitions']>,
    emit: (e: AgentEvent) => void,
    usage: { input_tokens: number; output_tokens: number },
  ): Promise<{ text: string; calls: ToolCall[]; providerState?: ChatMessage['providerState'] }> {
    for (let attempt = 0; ; attempt++) {
      const filter = new ThinkFilter();
      let text = '';
      let emitted = false;
      const calls = new Map<number, { id?: string; name: string; args: string }>();
      let turnUsage = { input: 0, output: 0 };
      let providerState: ChatMessage['providerState'];
      try {
        const stream = this.adapter.stream({
          model: opts.model,
          messages: [{ role: 'system', content: opts.system }, ...history],
          tools: defs.length ? defs : undefined,
          temperature: opts.temperature,
          maxTokens: opts.maxTokens,
          signal: opts.ctx.signal,
          requestId: opts.requestId,
          userId: opts.ctx.userId,
          fallbackModel: opts.fallbackModel,
        });
        for await (const c of stream) {
          if (c.type === 'text') {
            const visible = filter.push(c.text);
            if (visible) { text += visible; emitted = true; emit({ type: 'text', data: { text: visible, provider: this.cfg.providerLabel } }); }
          } else if (c.type === 'tool_call') {
            const cur = calls.get(c.index) ?? { id: undefined, name: '', args: '' };
            if (c.id) cur.id = c.id;
            if (c.name) cur.name += c.name;
            if (c.args) cur.args += c.args;
            calls.set(c.index, cur);
          } else if (c.type === 'usage') {
            turnUsage = { input: c.input, output: c.output };
          } else if (c.type === 'provider_state') {
            providerState = { provider: c.provider, content: c.content };
          } else if (c.type === 'server_tool') {
            // Searches the provider runs itself show in the activity line like our own tools.
            emit({ type: 'tool_call', data: { id: c.id, name: c.name, input: c.input } });
          } else if (c.type === 'server_tool_result') {
            emit({ type: 'tool_result', data: { id: c.id, name: c.name, output: c.ok ? 'done' : 'failed', isError: !c.ok } });
          }
        }
        const tail = filter.flush();
        if (tail) { text += tail; emit({ type: 'text', data: { text: tail, provider: this.cfg.providerLabel } }); }
        usage.input_tokens += turnUsage.input;
        usage.output_tokens += turnUsage.output;
        const list: ToolCall[] = [...calls.entries()]
          .sort((a, b) => a[0] - b[0])
          .filter(([, v]) => v.name)
          .map(([i, v]) => ({ id: v.id || `call_${Date.now().toString(36)}_${i}`, type: 'function' as const, function: { name: v.name, arguments: v.args || '{}' } }));
        return { text: text.trim() ? text : text, calls: list, providerState };
      } catch (err) {
        if (opts.ctx.signal?.aborted) throw err;
        if (isRetryable(err) && attempt < this.cfg.maxRetries) {
          opts.onRetry?.();
          if (emitted) emit({ type: 'turn_reset', data: { reason: String((err as Error).message).slice(0, 120) } });
          await new Promise((r) => setTimeout(r, this.cfg.retryDelayMs * (attempt + 1)));
          continue;
        }
        throw err;
      }
    }
  }

  private async runTools(calls: ToolCall[], ctx: ToolContext, emit: (e: AgentEvent) => void, allowed:Set<string>) {
    type R = { id: string; name: string; text: string; attachments: AttachmentRef[]; sources: KnowledgePassage[]; images: NonNullable<ToolOutput['images']> };
    const results: R[] = new Array(calls.length);
    let next = 0;
    const worker = async () => {
      while (next < calls.length) {
        const i = next++;
        results[i] = await this.runOne(calls[i], ctx, emit, allowed);
      }
    };
    await Promise.all(Array.from({ length: Math.min(this.cfg.maxParallelTools, calls.length) }, worker));
    return results;
  }

  private async runOne(call: ToolCall, ctx: ToolContext, emit: (e: AgentEvent) => void, allowed:Set<string>) {
    const name = call.function.name;
    const id = call.id;
    const finish = (text: string, isError = false, attachments: AttachmentRef[] = [], sources: KnowledgePassage[] = [], images: NonNullable<ToolOutput['images']> = []) => {
      const out = truncate(text, this.cfg.maxToolResultChars, '\n[output truncated]');
      emit({ type: 'tool_result', data: { id, name, output: out, isError } });
      return { id, name, text: out, attachments, sources, images };
    };

    let input: unknown;
    try {
      input = call.function.arguments ? JSON.parse(call.function.arguments) : {};
    } catch (e) {
      emit({ type: 'tool_call', data: { id, name, input: null } });
      return finish(`ERROR: the arguments for ${name} were not valid JSON (${(e as Error).message}). Call the tool again with valid JSON.`, true);
    }
    emit({ type: 'tool_call', data: { id, name, input } });

    if(!allowed.has(name))return finish('ERROR: tool is not permitted for this request.',true);
    const tool = this.tools.get(name);
    if (!tool) return finish(`ERROR: unknown tool "${name}". Available tools: ${this.tools.names().join(', ')}.`, true);
    const problem = this.tools.validate(name, input);
    if (problem) return finish(`ERROR: invalid arguments for ${name}: ${problem}. Fix them and call the tool again.`, true);

    try {
      const timeout = AbortSignal.timeout(tool.timeoutMs ?? this.cfg.toolTimeoutMs);
      const signal = ctx.signal ? AbortSignal.any([ctx.signal, timeout]) : timeout;
      const out = await tool.execute(input, { ...ctx, signal });
      return finish(out.text, !!out.isError, out.attachments ?? [], out.sources ?? [], out.images ?? []);
    } catch (e: any) {
      // Never leak secrets or stack traces to the model or the user.
      const msg = String(e?.message ?? e).replace(/(sk-[\w-]{10,}|Bearer\s+[\w.-]{10,}|api[_-]?key["':\s=]+[\w.-]{10,})/gi, '[redacted]').split('\n')[0].slice(0, 300);
      return finish(`ERROR: ${name} failed: ${msg}`, true);
    }
  }
}
