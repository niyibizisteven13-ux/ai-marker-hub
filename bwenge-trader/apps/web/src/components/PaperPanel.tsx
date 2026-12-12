import { useState } from 'react';
import { Icon } from '@bwenge/ui';
import type { usePaper, PaperOrder, PaperStats } from '../lib/usePaper.js';
import { useRuns } from '../lib/useRuns.js';
import { Spark } from './Spark.js';

const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const R = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}R`; const pct = (v: number) => `${Math.round(v * 100)}%`;
const stamp = (t: number) => new Date(t).toISOString().slice(5, 16).replace('T', ' ');
export interface Idea { id: string; dir: 'buy' | 'sell'; entry: number; stop: number; target: number; rr: number }

function Curve({ pts }: { pts: number[] }) {
  if (pts.length < 2) return <p className="tiny">The curve appears after the first finished trade.</p>;
  const W = 300, H = 70, lo = Math.min(0, ...pts), hi = Math.max(0, ...pts), span = hi - lo || 1, x = (i: number) => (i / (pts.length - 1)) * W, y = (v: number) => H - 4 - ((v - lo) / span) * (H - 8), up = pts[pts.length - 1]! >= 0, col = up ? 'var(--green)' : 'var(--red)';
  const d = pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  return <svg className="equity" viewBox={`0 0 ${W} ${H}`} style={{ height: 70 }} role="img" aria-label="Results in R over time"><line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="rgba(255,255,255,.18)" strokeDasharray="3 4" /><path d={d} fill="none" stroke={col} strokeWidth="2" strokeLinejoin="round" /></svg>;
}
function Col({ title, s, tone }: { title: string; s: PaperStats; tone: string }) {
  return <div className="sccol"><b className={tone}>{title}</b><div><span>Trades</span><em>{s.trades}</em></div><div><span>Win rate</span><em title={s.trades ? `95% range ${pct(s.ci[0])} to ${pct(s.ci[1])}` : ''}>{s.trades ? pct(s.winRate) : '–'}</em></div><div><span>Avg</span><em className={s.avgR >= 0 ? 'up' : 'down'}>{s.trades ? R(s.avgR) : '–'}</em></div><div><span>Total</span><em className={s.totalR >= 0 ? 'up' : 'down'}>{s.trades ? R(s.totalR) : '–'}</em></div>{!s.reliable && <small>{s.trades < 30 ? `${30 - s.trades} more trades to trust it` : ''}</small>}</div>;
}
function Row({ o, onCancel }: { o: PaperOrder; onCancel?: () => void }) {
  const long = o.signal.direction === 'long', closed = o.status === 'closed' || o.status === 'cancelled', r = closed ? o.rNet ?? 0 : o.floatingR ?? null, p = closed ? o.pnl ?? 0 : o.floatingPnl ?? null;
  return <div className="prow"><span className={`dir ${long ? 'buy' : 'sell'}`}>{long ? 'BUY' : 'SELL'}</span><span className={`src ${o.source}`}>{o.source === 'ai' ? 'AI' : 'Engine'}</span>
    <div className="pmid"><b>{o.signal.entryPrice.toFixed(2)}</b><small>S/L {o.signal.stopLoss.toFixed(2)} · T/P {o.signal.takeProfits[0]!.toFixed(2)} · {o.lots.toFixed(2)} lot</small>{closed && <small>{o.outcome === 'tp' ? 'Target hit' : o.outcome === 'sl' ? 'Stopped' : o.outcome === 'expired' ? 'Never triggered' : 'Cancelled'} · {o.closedAt ? stamp(o.closedAt) : ''}</small>}{!closed && <small>{o.status === 'pending' ? 'Waiting for the entry price' : 'Open'}</small>}</div>
    <div className="pres">{r !== null && <b className={r >= 0 ? 'up' : 'down'}>{R(r)}</b>}{p !== null && <small className={p >= 0 ? 'up' : 'down'}>{p >= 0 ? '+' : '−'}${money(Math.abs(p))}</small>}{onCancel && <button className="ghost" onClick={onCancel} aria-label="Cancel">×</button>}</div></div>;
}

export function PaperPanel({ paper, ideas, followed }: { paper: ReturnType<typeof usePaper>; ideas: Idea[]; followed: Set<string> }) {
  const { snap, busy, msg, act } = paper; const [confirm, setConfirm] = useState(false);
  if (!snap) return <div className="stack" data-testid="paper"><div className="btdata"><Spark size={12} /> Loading</div></div>;
  const plan = snap.ideas.plan, all = snap.score.all;
  return (
    <div className="stack" data-testid="paper">
      <div className="card paperhead">
        <div className="pbal"><span>Demo balance</span><b>${money(snap.balance)}</b><em className={snap.floating >= 0 ? 'up' : 'down'}>{snap.floating >= 0 ? '+' : '−'}${money(Math.abs(snap.floating))} open</em></div>
        <div className="ptoggles">
          <button className={`modechip ${snap.autoFollow.ai ? 'on' : ''}`} aria-pressed={snap.autoFollow.ai} disabled={busy} onClick={() => void act('auto', { ai: !snap.autoFollow.ai })} title="Follow every plan the AI agent makes">AI plans</button>
          <button className={`modechip ${snap.autoFollow.engine ? 'on' : ''}`} aria-pressed={snap.autoFollow.engine} disabled={busy} onClick={() => void act('auto', { engine: !snap.autoFollow.engine })} title="Follow every new signal from the rules engine">Engine signals</button>
        </div>
        <p className="tiny">Simulated money. Risk {snap.riskPercent}% per trade, spread and slippage included. No real order is ever placed.</p>
        {msg && <p className="tiny" role="alert" style={{ color: '#f1d48a' }}>{msg}</p>}
      </div>
      <div className="card"><h4><Icon name="scale" size={14} />Scorecard</h4>
        <div className="score"><Col title="AI agent" s={snap.score.ai} tone="ai" /><Col title="Rules engine" s={snap.score.engine} tone="eng" /></div>
        <Curve pts={all.curve} />
        <p className="tiny">{all.trades === 0 ? 'No finished trades yet.' : all.reliable ? `All ${all.trades} trades · profit factor ${all.profitFactor ?? '–'} · worst drop ${all.maxDrawdownR.toFixed(1)}R` : 'Under 30 trades: too few to trust either number.'}</p>
      </div>
      {(plan || ideas.length > 0) && <div className="card"><h4><Icon name="target" size={14} />Ideas</h4>
        {plan && <div className="prow"><span className={`dir ${plan.direction === 'long' ? 'buy' : 'sell'}`}>{plan.direction === 'long' ? 'BUY' : 'SELL'}</span><span className="src ai">AI</span><div className="pmid"><b>{plan.entry.toFixed(2)}</b><small>S/L {plan.stop.toFixed(2)} · T/P {plan.targets[0]!.toFixed(2)} · RR {plan.rr}</small></div><div className="pres"><button className="followbtn" disabled={busy} onClick={() => void act('follow', { source: 'ai' })}>Follow</button></div></div>}
        {ideas.map((i) => <div key={i.id} className="prow"><span className={`dir ${i.dir}`}>{i.dir.toUpperCase()}</span><span className="src engine">Engine</span><div className="pmid"><b>{i.entry.toFixed(2)}</b><small>S/L {i.stop.toFixed(2)} · T/P {i.target.toFixed(2)} · RR {i.rr.toFixed(1)}</small></div><div className="pres">{followed.has(i.id) ? <small>Following</small> : <button className="followbtn" disabled={busy} onClick={() => void act('follow', { signalId: i.id })}>Follow</button>}</div></div>)}
      </div>}
      <div className="card"><h4><Icon name="bolt" size={14} />Open ({snap.open.length})</h4>{snap.open.length === 0 ? <p className="tiny">Nothing open. Plans and signals you follow appear here.</p> : snap.open.map((o) => <Row key={o.id} o={o} onCancel={() => void act('cancel', { id: o.id })} />)}</div>
      <div className="card"><h4><Icon name="clock" size={14} />Closed</h4>{snap.closed.length === 0 ? <p className="tiny">No finished trades yet.</p> : snap.closed.slice(0, 15).map((o) => <Row key={o.id} o={o} />)}</div>
      <div className="resetrow">{confirm ? <><span className="tiny">Erase this account?</span><button className="ghost" onClick={() => { setConfirm(false); void act('reset'); }}>Yes, reset</button><button className="ghost" onClick={() => setConfirm(false)}>No</button></> : <button className="ghost" onClick={() => setConfirm(true)}>Reset account</button>}</div>
    </div>
  );
}

const KIND: Record<string, string> = { agent: 'Agent', analyse: 'Analyse', chat: 'Chat', explain: 'Explain' };
/** Every AI run, written down: what was asked, which tools it used, what it answered and what it cost. */
export function RunsPanel({ bump }: { bump?: unknown }) {
  const runs = useRuns(bump); const [open, setOpen] = useState<string | null>(null);
  if (!runs) return <div className="stack" data-testid="runs"><div className="btdata"><Spark size={12} /> Loading</div></div>;
  return (
    <div className="stack" data-testid="runs">
      {runs.length === 0 && <p className="tiny">No AI runs yet. Each one is written down here.</p>}
      {runs.map((r) => (
        <div key={r.id} className={`card run ${r.error ? 'bad' : ''}`}>
          <button className="runhead" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}><span className="rk">{KIND[r.kind] ?? r.kind}</span><b>{r.question || '—'}</b><em>{stamp(r.at)}</em></button>
          <div className="runmeta">{r.market === 'closed' && <span>Market closed</span>}{r.steps.map((s, i) => <span key={i}><Icon name="check" size={10} />{s}</span>)}{r.plan && <span className={`pl ${r.plan.direction}`}>{r.plan.direction === 'long' ? 'BUY' : 'SELL'} {r.plan.entry.toFixed(2)} · {r.plan.rr}R</span>}{r.error && <span className="err">{r.error}</span>}</div>
          {open === r.id && <div className="runbody"><p>{r.answer || (r.error ?? '')}</p>{r.trace.map((t, i) => <details key={i}><summary>{t.tool}</summary><code>{t.input}</code><pre>{t.result}</pre></details>)}<small>{r.usage ? `${r.usage.input + r.usage.output} tokens` : ''}{r.credits !== undefined ? ` · ${r.credits} credits` : ''} · {(r.ms / 1000).toFixed(1)}s{r.price !== null ? ` · price ${r.price.toFixed(2)}` : ''}</small></div>}
        </div>
      ))}
    </div>
  );
}
