/** The instructions a request carried. */
export const sys = (body: any): string => body.system.map((b: any) => b.text).join('');
/** Tests describe a Claude answer as plain JSON; this turns it into the event stream the real service sends. Errors and streams pass through. */
export const asStream = (f: typeof fetch): typeof fetch => (async (u: any, i: any) => {
  const r = await f(u, i); if (!r.ok || r.headers.get('content-type')?.includes('event-stream')) return r;
  const j = (await r.json()) as { content?: any[]; stop_reason?: string; usage?: any }, content = j.content ?? [], ev = (type: string, o: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...o })}\n\n`;
  const body = [ev('message_start', { message: { id: 'msg_t', type: 'message', role: 'assistant', model: 'test', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: j.usage?.input_tokens ?? 0, output_tokens: 0 } } }),
    ...content.flatMap((b, index) => (b.type === 'text' ? [ev('content_block_start', { index, content_block: { type: 'text', text: '' } }), ...(String(b.text).match(/[\s\S]{1,12}/g) ?? []).map((text) => ev('content_block_delta', { index, delta: { type: 'text_delta', text } }))]
      : b.type === 'tool_use' ? [ev('content_block_start', { index, content_block: { type: 'tool_use', id: b.id ?? `t${index}`, name: b.name, input: {} } }), ev('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input ?? {}) } })]
      : [ev('content_block_start', { index, content_block: { type: 'thinking', thinking: '', signature: '' } })]).concat(ev('content_block_stop', { index }))),
    ev('message_delta', { delta: { stop_reason: j.stop_reason ?? (content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn'), stop_sequence: null }, usage: { output_tokens: j.usage?.output_tokens ?? 0 } }), ev('message_stop', {})].join('');
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}) as typeof fetch;
