import { DecisionOrders } from './DecisionCard.js';
import { useEffect, useRef, useState } from 'react';
import { px } from '../lib/markets.js';
import { specOf } from '@bwenge/data';
import { openWall } from '../lib/access.js';
import { AiMark, Icon } from '@bwenge/ui';
import { useAi, type AiMessage } from '../lib/useAi.js';
import { RichText } from '../lib/richtext.js';
import { Rate, TeachLine } from './Rate.js';
import { LiteLine, LiveAnswer, WorkWord } from './Working.js';

const AGENT_SUGGESTIONS: string[] = ['Draw the key levels', 'What should I buy or sell now?', 'Plan a trade for me'];
const SUGGESTIONS: string[] = ['Why this setup?', 'What would make it fail?'];

/** A quiet line under the composer, what is left today. */
function CreditLine({ c }: { c: NonNullable<NonNullable<ReturnType<typeof useAi>['account']>['credits']> }) {
  const left = c.dayLimit === null ? null : Math.max(0, c.dayLimit - c.dayUsed), pct = c.dayLimit ? Math.max(0, Math.min(100, (left! / c.dayLimit) * 100)) : 100;
  return <div className="creditline" data-testid="credits" title={`${c.plan} plan · ${c.dayUsed} used today${c.wallet ? ` · ${c.wallet} bought credits` : ''}`}><Icon name="bolt" size={12} /><span>{left === null ? 'Unlimited' : <><b>{left.toLocaleString()}</b> of {c.dayLimit!.toLocaleString()} left today</>}{c.wallet > 0 && <> · +{c.wallet.toLocaleString()}</>}</span><i aria-hidden><u style={{ width: `${pct}%` }} /></i></div>;
}

type Order = NonNullable<AiMessage['proposals']>[number];
/** One order, for one market, that waits for a person's yes. The market is on the card and goes with the order, whatever is on the chart. */
export function OrderCard({ p, onConfirm }: { p: Order; onConfirm?: (p: Order) => Promise<string | null> }) {
  const [done, setDone] = useState<string | null>(null), [working, setWorking] = useState(false), name = specOf(p.symbol).name;
  return <div className={`proposal ${p.direction}`} data-testid="order-card">
    <div className="ph"><b>{p.direction === 'long' ? 'Buy' : 'Sell'}</b><span>{name}</span><small>{p.pair ? 'Buy stop and sell stop, paper' : p.wait ? 'Waiting paper order' : 'Paper order at market'}</small></div>
    <div className="pl"><span><em>{p.wait ? 'Waits for' : 'Price'}</em>{px(p.symbol, p.entry)}</span><span><em>Stop</em>{px(p.symbol, p.stop)}</span><span><em>Target</em>{px(p.symbol, p.target)}</span><span><em>RR</em>{p.rr}</span></div>
    {p.pair && <div className="pl"><span><em>{p.direction === 'long' ? 'Sell stop' : 'Buy stop'}</em>{px(p.symbol, p.pair.entry)}</span><span><em>Stop</em>{px(p.symbol, p.pair.stop)}</span><span><em>Target</em>{px(p.symbol, p.pair.target)}</span></div>}
    {done ? <small role="status">{done}</small> : <div className="pa"><button className="go" disabled={working || !onConfirm} aria-label={`Confirm ${p.direction === 'long' ? 'buy' : 'sell'} ${name}`} onClick={async () => { if (!onConfirm) return; setWorking(true); const problem = await onConfirm(p); setWorking(false); setDone(problem ? `Not opened: ${problem}` : p.wait ? 'Waiting on your paper account.' : 'Opened on your paper account.'); }}>{working ? 'Opening' : 'Confirm'}</button><button disabled={working} onClick={() => setDone('Dismissed. Nothing was opened.')}>Dismiss</button></div>}
    {!done && <small>Nothing is opened until you confirm. Simulated money.</small>}
  </div>;
}

export function AskPanel({ ai, seed, onSeedUsed, onConfirmOrder, onDecide }: { ai: ReturnType<typeof useAi>; seed: string | null; onSeedUsed: () => void; onConfirmOrder?: (p: Order) => Promise<string | null>; /** Puts the orders of a decision on the demo account. */ onDecide?: (path: string, body: object) => Promise<string | null> }) {
  const [gone, setGone] = useState<Record<string, boolean>>({});
  const [text, setText] = useState(''); const end = useRef<HTMLDivElement>(null); const box = useRef<HTMLTextAreaElement>(null);
  const sent = useRef<string | null>(null);
  useEffect(() => { if (seed && ai.available && sent.current !== seed) { sent.current = seed; void ai.ask(seed); onSeedUsed(); } if (!seed) sent.current = null; }, [seed, ai.available]); // eslint-disable-line react-hooks/exhaustive-deps
  // A new answer is read from its first line, where the verdict is.
  const count = useRef(ai.messages.length);
  useEffect(() => { const fresh = ai.messages.length > count.current && !ai.busy && ai.messages.at(-1)?.role === 'assistant'; if (!ai.busy) count.current = ai.messages.length; const rows = end.current?.parentElement?.querySelectorAll('.row'), at = fresh && rows ? rows[Math.max(0, rows.length - 2)] : null; if (at) at.scrollIntoView({ block: 'start' }); else end.current?.scrollIntoView({ block: 'end' }); }, [ai.messages.length, ai.busy]);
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
            {ai.available === true && <TeachLine />}
          </div>
        )}
        {ai.messages.map((m, i) => (
          <div key={i} className={`row ${m.role}`}>
                        <div className={`msg ${m.role}${m.error ? ' err' : ''}`}>
              {m.first && <span className="autotag"><Icon name="eye" size={11} />Your plan</span>}
              {m.auto && <span className="autotag"><Icon name="bolt" size={11} />Auto · new signal</span>}
              {m.role === 'assistant' && !m.error ? <RichText text={m.text} /> : <p>{m.text}</p>}
              {m.steps && m.steps.length > 0 && <div className="steps">{m.steps.map((x, k) => <span key={k}><Icon name="check" size={11} />{x}</span>)}</div>}
              {m.plans?.map((p) => <div key={p.symbol} className={`planmini ${p.direction}`}><b>{p.direction === 'long' ? 'Buy' : 'Sell'}</b><span><em>Market</em>{specOf(p.symbol).name}</span><span><em>Entry</em>{px(p.symbol, p.entry)}</span><span><em>Stop</em>{px(p.symbol, p.stop)}</span><span><em>Target</em>{px(p.symbol, p.targets[0]!)}</span><span><em>RR</em>{p.rr}</span><i title="Drawn on the chart"><Icon name="layers" size={12} /></i></div>)}
              {onDecide && m.decisions?.map((d) => <DecisionOrders key={d.symbol} symbol={d.symbol} legs={d.legs} {...(d.frame ? { frame: d.frame } : {})} act={onDecide} />)}
              {m.proposals?.map((p) => <OrderCard key={p.symbol} p={p} {...(onConfirmOrder ? { onConfirm: onConfirmOrder } : {})} />)}
              {m.alerts?.map((a, k) => <div key={k} className={`alertchip ${a.ok ? '' : 'bad'}`} data-testid="alert-chip"><Icon name="bell" size={13} /><span>{a.ok ? 'Alert set' : 'Alert not set'} · {a.text}{a.ok && a.email && <small> · emailed only to {a.email}</small>}{a.ok && !a.email && !a.warning && <small> · emailed to the owner address</small>}{a.warning && <small className="warn"> · {a.warning}</small>}</span>{a.ok && a.id && !gone[a.id] && <button type="button" aria-label="Cancel this alert" onClick={() => { void fetch('/api/watches/cancel', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'bwenge' }, body: JSON.stringify({ id: a.id }) }).then(() => setGone((g) => ({ ...g, [a.id!]: true }))); }}>Cancel</button>}{a.id && gone[a.id] && <small>cancelled</small>}</div>)}
              {m.run && i === ai.messages.length - 1 && !ai.busy && <Rate key={m.run} id={m.run} />}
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
