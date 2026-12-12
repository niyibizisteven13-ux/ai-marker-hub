import { useEffect, useRef, useState } from 'react';
import { Icon, type IconName } from '@bwenge/ui';
import { useAi } from '../lib/useAi.js';
import { RichText } from '../lib/richtext.js';

const QUICK: Array<[IconName, string]> = [['target', 'Is my position right?'], ['news', 'Any news risk now?'], ['scale', 'Size my trade']];
const SUGGESTIONS: Array<[IconName, string, string]> = [['target', 'Why this setup?', 'What the engine saw'], ['stop', 'What would make it fail?', 'Where the idea is wrong'], ['scale', 'How do I manage the position?', 'Partials, stop to entry'], ['clock', 'Why no signal right now?', 'What is missing']];

/** What is left to spend: the plan's daily allowance plus any bought credits. Same numbers as Bwenge. */
function CreditMeter({ c }: { c: NonNullable<NonNullable<ReturnType<typeof useAi>['account']>['credits']> }) {
  const planLeft = c.dayLimit === null ? null : Math.max(0, c.dayLimit - c.dayUsed), left = planLeft === null ? null : planLeft + c.wallet;
  const pct = c.dayLimit ? Math.min(100, Math.round((c.dayUsed / c.dayLimit) * 100)) : 0;
  return (
    <div className="creditbar" data-testid="credits" title={`${c.plan} plan · today ${c.dayUsed}${c.dayLimit === null ? '' : ` of ${c.dayLimit}`} credits used · ${c.wallet} bought credits`}>
      <span className="cb-ico"><Icon name="bolt" size={15} /></span>
      <div className="cb-main"><div className="cb-top"><b>{left === null ? '∞' : left.toLocaleString()}</b><span>credits left</span></div><div className="cb-track" aria-hidden><i style={{ width: `${c.dayLimit ? 100 - pct : 100}%` }} /></div></div>
      <em>{c.plan}</em>
    </div>
  );
}

export function AskPanel({ ai, seed, onSeedUsed }: { ai: ReturnType<typeof useAi>; seed: string | null; onSeedUsed: () => void }) {
  const [text, setText] = useState(''); const end = useRef<HTMLDivElement>(null); const box = useRef<HTMLTextAreaElement>(null);
  const sent = useRef<string | null>(null);
  useEffect(() => { if (seed && ai.available && sent.current !== seed) { sent.current = seed; void ai.ask(seed); onSeedUsed(); } if (!seed) sent.current = null; }, [seed, ai.available]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [ai.messages.length, ai.busy]);
  if (ai.available === false) return <div className="empty" data-testid="ai-off"><span className="emptyicon"><Icon name="sparkle" size={26} /></span><h3>AI analyst is off</h3><p className="tiny" style={{ justifyContent: 'center' }}>The server needs an Anthropic key (ANTHROPIC_API_KEY) to turn it on.</p></div>;
  const send = () => { const q = text; setText(''); if (box.current) box.current.style.height = 'auto'; void ai.ask(q); };
  return (
    <div className="ask" data-testid="ask">
      <div className="askhead">
        <img className="logo" src="/bwenge.svg" alt="" width={36} height={36} />
        <div className="asktitle"><b>Bwenge AI</b><span>Market analyst · explains the engine's levels, never changes them</span></div>
        {ai.messages.length > 0 && <button className="ib" onClick={ai.clear} aria-label="Clear the conversation" title="Clear the conversation"><Icon name="trash" size={15} /></button>}
      </div>
      {ai.account?.credits && <CreditMeter c={ai.account.credits} />}
      <div className="msgs" role="log" aria-live="polite">
        {ai.messages.length === 0 && (
          <div className="askempty">
            <img className="logo big" src="/bwenge.svg" alt="" width={60} height={60} />
            <h3>Ask about this chart</h3>
            <p>Plain answers about the setup, the risk and the plan.</p>
            <div className="sugg">{SUGGESTIONS.map(([icon, q, sub]) => <button key={q} className="suggcard" onClick={() => void ai.ask(q)} disabled={ai.busy || ai.available !== true}><Icon name={icon} size={18} /><b>{q}</b><span>{sub}</span></button>)}</div>
          </div>
        )}
        {ai.messages.map((m, i) => (
          <div key={i} className={`row ${m.role}`}>
            {m.role === 'assistant' && <img className="logo tiny" src="/bwenge.svg" alt="" width={24} height={24} />}
            <div className={`msg ${m.role}${m.error ? ' err' : ''}`}>
              {m.role === 'assistant' && !m.error ? <RichText text={m.text} /> : <p>{m.text}</p>}
              {m.link && <a className="upgrade" href={m.link} target="_blank" rel="noopener noreferrer"><Icon name="bolt" size={13} /> Get credits</a>}
              {(m.credits !== undefined || (m.unverified && m.unverified.length > 0)) && (
                <div className="meta">
                  {m.credits !== undefined && <span className="spent" title="Charged to your Bwenge credits"><Icon name="bolt" size={11} />−{m.credits}</span>}
                  {m.unverified && m.unverified.length > 0 && <span className="flag" title={`These prices are not levels from the engine: ${m.unverified.join(', ')}. Trust the signal card.`}><Icon name="info" size={12} /> check prices</span>}
                </div>
              )}
            </div>
          </div>
        ))}
        {ai.busy && <div className="row assistant"><img className="logo tiny" src="/bwenge.svg" alt="" width={24} height={24} /><div className="msg assistant typing" aria-label="The AI is writing"><i /><i /><i /></div></div>}
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <textarea ref={box} value={text} rows={1} onChange={(e) => { setText(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(140, e.target.scrollHeight)}px`; }} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (text.trim().length >= 2 && !ai.busy && ai.available === true) send(); } }} maxLength={500} placeholder="Ask Bwenge about this chart…" aria-label="Ask the AI analyst" disabled={ai.available !== true} />
        <div className="composer-bar">
          <div className="quick">{QUICK.map(([icon, q]) => <button type="button" key={q} className="qchip" onClick={() => { setText(q); box.current?.focus(); }} disabled={ai.available !== true}><Icon name={icon} size={13} />{q}</button>)}</div>
          <span className="cnt" aria-hidden>{text.length > 380 ? `${500 - text.length}` : ''}</span>
          <button type="submit" className="send" disabled={ai.busy || text.trim().length < 2 || ai.available !== true} aria-label="Send" title="Send (Enter)"><Icon name="send" size={17} /></button>
        </div>
      </form>
      <p className="mistakes">Bwenge AI can make mistakes. Check the levels on the signal card.</p>
    </div>
  );
}
