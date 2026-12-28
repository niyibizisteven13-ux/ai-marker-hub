import type Anthropic from '@anthropic-ai/sdk';
import { AiError, createClaude, listClaudeModels, type Ask, type Claude, type ClaudeMessage } from './claude.js';

/** The AI companies a person can bring a key from. Only these addresses are ever called: a person cannot type one. */
export type ProviderId = 'anthropic' | 'openai' | 'google' | 'xai' | 'deepseek' | 'mistral' | 'groq' | 'openrouter';
interface Provider { id: ProviderId; name: string; /** Where the person makes a key. */ keys: string; base: string; /** The first of these that the key can use, newest first, is chosen. */ prefer: RegExp[]; /** What the company calls the answer's length limit, and the most to ask for. */ cap: ['max_tokens' | 'max_completion_tokens', number]; /** Reports use while streaming only when asked. */ usage: boolean }
export const PROVIDERS: readonly Provider[] = [
  { id: 'openai', name: 'OpenAI', keys: 'https://platform.openai.com/api-keys', base: 'https://api.openai.com/v1', prefer: [/^gpt-\d+(\.\d+)?$/, /^gpt-\d+(\.\d+)?-mini$/, /^gpt-4o$/], cap: ['max_completion_tokens', 16_000], usage: true },
  { id: 'anthropic', name: 'Anthropic', keys: 'https://console.anthropic.com/settings/keys', base: 'https://api.anthropic.com', prefer: [/^claude-sonnet/, /^claude-opus/, /^claude-haiku/], cap: ['max_tokens', 16_000], usage: true },
  { id: 'google', name: 'Google Gemini', keys: 'https://aistudio.google.com/apikey', base: 'https://generativelanguage.googleapis.com/v1beta/openai', prefer: [/^gemini-[\d.]+-flash$/, /^gemini-[\d.]+-pro$/, /^gemini-.*flash/], cap: ['max_tokens', 16_000], usage: true },
  { id: 'xai', name: 'xAI Grok', keys: 'https://console.x.ai', base: 'https://api.x.ai/v1', prefer: [/^grok-\d+(\.\d+)?$/, /^grok-\d/], cap: ['max_tokens', 16_000], usage: true },
  { id: 'deepseek', name: 'DeepSeek', keys: 'https://platform.deepseek.com/api_keys', base: 'https://api.deepseek.com', prefer: [/^deepseek-chat$/, /^deepseek/], cap: ['max_tokens', 8_000], usage: true },
  { id: 'mistral', name: 'Mistral', keys: 'https://console.mistral.ai/api-keys', base: 'https://api.mistral.ai/v1', prefer: [/^mistral-large-latest$/, /^mistral-medium-latest$/, /^mistral-/], cap: ['max_tokens', 8_000], usage: false },
  { id: 'groq', name: 'Groq', keys: 'https://console.groq.com/keys', base: 'https://api.groq.com/openai/v1', prefer: [/gpt-oss-120b/, /llama-.*70b.*versatile/, /llama/], cap: ['max_tokens', 8_000], usage: true },
  { id: 'openrouter', name: 'OpenRouter', keys: 'https://openrouter.ai/keys', base: 'https://openrouter.ai/api/v1', prefer: [/^openrouter\/auto$/], cap: ['max_tokens', 16_000], usage: true },
];
export const providerOf = (id: unknown): Provider | undefined => PROVIDERS.find((p) => p.id === id);
/** Models that do not chat. */
const NOT_CHAT = /embed|whisper|tts|image|audio|moderation|realtime|dall|transcri|search|instruct|codex|guard|vision-preview|rerank|ocr|video|imagen|veo|sora|computer-use|robotics|babbage|davinci|live|native|lyria|aqa|learnlm|gemma|safeguard|orpheus|voxtral|compound/i;
const byVersion = (a: string, b: string) => b.localeCompare(a, 'en', { numeric: true });
export const pickModel = (p: Provider, ids: string[]): string | undefined => { for (const re of p.prefer) { const hit = ids.filter((x) => re.test(x)).sort(byVersion)[0]; if (hit) return hit; } return ids[0]; };

const said = async (r: Response): Promise<string> => { const t = await r.text().catch(() => ''); try { const j = JSON.parse(t) as any, e = Array.isArray(j) ? j[0]?.error : j?.error; return String(e?.message ?? j?.message ?? e ?? t).slice(0, 300); } catch { return t.slice(0, 300); } };
const failed = (p: Provider, status: number, text: string): AiError => {
  if (status === 401 || status === 403 || (status === 400 && /api.?key/i.test(text))) return new AiError('KEY', `${p.name} did not accept this key.`);
  if (status === 402 || (status === 429 && /quota|billing|credit|balance/i.test(text))) return new AiError('PAY', `Your ${p.name} account has no credit left.`);
  if (status === 429 || status === 503 || status === 529) return new AiError('BUSY', `${p.name} is busy. Try again in a minute.`);
  if (status === 404) return new AiError('FAILED', `${p.name} does not offer that model to this key. Pick another one.`);
  return new AiError('FAILED', `${p.name} could not answer right now.`);
};

/** Asks the company what this key can use. That is also the check that the key works; it costs nothing. */
export async function modelsFor(id: ProviderId, key: string, fetcher: typeof fetch = fetch): Promise<{ models: string[]; model: string }> {
  const p = providerOf(id)!; let ids: string[];
  if (id === 'anthropic') ids = await listClaudeModels(key, p.name, fetcher);
  else {
    const get = async (path: string) => { let r: Response; try { r = await fetcher(`${p.base}${path}`, { headers: { authorization: `Bearer ${key}` }, redirect: 'error', signal: AbortSignal.timeout(15_000) }); } catch { throw new AiError('FAILED', `Could not reach ${p.name}. Try again in a moment.`); } if (!r.ok) throw failed(p, r.status, await said(r)); return r.json().catch(() => null) as Promise<any>; };
    if (id === 'openrouter') await get('/key'); // its list of models is public, so it proves nothing about the key
    const j = await get('/models'); ids = (Array.isArray(j?.data) ? j.data : []).map((m: any) => String(m?.id ?? '').replace(/^models\//, '')).filter((x: string) => /^[\w./:@-]{2,100}$/.test(x) && !NOT_CHAT.test(x));
  }
  const model = pickModel(p, ids); if (!model) throw new AiError('FAILED', `${p.name} offers no chat model to this key.`);
  return { model, models: [...new Set([model, ...ids.sort(byVersion)])].slice(0, 60) };
}

/** Some companies refuse a list of choices that does not also say it holds text. */
const strict = (s: any): any => { if (Array.isArray(s)) return s.map(strict); if (!s || typeof s !== 'object') return s; const o: any = {}; for (const [k, v] of Object.entries(s)) o[k] = k === 'enum' || k === 'required' ? v : strict(v); if (Array.isArray(o.enum) && !o.type) o.type = typeof o.enum[0] === 'number' ? 'number' : 'string'; return o; };
type Extra = { /** What the company wants back with the next turn, untouched. */ extra?: unknown };
/** The conversation as the analyst keeps it, in the shape the other companies read. */
export function toChat(system: string, messages: ClaudeMessage[], reasoning: boolean): any[] {
  const out: any[] = [{ role: 'system', content: system }];
  for (const m of messages) {
    if (typeof m.content === 'string') { out.push({ role: m.role, content: m.content }); continue; }
    const text = (m.content as any[]).filter((b) => b.type === 'text').map((b) => String(b.text)).join('\n');
    if (m.role === 'assistant') {
      const calls = m.content.filter((b): b is Anthropic.ToolUseBlockParam => b.type === 'tool_use'), thought = (m.content as any[]).find((b) => b.type === 'other_thought')?.text;
      out.push({ role: 'assistant', content: text || null, ...(reasoning && thought ? { reasoning_content: thought } : {}), ...(calls.length ? { tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) }, ...((c as Extra).extra ? { extra_content: (c as Extra).extra } : {}) })) } : {}) });
    } else {
      for (const b of m.content) if (b.type === 'tool_result') out.push({ role: 'tool', tool_call_id: b.tool_use_id, content: `${b.is_error ? 'ERROR: ' : ''}${typeof b.content === 'string' ? b.content : JSON.stringify(b.content ?? '')}` });
      if (text) out.push({ role: 'user', content: text });
    }
  }
  return out;
}

/** A person's own key, behind the same face as our own AI, so every tool and every check stays the same. */
export function createOwnAi(id: ProviderId, key: string, model: string, o: { fetcher?: typeof fetch; log?: (m: string) => void } = {}): Claude {
  const p = providerOf(id)!, f = o.fetcher ?? fetch, log = o.log ?? ((m: string) => console.warn(`[ai] ${m}`));
  if (id === 'anthropic') return createClaude({ apiKey: key, model, own: p.name, baseUrl: p.base, ...(o.fetcher ? { fetcher: o.fetcher } : {}) });
  const post = async (a: Ask, more: object): Promise<Response> => {
    const [cap, most] = p.cap, body = { model, stream: true, ...(p.usage ? { stream_options: { include_usage: true } } : {}), [cap]: Math.min(most, a.maxTokens ?? 8000), messages: toChat(a.system, a.messages, id === 'deepseek'), ...(a.tools?.length ? { tools: a.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: strict(t.input_schema) } })), tool_choice: a.finish ? 'none' : 'auto' } : {}), ...more };
    const limit = AbortSignal.timeout(120_000);
    try { return await f(`${p.base}/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(body), redirect: 'error', signal: a.signal ? AbortSignal.any([a.signal, limit]) : limit }); }
    catch { if (a.signal?.aborted) throw new AiError('STOPPED', 'Stopped.'); throw new AiError('FAILED', `Could not reach ${p.name}. Try again in a moment.`); }
  };
  return {
    model,
    async ask(a) {
      let r = await post(a, {}), text = '', thought = '', stop: string | null = null, used = { input: 0, output: 0 }; const calls: Array<{ id: string; name: string; args: string; extra?: unknown }> = [];
      if (r.status === 400 && id === 'openai') { const why = await said(r); if (/reasoning_effort|v1\/responses/i.test(why)) r = await post(a, { reasoning_effort: 'none' }); else { log(`${p.name} 400: ${why.slice(0, 200)}`); throw failed(p, 400, why); } }
      if (!r.ok || !r.body) { const why = await said(r); log(`${p.name} ${r.status}: ${why.replaceAll(key, '•').slice(0, 200)}`); throw failed(p, r.status, why); }
      const take = (line: string) => {
        if (!line.startsWith('data:')) return; const raw = line.slice(5).trim(); if (!raw || raw === '[DONE]') return; let j: any; try { j = JSON.parse(raw); } catch { return; }
        if (j.error) throw failed(p, Number(j.error.code) || 500, String(j.error.message ?? ''));
        const u = j.usage ?? j.x_groq?.usage; if (u) used = { input: Number(u.prompt_tokens) || 0, output: Number(u.completion_tokens) || 0 };
        const c = j.choices?.[0]; if (!c) return; if (c.finish_reason) stop = c.finish_reason; const d = c.delta ?? {};
        if (typeof d.reasoning_content === 'string') thought += d.reasoning_content;
        if (typeof d.content === 'string' && d.content) { text += d.content; a.onText?.(d.content); }
        for (const t of Array.isArray(d.tool_calls) ? d.tool_calls : []) { const i = typeof t.index === 'number' ? t.index : t.id ? calls.length : Math.max(0, calls.length - 1), at = (calls[i] ??= { id: '', name: '', args: '' }); if (t.id) at.id = t.id; if (t.function?.name) at.name += t.function.name; if (t.function?.arguments) at.args += t.function.arguments; if (t.extra_content) at.extra = t.extra_content; }
      };
      try { const rd = r.body.getReader(), dec = new TextDecoder(), cut = () => { void rd.cancel().catch(() => {}); }; a.signal?.addEventListener('abort', cut, { once: true }); if (a.signal?.aborted) cut(); /* fetch can lose the signal by now, and their credit would go on being spent */ let buf = ''; for (;;) { const { value, done } = await rd.read(); if (done) break; buf += dec.decode(value, { stream: true }); const parts = buf.split(/\r?\n/); buf = parts.pop() ?? ''; parts.forEach(take); } if (a.signal?.aborted) throw new Error('cut off'); take(buf); }
      catch (e) { if (e instanceof AiError) throw e; if (a.signal?.aborted) throw new AiError('STOPPED', 'Stopped.', { input: used.input, output: Math.ceil(text.length / 3) }); throw new AiError('FAILED', `${p.name} stopped answering. Try again.`); }
      if (stop === 'content_filter') throw new AiError('EMPTY', 'The AI cannot help with that question.', used);
      // A call cut off half-way does not parse, and is not run.
      const whole = stop === 'length' || a.finish ? [] : calls.filter((c) => c?.name).flatMap((c, i) => { try { return [{ type: 'tool_use', id: c.id || `call_${i}`, name: c.name, input: JSON.parse(c.args || '{}'), ...(c.extra ? { extra: c.extra } : {}) } as unknown as Anthropic.ToolUseBlock]; } catch { return []; } });
      const content = [...(thought ? [{ type: 'other_thought', text: thought }] : []), ...(text ? [{ type: 'text', text }] : []), ...whole] as unknown as Anthropic.ContentBlock[];
      return { text: text.trim(), content, calls: whole, stop: stop === 'length' ? 'max_tokens' : whole.length ? 'tool_use' : 'end_turn', spent: used };
    },
  };
}
