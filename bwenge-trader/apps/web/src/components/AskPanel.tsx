import { useEffect, useRef, useState } from 'react';
import { Icon } from '@bwenge/ui';
import { useAi } from '../lib/useAi.js';

const SUGGESTIONS = ['Why this setup?', 'What would make it fail?', 'How do I manage the position?', 'Why no signal right now?'];

export function AskPanel({ ai, seed, onSeedUsed }: { ai: ReturnType<typeof useAi>; seed: string | null; onSeedUsed: () => void }) {
  const [text, setText] = useState(''); const end = useRef<HTMLDivElement>(null);
  useEffect(() => { if (seed && ai.available) { void ai.ask(seed); onSeedUsed(); } }, [seed, ai.available]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [ai.messages.length, ai.busy]);
  if (ai.available === false) return <div className="empty" data-testid="ai-off"><span className="emptyicon"><Icon name="sparkle" size={26} /></span><h3>AI analyst is off</h3><p className="tiny" style={{ justifyContent: 'center' }}>The server needs an Anthropic key (ANTHROPIC_API_KEY) to turn it on.</p></div>;
  return (
    <div className="ask" data-testid="ask">
      <div className="askhead"><span className="aibadge"><Icon name="sparkle" size={14} /> Bwenge AI</span><span className="sub">Explains the engine's levels. It cannot change them.</span>{ai.messages.length > 0 && <button className="ib" onClick={ai.clear} aria-label="Clear the conversation" title="Clear"><Icon name="trash" size={14} /></button>}</div>
      <div className="msgs" role="log" aria-live="polite">
        {ai.messages.length === 0 && <div className="sugg">{SUGGESTIONS.map((s) => <button key={s} className="toggle" onClick={() => void ai.ask(s)} disabled={ai.busy || ai.available !== true}>{s}</button>)}</div>}
        {ai.messages.map((m, i) => (
          <div key={i} className={`msg ${m.role}${m.error ? ' err' : ''}`}>{m.text}{m.unverified && m.unverified.length > 0 && <span className="flag" title={`These prices are not levels from the engine: ${m.unverified.join(', ')}. Trust the signal card.`}><Icon name="info" size={13} /> check prices</span>}</div>
        ))}
        {ai.busy && <div className="msg assistant typing" aria-label="The AI is writing"><i /><i /><i /></div>}
        <div ref={end} />
      </div>
      <form className="askbox" onSubmit={(e) => { e.preventDefault(); const q = text; setText(''); void ai.ask(q); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder="Ask about this chart…" aria-label="Ask the AI analyst" disabled={ai.available !== true} />
        <button type="submit" disabled={ai.busy || text.trim().length < 2 || ai.available !== true} aria-label="Send" title="Send"><Icon name="send" size={17} /></button>
      </form>
    </div>
  );
}
