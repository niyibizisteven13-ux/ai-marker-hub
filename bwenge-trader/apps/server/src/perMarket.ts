import { marketIn, specOf, takeMarket, type SymbolId } from '@bwenge/data';
import type { AiReply } from './ai.js';
import { AiError } from './claude.js';
import { route } from './liteAgent.js';

/** Work that belongs to one market: made with another market's prices it would be wrong. */
const OWN = new Set(['plan_trade', 'wait_trade', 'stop_pair', 'paper_order', 'set_watch', 'entry_alert', 'ask_price', 'position_size', 'mail_signals']);
const PIECES = /\s*(?:[;\n]|,(?!\d)|\.(?=\s)|\band then\b|\band also\b|\band\b|\bthen\b|\balso\b|\bplus\b|&)\s*/i, VERB = /\b(?:buy|sell|long|short|plan|set|put|place|open|make|give|find|show|draw|alert|notify|tell|remind|e-?mail|watch|enter|trade|how|what|why|is|don'?t|not|never|close|cancel|avoid|skip)\b/i;
export const MOST = 4;
export interface Part { symbol: SymbolId; q: string }

/** The words before the market's name: "buy " in "buy gold". */
const before = (text: string) => { const w = text.split(/\s+/); for (let i = 1; i <= w.length; i++) if (marketIn(w.slice(0, i).join(' '))) return w.slice(0, i - 1).join(' '); return ''; };
/** One request for each market that is named: "buy gold and sell bitcoin at 90,000" is two. Words without a market stay with the market before them. */
export function piecesOf(q: string): Part[] {
  const out: Part[] = []; let lead = '';
  for (const p of q.split(PIECES).map((x) => x.trim()).filter(Boolean)) {
    const id = marketIn(p), last = out.at(-1);
    if (!id) { if (last) last.q += ` and ${p}`; else lead = `${lead}${p} `; } else if (last?.symbol === id) last.q += ` and ${p}`;
    else { const text = !last || VERB.test(p) ? p : `${before(last.q)} ${p}`.trim(); out.push({ symbol: id, q: `${lead}${text}` }); lead = ''; }
  }
  return out;
}
/**
 * The markets a request must be done on, when that is not simply the one on the chart. Null: nothing here belongs to another market.
 * An order, a plan or an alert is always made with the prices of the market that was named, whatever is on the screen.
 */
export function marketsFor(q: string, here: SymbolId, priceOf: (id: SymbolId) => number): Part[] | null {
  const parts = piecesOf(q), ids = new Set(parts.map((p) => p.symbol)), to = marketIn(q);
  if (ids.size > 1) { if (!parts.some((p) => isOwn(p, priceOf)) && !isOwn({ symbol: here, q }, priceOf)) return null; const asked = parts.filter((p) => !NOT.test(p.q)); return asked.length ? asked : null; }
  return to && to !== here && isOwn({ symbol: to, q }, priceOf) ? [{ symbol: to, q }] : null;
}
const NOT = /^(?:please |but |and |ok )*(?:do not|don'?t|never|not|no|avoid|skip)\b/i, isOwn = (p: Part, priceOf: (id: SymbolId) => number) => !!route(p.q, { symbol: p.symbol, price: priceOf(p.symbol) })?.jobs.some((j) => OWN.has(j.tool));
/** Every market a text names, in order. */
export function marketsIn(q: string): SymbolId[] { const out: SymbolId[] = []; let rest = q; for (let i = 0; i < 12; i++) { const m = takeMarket(rest); if (!m) break; out.push(m.id); rest = m.rest; } return out; }
/** An order that names two markets at once ("buy gold or bitcoin") is asked about, never guessed. Null: it is clear. */
export function whichOne(q: string, priceOf: (id: SymbolId) => number): string | null {
  for (const p of piecesOf(q)) { const other = marketsIn(p.q).find((id) => id !== p.symbol); if (other && !NOT.test(p.q) && isOwn(p, priceOf)) return `That names ${specOf(p.symbol).name} and ${specOf(other).name} together. Which one is it for?`; }
  return null;
}

/** Does a request on each market it names, and brings the answers together. Every order and alert keeps its own market. */
export async function eachMarket(parts: Part[], one: (p: Part, onText?: (t: string) => void) => Promise<AiReply>, onText?: (t: string) => void): Promise<AiReply> {
  if (parts.length === 1) { const p = parts[0]!, r = await one(p, onText); return { ...r, symbol: p.symbol, ...(r.plan || r.proposal || r.drawings?.length ? { ui: { ...r.ui, symbol: p.symbol } } : {}) }; }
  const all: AiReply[] = []; let answer = '', failed: unknown; const say = (t: string) => { answer += t; onText?.(t); };
  for (const p of parts.slice(0, MOST)) {
    say(`${answer ? '\n\n' : ''}**${specOf(p.symbol).name}**\n`);
    try { const r = await one(p, onText); answer += r.answer; all.push({ ...r, symbol: p.symbol }); }
    catch (e) { if (e instanceof AiError && e.code === 'STOPPED') throw e; failed = e; say(e instanceof AiError ? e.message : 'That did not work. Try again.'); }
  }
  if (!all.length) throw failed; if (parts.length > MOST) say(`\n\nI did the first ${MOST} markets. Ask again for the rest.`);
  const usage = all.map((r) => r.usage).filter((u) => !!u);
  return { answer, unverified: [...new Set(all.flatMap((r) => r.unverified))], steps: [...new Set(all.flatMap((r) => r.steps ?? []))], trace: all.flatMap((r) => r.trace ?? []), parts: all, ...(usage.length ? { usage: { model: usage[0]!.model, input: usage.reduce((a, u) => a + u.input, 0), output: usage.reduce((a, u) => a + u.output, 0) } } : {}) };
}
