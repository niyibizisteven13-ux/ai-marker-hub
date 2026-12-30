import { useEffect, useRef, useState, type ReactNode } from 'react';
import { openWall } from '../lib/access.js';
import { AiMark, Icon } from '@bwenge/ui';
import type { useAi } from '../lib/useAi.js';
import { AgentTools, type AgentToolsProps } from './AgentCard.js';
import { RichText } from '../lib/richtext.js';
import { tidy } from '../lib/typer.js';
import { Rate } from './Rate.js';
import { LiteLine, WorkWord } from './Working.js';

const QUICK: Array<[label: string, question: string]> = [
  ['Why this move?', 'Why did price move like this? Name the key prices.'],
  ['Key levels', 'Draw the key levels'],
  ['Check my plan', 'Check the plan on this chart. What would make it fail?'],
];

/** The AI, one line under the chart. The answer opens above the line, so the chart never leaves the screen; the full chat is one click away. */
export function AskBar({ ai, chatOpen, onOpenChat, tools, left, quiet }: { /** Another line to ask the AI is open. */ quiet?: boolean; /** What stands before the question, on the same line. */ left?: ReactNode; ai: ReturnType<typeof useAi>; chatOpen: boolean; onOpenChat: () => void; tools: AgentToolsProps }) {
  const [text, setText] = useState(''); const [open, setOpen] = useState(false); const input = useRef<HTMLInputElement>(null);
  // Only an answer to a question asked from this line opens here.
  const from = useRef(0); const last = ai.messages[ai.messages.length - 1], answer = open && !ai.busy && ai.messages.length > from.current && last?.role === 'assistant' ? last : null;
  useEffect(() => { if (chatOpen || ai.messages.length === 0) setOpen(false); }, [chatOpen, ai.messages.length]);
  const [near, setNear] = useState(false);
  if (ai.available !== true) return left ? <section className="askbar"><div className="ab-row">{left}</div></section> : null;
  const send = (q: string) => { if (q.trim().length < 2 || ai.busy) return; from.current = ai.messages.length; setOpen(true); setText(''); void ai.ask(q); };
  const step = ai.liveSteps[ai.liveSteps.length - 1];
  return (
    <section className="askbar" aria-label="Ask AI">
      {!chatOpen && open && (ai.busy || answer) && (
        <div className={`ab-answer${answer?.error ? ' err' : ''}`} role="status" onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}>
          <AiMark size={18} busy={ai.busy} />
          <div className="ab-text">{answer ? (answer.error ? answer.text : <RichText text={answer.text} />) : ai.liveText ? <RichText text={tidy(ai.liveText)} /> : <WorkWord step={step} />}
            {answer?.run && !ai.busy && <Rate key={answer.run} id={answer.run} />}
            {answer?.lite && <LiteLine more={answer.lite.more} {...(answer.lite.why ? { why: answer.lite.why } : {})} onMain={() => void ai.ask(ai.messages[ai.messages.length - 2]?.text ?? '', { main: true })} />}
            {answer?.wall && <button className="upgrade" onClick={() => openWall(answer.wall!)}>{answer.wall === 'key' ? 'AI key' : 'Continue'}</button>}
            {answer?.link && <a className="upgrade" href={answer.link} target="_blank" rel="noopener noreferrer">Renew credits</a>}
            {answer?.unverified && answer.unverified.length > 0 && <span className="flag" title={`Not levels from the engine: ${answer.unverified.join(', ')}`}><Icon name="info" size={12} /> check prices</span>}
          </div>
          {answer && <button className="ib" onClick={onOpenChat} aria-label={answer.proposals ? 'Review order' : 'Open chat'} title={answer.proposals ? 'Review order' : 'Open chat'}><Icon name="expand" size={14} /></button>}
          {answer && <button className="ib" onClick={() => { setOpen(false); input.current?.focus(); }} aria-label="Close answer" title="Close"><Icon name="x" size={14} /></button>}
        </div>
      )}
      <div className="ab-row">
        {left}<span className="grow" />
        {!chatOpen && !quiet && <div className="ab-field" onFocus={() => setNear(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setNear(false); }}>
          <form onSubmit={(e) => { e.preventDefault(); send(text); }}>
            <input ref={input} value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder="Ask about this chart" aria-label="Ask about this chart" />
            {ai.busy ? <button type="button" onClick={ai.stop} aria-label="Stop" title="Stop"><i className="stopdot" aria-hidden /></button> : <button type="submit" disabled={text.trim().length < 2} aria-label="Ask" title="Ask"><Icon name="up" size={15} /></button>}
          </form>
          {near && !ai.busy && !text && !answer && <div className="ab-quick">{QUICK.map(([label, q]) => <button key={label} onMouseDown={(e) => e.preventDefault()} onClick={() => { send(q); setNear(false); }} disabled={ai.busy}>{label}</button>)}</div>}
        </div>}
        <AgentTools {...tools} />
      </div>
    </section>
  );
}
