import { useEffect, useRef, useState } from 'react';
import { Icon, type IconName } from '@bwenge/ui';
import { useAi, type AiMessage } from '../lib/useAi.js';
import { RichText } from '../lib/richtext.js';
import { Spark } from './Spark.js';

const AGENT_SUGGESTIONS: Array<[IconName, string]> = [['layers', 'Draw the key levels'], ['target', 'Plan a trade for me'], ['candle', 'Does Swift trend work?'], ['news', 'Is it safe to trade now?']];
const SUGGESTIONS: Array<[IconName, string]> = [['target', 'Why this setup?'], ['stop', 'What would make it fail?'], ['scale', 'How do I manage it?'], ['clock', 'Why no signal now?']];

/** A quiet line under the composer, like the main Bwenge chat: what is left today. */
function CreditLine({ c }: { c: NonNullable<NonNullable<ReturnType<typeof useAi>['account']>['credits']> }) {
  const left = c.dayLimit === null ? null : Math.max(0, c.dayLimit - c.dayUsed), pct = c.dayLimit ? Math.max(0, Math.min(100, (left! / c.dayLimit) * 100)) : 100;
  return <div className="creditline" data-testid="credits" title={`${c.plan} plan · ${c.dayUsed} used today${c.wallet ? ` · ${c.wallet} bought credits` : ''}`}><Icon name="bolt" size={12} /><span>{left === null ? 'Unlimited' : <><b>{left.toLocaleString()}</b> of {c.dayLimit!.toLocaleString()} left today</>}{c.wallet > 0 && <> · +{c.wallet.toLocaleString()}</>}</span><i aria-hidden><u style={{ width: `${pct}%` }} /></i></div>;
}

/** A new answer appears within a blink: it is revealed in about half a second instead of dropping in all at once (instantly for anyone who prefers reduced motion). */
export function Typed({ text }: { text: string }) {
  const [n, setN] = useState(() => (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches ? text.length : 0));
  useEffect(() => { if (n >= text.length) return; const step = Math.max(4, Math.ceil(text.length / 36)); const t = setTimeout(() => setN((v) => Math.min(text.length, v + step)), 16); return () => clearTimeout(t); }, [n, text]);
  return <RichText text={n >= text.length ? text : text.slice(0, n)} />;
}
export function AskPanel({ ai, seed, onSeedUsed, onConfirmOrder }: { ai: ReturnType<typeof useAi>; seed: string | null; onSeedUsed: () => void; onConfirmOrder?: (p: NonNullable<AiMessage['proposal']>) => Promise<string | null> }) {
  const [decided, setDecided] = useState<Record<number, string>>({}); const [working, setWorking] = useState<number | null>(null); const [gone, setGone] = useState<Record<string, boolean>>({});
  const [text, setText] = useState(''); const end = useRef<HTMLDivElement>(null); const box = useRef<HTMLTextAreaElement>(null);
  const sent = useRef<string | null>(null);
  useEffect(() => { if (seed && ai.available && sent.current !== seed) { sent.current = seed; void ai.ask(seed); onSeedUsed(); } if (!seed) sent.current = null; }, [seed, ai.available]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [ai.messages.length, ai.busy]);
  if (ai.available === false) return <div className="empty" data-testid="ai-off"><span className="emptyicon"><Icon name="sparkle" size={26} /></span><h3>AI analyst is off</h3><p className="tiny" style={{ justifyContent: 'center' }}>The server needs an Anthropic key (ANTHROPIC_API_KEY) to turn it on.</p></div>;
  const send = () => { const q = text; setText(''); if (box.current) box.current.style.height = 'auto'; void ai.ask(q); };
  return (
    <div className="ask" data-testid="ask">
      <div className="askhead"><img className="logo" src="/bwenge.svg" alt="" width={26} height={26} /><b>Bwenge AI</b><button className={`modechip ${ai.agentMode ? 'on' : ''}`} onClick={() => ai.setAgentMode(!ai.agentMode)} aria-pressed={ai.agentMode} title="Agent: reads the market, draws on the chart, plans a position and can backtest"><Icon name="bolt" size={12} /> Agent</button>{(ai.layer.drawings.length > 0 || ai.layer.plan) && <button className="ib" onClick={ai.clearLayer} aria-label="Clear chart drawings" title="Remove the AI drawings from the chart"><Icon name="layers" size={14} /></button>}{ai.messages.length > 0 && <button className="ib" onClick={ai.clear} aria-label="Clear" title="Clear"><Icon name="trash" size={14} /></button>}</div>
      <div className="msgs" role="log" aria-live="polite">
        {ai.messages.length === 0 && (
          <div className="askempty">
            <img className="logo big" src="/bwenge.svg" alt="" width={48} height={48} />
            <h3>Ask about this chart</h3>
            <div className="sugg">{(ai.agentMode ? AGENT_SUGGESTIONS : SUGGESTIONS).map(([icon, q]) => <button key={q} className="suggpill" onClick={() => void ai.ask(q)} disabled={ai.busy || ai.available !== true}><Icon name={icon} size={14} />{q}</button>)}</div>
          </div>
        )}
        {ai.messages.map((m, i) => (
          <div key={i} className={`row ${m.role}`}>
            {m.role === 'assistant' && <img className="logo tiny" src="/bwenge.svg" alt="" width={24} height={24} />}
            <div className={`msg ${m.role}${m.error ? ' err' : ''}`}>
              {m.auto && <span className="autotag"><Icon name="bolt" size={11} />Auto · new signal</span>}
              {m.role === 'assistant' && !m.error ? (m.fresh ? <Typed text={m.text} /> : <RichText text={m.text} />) : <p>{m.text}</p>}
              {m.steps && m.steps.length > 0 && <div className="steps">{m.steps.map((x, k) => <span key={k}><Icon name="check" size={11} />{x}</span>)}</div>}
              {m.plan && <div className={`planmini ${m.plan.direction}`}><b>{m.plan.direction === 'long' ? 'BUY' : 'SELL'}</b><span><em>Entry</em>{m.plan.entry.toFixed(2)}</span><span><em>Stop</em>{m.plan.stop.toFixed(2)}</span><span><em>Target</em>{m.plan.targets[0]!.toFixed(2)}</span><span><em>RR</em>{m.plan.rr}</span><i title="Drawn on the chart"><Icon name="layers" size={12} /></i></div>}
              {m.proposal && <div className={`proposal ${m.proposal.direction}`}>
                <div className="ph"><b>{m.proposal.direction === 'long' ? 'BUY' : 'SELL'}</b>Paper order at market</div>
                <div className="pl"><span><em>Price</em>{m.proposal.entry.toFixed(2)}</span><span><em>Stop</em>{m.proposal.stop.toFixed(2)}</span><span><em>Target</em>{m.proposal.target.toFixed(2)}</span><span><em>RR</em>{m.proposal.rr}</span></div>
                {decided[i] ? <small role="status">{decided[i]}</small> : <div className="pa"><button className="go" disabled={working === i || !onConfirmOrder} onClick={async () => { if (!onConfirmOrder) return; setWorking(i); const problem = await onConfirmOrder(m.proposal!); setWorking(null); setDecided((d) => ({ ...d, [i]: problem ? `Not opened: ${problem}` : 'Opened on your paper account.' })); }}>{working === i ? 'Opening' : 'Confirm'}</button><button disabled={working === i} onClick={() => setDecided((d) => ({ ...d, [i]: 'Dismissed. Nothing was opened.' }))}>Dismiss</button></div>}
                {!decided[i] && <small>Nothing is opened until you confirm. Simulated money.</small>}
              </div>}
              {m.alerts?.map((a, k) => <div key={k} className={`alertchip ${a.ok ? '' : 'bad'}`} data-testid="alert-chip"><Icon name="bell" size={13} /><span>{a.ok ? 'Alert set' : 'Alert not set'} · {a.text}{a.ok && a.email && <small> · emailed only to {a.email}</small>}{a.ok && !a.email && !a.warning && <small> · emailed to the owner address</small>}{a.warning && <small className="warn"> · {a.warning}</small>}</span>{a.ok && a.id && !gone[a.id] && <button type="button" aria-label="Cancel this alert" onClick={() => { void fetch('/api/watches/cancel', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'bwenge' }, body: JSON.stringify({ id: a.id }) }).then(() => setGone((g) => ({ ...g, [a.id!]: true }))); }}>Cancel</button>}{a.id && gone[a.id] && <small>cancelled</small>}</div>)}
              {m.link && <a className="upgrade" href={m.link} target="_blank" rel="noopener noreferrer"><Icon name="bolt" size={13} /> Renew credits</a>}
              {(m.credits !== undefined || (m.unverified && m.unverified.length > 0)) && (
                <div className="meta">
                  {m.credits !== undefined && <span className="spent" title="Charged to your Bwenge credits"><Icon name="bolt" size={11} />−{m.credits}</span>}
                  {m.unverified && m.unverified.length > 0 && <span className="flag" title={`These prices are not levels from the engine: ${m.unverified.join(', ')}. Trust the signal card.`}><Icon name="info" size={12} /> check prices</span>}
                </div>
              )}
            </div>
          </div>
        ))}
        {ai.busy && <div className="row assistant"><div className="thinking" role="status"><Spark size={16} /><span>{ai.liveSteps.length ? `${ai.liveSteps[ai.liveSteps.length - 1]}…` : 'Thinking'}</span></div></div>}
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <textarea ref={box} value={text} rows={1} onChange={(e) => { setText(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(110, e.target.scrollHeight)}px`; }} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (text.trim().length >= 2 && !ai.busy && ai.available === true) send(); } }} maxLength={500} placeholder="Ask Bwenge…" aria-label="Ask the AI analyst" disabled={ai.available !== true} />
        <button type="submit" className="send" disabled={ai.busy || text.trim().length < 2 || ai.available !== true} aria-label="Send" title="Send (Enter)"><Icon name="send" size={15} /></button>
      </form>
      {ai.account?.credits && <CreditLine c={ai.account.credits} />}
    </div>
  );
}
