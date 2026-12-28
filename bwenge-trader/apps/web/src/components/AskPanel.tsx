import { useEffect, useRef, useState } from 'react';
import { px } from '../lib/markets.js';
import { openWall } from '../lib/access.js';
import { AiMark, Icon } from '@bwenge/ui';
import { useAi, type AiMessage } from '../lib/useAi.js';
import { RichText } from '../lib/richtext.js';
import { LiteLine, LiveAnswer, WorkWord } from './Working.js';

const AGENT_SUGGESTIONS: string[] = ['Draw the key levels', 'What should I buy or sell now?', 'Plan a trade for me'];
const SUGGESTIONS: string[] = ['Why this setup?', 'What would make it fail?'];

/** A quiet line under the composer, what is left today. */
function CreditLine({ c }: { c: NonNullable<NonNullable<ReturnType<typeof useAi>['account']>['credits']> }) {
  const left = c.dayLimit === null ? null : Math.max(0, c.dayLimit - c.dayUsed), pct = c.dayLimit ? Math.max(0, Math.min(100, (left! / c.dayLimit) * 100)) : 100;
  return <div className="creditline" data-testid="credits" title={`${c.plan} plan · ${c.dayUsed} used today${c.wallet ? ` · ${c.wallet} bought credits` : ''}`}><Icon name="bolt" size={12} /><span>{left === null ? 'Unlimited' : <><b>{left.toLocaleString()}</b> of {c.dayLimit!.toLocaleString()} left today</>}{c.wallet > 0 && <> · +{c.wallet.toLocaleString()}</>}</span><i aria-hidden><u style={{ width: `${pct}%` }} /></i></div>;
}

export function AskPanel({ symbol, ai, seed, onSeedUsed, onConfirmOrder }: { symbol: string; ai: ReturnType<typeof useAi>; seed: string | null; onSeedUsed: () => void; onConfirmOrder?: (p: NonNullable<AiMessage['proposal']>) => Promise<string | null> }) {
  const [decided, setDecided] = useState<Record<number, string>>({}); const [working, setWorking] = useState<number | null>(null); const [gone, setGone] = useState<Record<string, boolean>>({});
  const [text, setText] = useState(''); const end = useRef<HTMLDivElement>(null); const box = useRef<HTMLTextAreaElement>(null);
  const sent = useRef<string | null>(null);
  useEffect(() => { if (seed && ai.available && sent.current !== seed) { sent.current = seed; void ai.ask(seed); onSeedUsed(); } if (!seed) sent.current = null; }, [seed, ai.available]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [ai.messages.length, ai.busy]);
  // Follows the words as they come, unless the person has scrolled up to read.
  useEffect(() => { const b = end.current?.parentElement; if (b && b.scrollHeight - b.scrollTop - b.clientHeight < 90) end.current!.scrollIntoView({ block: 'end' }); }, [ai.liveText]);
  if (ai.available === false) return <div className="empty" data-testid="ai-off"><span className="emptyicon"><Icon name="ai" size={26} /></span><h3>AI analyst is off</h3><p className="tiny" style={{ justifyContent: 'center' }}>The server needs an Anthropic key (ANTHROPIC_API_KEY) to turn it on.</p></div>;
  const send = () => { const q = text; setText(''); if (box.current) box.current.style.height = 'auto'; void ai.ask(q); };
  return (
    <div className="ask" data-testid="ask">
      <div className="askhead"><AiMark size={20} /><b>Ask</b><button className={`modechip ${ai.agentMode ? 'on' : ''}`} onClick={() => ai.setAgentMode(!ai.agentMode)} aria-pressed={ai.agentMode} title="Agent: reads the market, draws on the chart, plans a position and can backtest">Agent</button>{(ai.layer.drawings.length > 0 || ai.layer.plan) && <button className="ib" onClick={ai.clearLayer} aria-label="Clear chart drawings" title="Remove the AI drawings from the chart"><Icon name="layers" size={14} /></button>}{ai.messages.length > 0 && <button className="ib" onClick={ai.clear} aria-label="Clear" title="Clear"><Icon name="trash" size={14} /></button>}</div>
      <div className="msgs" role="log" aria-live="polite">
        {ai.messages.length === 0 && (
          <div className="askempty">
            <AiMark size={44} />
            <div className="sugg">{(ai.agentMode ? AGENT_SUGGESTIONS : SUGGESTIONS).map((q) => <button key={q} className="suggpill" onClick={() => void ai.ask(q)} disabled={ai.busy || ai.available !== true}>{q}<Icon name="up" size={14} /></button>)}</div>
          </div>
        )}
        {ai.messages.map((m, i) => (
          <div key={i} className={`row ${m.role}`}>
                        <div className={`msg ${m.role}${m.error ? ' err' : ''}`}>
              {m.first && <span className="autotag"><Icon name="eye" size={11} />Your plan</span>}
              {m.auto && <span className="autotag"><Icon name="bolt" size={11} />Auto · new signal</span>}
              {m.role === 'assistant' && !m.error ? <RichText text={m.text} /> : <p>{m.text}</p>}
              {m.steps && m.steps.length > 0 && <div className="steps">{m.steps.map((x, k) => <span key={k}><Icon name="check" size={11} />{x}</span>)}</div>}
              {m.plan && <div className={`planmini ${m.plan.direction}`}><b>{m.plan.direction === 'long' ? 'Buy' : 'Sell'}</b><span><em>Entry</em>{px(symbol, m.plan.entry)}</span><span><em>Stop</em>{px(symbol, m.plan.stop)}</span><span><em>Target</em>{px(symbol, m.plan.targets[0]!)}</span><span><em>RR</em>{m.plan.rr}</span><i title="Drawn on the chart"><Icon name="layers" size={12} /></i></div>}
              {m.proposal && <div className={`proposal ${m.proposal.direction}`}>
                <div className="ph"><b>{m.proposal.direction === 'long' ? 'Buy' : 'Sell'}</b>{m.proposal.pair ? 'Buy stop and sell stop, paper' : m.proposal.wait ? 'Waiting paper order' : 'Paper order at market'}</div>
                <div className="pl"><span><em>{m.proposal.wait ? 'Waits for' : 'Price'}</em>{px(symbol, m.proposal.entry)}</span><span><em>Stop</em>{px(symbol, m.proposal.stop)}</span><span><em>Target</em>{px(symbol, m.proposal.target)}</span><span><em>RR</em>{m.proposal.rr}</span></div>
                {m.proposal.pair && <div className="pl"><span><em>{m.proposal.direction === 'long' ? 'Sell stop' : 'Buy stop'}</em>{px(symbol, m.proposal.pair.entry)}</span><span><em>Stop</em>{px(symbol, m.proposal.pair.stop)}</span><span><em>Target</em>{px(symbol, m.proposal.pair.target)}</span></div>}
                {decided[i] ? <small role="status">{decided[i]}</small> : <div className="pa"><button className="go" disabled={working === i || !onConfirmOrder} onClick={async () => { if (!onConfirmOrder) return; setWorking(i); const problem = await onConfirmOrder(m.proposal!); setWorking(null); setDecided((d) => ({ ...d, [i]: problem ? `Not opened: ${problem}` : m.proposal!.wait ? 'Waiting on your paper account.' : 'Opened on your paper account.' })); }}>{working === i ? 'Opening' : 'Confirm'}</button><button disabled={working === i} onClick={() => setDecided((d) => ({ ...d, [i]: 'Dismissed. Nothing was opened.' }))}>Dismiss</button></div>}
                {!decided[i] && <small>Nothing is opened until you confirm. Simulated money.</small>}
              </div>}
              {m.alerts?.map((a, k) => <div key={k} className={`alertchip ${a.ok ? '' : 'bad'}`} data-testid="alert-chip"><Icon name="bell" size={13} /><span>{a.ok ? 'Alert set' : 'Alert not set'} · {a.text}{a.ok && a.email && <small> · emailed only to {a.email}</small>}{a.ok && !a.email && !a.warning && <small> · emailed to the owner address</small>}{a.warning && <small className="warn"> · {a.warning}</small>}</span>{a.ok && a.id && !gone[a.id] && <button type="button" aria-label="Cancel this alert" onClick={() => { void fetch('/api/watches/cancel', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'bwenge' }, body: JSON.stringify({ id: a.id }) }).then(() => setGone((g) => ({ ...g, [a.id!]: true }))); }}>Cancel</button>}{a.id && gone[a.id] && <small>cancelled</small>}</div>)}
              {m.lite && i === ai.messages.length - 1 && !ai.busy && <LiteLine more={m.lite.more} {...(m.lite.why ? { why: m.lite.why } : {})} onMain={() => void ai.ask(ai.messages[i - 1]?.text ?? '', { main: true })} />}
              {m.wall && <button className="upgrade" onClick={() => openWall(m.wall!)}>{m.wall === 'key' ? 'AI key' : 'Continue'}</button>}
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
        {ai.busy && ai.liveText && <div className="row assistant"><div className="msg assistant" data-testid="live-answer"><LiveAnswer text={ai.liveText} /></div></div>}
        {ai.busy && !ai.liveText && <div className="row assistant"><div className="thinking" role="status"><AiMark size={18} busy /><WorkWord step={ai.liveSteps[ai.liveSteps.length - 1]} /></div></div>}
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <textarea ref={box} value={text} rows={1} onChange={(e) => { setText(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(110, e.target.scrollHeight)}px`; }} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (text.trim().length >= 2 && !ai.busy && ai.available === true) send(); } }} maxLength={500} placeholder="Ask about this chart" aria-label="Ask the AI analyst" disabled={ai.available !== true} />
        {ai.busy ? <button type="button" className="send" onClick={ai.stop} aria-label="Stop" title="Stop"><i className="stopdot" aria-hidden /></button> : <button type="submit" className="send" disabled={text.trim().length < 2 || ai.available !== true} aria-label="Send" title="Send (Enter)"><Icon name="send" size={15} /></button>}
      </form>
      {ai.account?.credits && <CreditLine c={ai.account.credits} />}
    </div>
  );
}
