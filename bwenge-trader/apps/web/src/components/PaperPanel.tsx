import { useState } from 'react';
import { Skeleton } from './Skeleton.js';
import { Icon } from '@bwenge/ui';
import type { usePaper, PaperOrder, PaperStats } from '../lib/usePaper.js';
import { useLiveSnap } from '../lib/liveMoney.js';
import { useRuns } from '../lib/useRuns.js';
import { lotValue, specOf, type SymbolId } from '@bwenge/data';
import { px } from '../lib/markets.js';
import { mdHm } from '../lib/tz.js';
import { Spark } from './Spark.js';

const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const R = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}R`; const pct = (v: number) => `${Math.round(v * 100)}%`;
const stamp = mdHm;
export interface Market { symbol: SymbolId; price: number | null; atr: number | null }
export interface Idea { id: string; dir: 'buy' | 'sell'; entry: number; stop: number; target: number; rr: number }

export function Curve({ pts }: { pts: number[] }) {
  if (pts.length < 2) return <p className="tiny">The curve appears after the first finished trade.</p>;
  const W = 300, H = 70, lo = Math.min(0, ...pts), hi = Math.max(0, ...pts), span = hi - lo || 1, x = (i: number) => (i / (pts.length - 1)) * W, y = (v: number) => H - 4 - ((v - lo) / span) * (H - 8), up = pts[pts.length - 1]! >= 0, col = up ? 'var(--green)' : 'var(--red)';
  const d = pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  return <svg className="equity" viewBox={`0 0 ${W} ${H}`} style={{ height: 70 }} role="img" aria-label="Results in R over time"><line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="rgba(255,255,255,.18)" strokeDasharray="3 4" /><path d={d} fill="none" stroke={col} strokeWidth="2" strokeLinejoin="round" /></svg>;
}
/** A market order for the paper account: Buy or Sell at the current price with a stop and a target. Empty lots = sized from the risk setting. */
export function OrderTicket({ paper, market, balance, riskPercent }: { paper: ReturnType<typeof usePaper>; market: Market; balance: number; riskPercent: number }) {
  const { price, atr, symbol } = market, sp = specOf(symbol), size = sp.unit === 'lot' ? 'Lots' : sp.unit === 'shares' ? 'Shares' : sp.unit; const [lots, setLots] = useState(''); const [stop, setStop] = useState(''); const [target, setTarget] = useState(''); const [touched, setTouched] = useState(false); const [note, setNote] = useState<string | null>(null);
  const sug = (dir: 'long' | 'short') => price !== null && atr ? { stop: (price - (dir === 'long' ? 1 : -1) * 1.5 * atr).toFixed(sp.decimals), target: (price + (dir === 'long' ? 1 : -1) * 3 * atr).toFixed(sp.decimals) } : null;
  const place = async (dir: 'long' | 'short') => { const sg = sug(dir); const st = touched && stop ? stop : sg?.stop, tg = touched && target ? target : sg?.target; setNote(null); const problem = await paper.act('open', { direction: dir, lots: lots || undefined, stop: st, target: tg }); setNote(problem ?? `${dir === 'long' ? 'Buy' : 'Sell'} opened at ${px(symbol, price)}`); };
  const est = (() => { const s = Number(touched && stop ? stop : sug('long')?.stop); if (price === null || !Number.isFinite(s)) return null; const risk = Math.abs(price - s); return risk > 0 ? Math.floor(balance * riskPercent / 100 / (risk * lotValue(symbol, price)) / sp.lotStep + 1e-9) * sp.lotStep : null; })();
  return (
    <div className="card ticket" data-testid="ticket"><h4><Icon name="dollar" size={14} />New order</h4>
      <div className="tkgrid"><label>{size}<input inputMode="decimal" value={lots} placeholder={est ? `auto ${Number(est.toFixed(6))}` : 'auto'} onChange={(e) => setLots(e.target.value)} aria-label="Lots" /></label><label>Stop<input inputMode="decimal" value={touched ? stop : ''} placeholder={sug('long')?.stop ?? '–'} onChange={(e) => { setTouched(true); setStop(e.target.value); }} aria-label="Stop loss" /></label><label>Target<input inputMode="decimal" value={touched ? target : ''} placeholder={sug('long')?.target ?? '–'} onChange={(e) => { setTouched(true); setTarget(e.target.value); }} aria-label="Take profit" /></label></div>
      <div className="tkbtns"><button className="sellbtn" disabled={paper.busy || price === null} onClick={() => void place('short')}><small>Sell</small><b>{px(symbol, price)}</b></button><button className="buybtn" disabled={paper.busy || price === null} onClick={() => void place('long')}><small>Buy</small><b>{px(symbol, price)}</b></button></div>
      <p className="tiny">{touched ? 'Your stop and target are used for both.' : 'Empty fields use 1.5 ATR for the stop and 3 ATR for the target, on the side you press.'} Paper money only.</p>
      {note && <p className="tiny" role="status" style={{ color: note.includes('opened') ? 'var(--green)' : '#d4d4d4' }}>{note}</p>}
    </div>
  );
}
export function Col({ title, s, tone }: { title: string; s: PaperStats; tone: string }) {
  return <div className="sccol"><b className={tone}>{title}</b><div><span>Trades</span><em>{s.trades}</em></div><div><span>Win rate</span><em title={s.trades ? `95% range ${pct(s.ci[0])} to ${pct(s.ci[1])}` : ''}>{s.trades ? pct(s.winRate) : '–'}</em></div><div><span>Avg</span><em className={s.avgR >= 0 ? 'up' : 'down'}>{s.trades ? R(s.avgR) : '–'}</em></div><div><span>Total</span><em className={s.totalR >= 0 ? 'up' : 'down'}>{s.trades ? R(s.totalR) : '–'}</em></div>{!s.reliable && <small>{s.trades < 30 ? `${30 - s.trades} more trades to trust it` : ''}</small>}</div>;
}
export function Row({ o, onCancel }: { o: PaperOrder; onCancel?: () => void }) {
  const long = o.signal.direction === 'long', closed = o.status === 'closed' || o.status === 'cancelled', r = closed ? o.rNet ?? 0 : o.floatingR ?? null, p = closed ? o.pnl ?? 0 : o.floatingPnl ?? null;
  return <div className="prow"><span className={`dir ${long ? 'buy' : 'sell'}`}>{long ? 'BUY' : 'SELL'}</span><span className={`src ${o.source}`}>{`${specOf(o.signal.symbol).name}, `}{o.source === 'ai' ? 'AI' : o.source === 'manual' ? 'You' : o.source === 'bot' ? `Bot${o.tag ? ` ${o.tag}` : ''}` : 'Engine'}</span>
    <div className="pmid"><b>{px(o.signal.symbol, o.signal.entryPrice)}</b><small>S/L {px(o.signal.symbol, o.signal.stopLoss)} · T/P {px(o.signal.symbol, o.signal.takeProfits[0]!)} · {Number(o.lots.toFixed(6))} {specOf(o.signal.symbol).unit}</small>{closed && <small>{o.outcome === 'tp' ? 'Target hit' : o.outcome === 'sl' ? 'Stopped' : o.outcome === 'manual' ? 'Closed by you' : o.outcome === 'expired' ? 'Never triggered' : o.outcome === 'timeout' ? 'Closed on time' : 'Cancelled'} · {o.closedAt ? stamp(o.closedAt) : ''}</small>}{closed && o.why && o.outcome !== 'tp' && <small className="why" title={o.why}>Why: {o.why}</small>}{!closed && <small>{o.status === 'pending' ? 'Waiting for the entry price' : 'Open'}{o.mark?.price ? `, now ${px(o.signal.symbol, o.mark.price)}` : ''}</small>}</div>
    <div className="pres">{r !== null && <b className={r >= 0 ? 'up' : 'down'}>{R(r)}</b>}{p !== null && <small className={p >= 0 ? 'up' : 'down'}>{p >= 0 ? '+' : '−'}${money(Math.abs(p))}</small>}{onCancel && <button className="ghost" onClick={onCancel} aria-label={o.status === 'open' ? 'Close trade' : 'Cancel'}>{o.status === 'open' ? 'Close' : '×'}</button>}</div></div>;
}

export function PaperPanel({ paper, ideas, followed, market }: { paper: ReturnType<typeof usePaper>; ideas: Idea[]; followed: Set<string>; market?: Market }) {
  const { busy, msg, act } = paper, snap = useLiveSnap(paper.snap); const [confirm, setConfirm] = useState(false);
  if (!snap) return <div className="stack" data-testid="paper"><Skeleton cards={3} label="Loading your paper account" /></div>;
  const plan = snap.ideas.plan, planOn = snap.ideas.symbol ?? 'XAUUSD', all = snap.score.all;
  return (
    <div className="stack" data-testid="paper">
      <div className="card paperhead">
        <div className="pbal"><span>Demo balance</span><b>${money(snap.balance)}</b><em className={snap.floating >= 0 ? 'up' : 'down'}>{snap.floating >= 0 ? '+' : '−'}${money(Math.abs(snap.floating))} open</em></div>
        <div className="ptoggles">
          <button className={`modechip ${snap.autoFollow.ai ? 'on' : ''}`} aria-pressed={snap.autoFollow.ai} disabled={busy} onClick={() => void act('auto', { ai: !snap.autoFollow.ai })} title="Follow the plans the AI agent makes, one per market">AI plans</button>
          <button className={`modechip ${snap.autoFollow.engine ? 'on' : ''}`} aria-pressed={snap.autoFollow.engine} disabled={busy} onClick={() => void act('auto', { engine: !snap.autoFollow.engine })} title="Follow every new signal from the rules engine">Engine signals</button>
          {snap.teach !== undefined && <button className={`modechip ${snap.teach ? 'on' : ''}`} aria-pressed={snap.teach} disabled={busy} onClick={() => void act('teach', { on: !snap.teach })} title="Our AI learns from the market and time of your paper trades. Your name is not kept.">Teach the AI</button>}
        </div>
        {snap.resting && <p className="tiny">AI plans rest until tomorrow. Three lost in a row today.</p>}
        <p className="tiny">Simulated money. Risk {snap.riskPercent}% per trade, spread and slippage included. No real order is ever placed.</p>
        {msg && <p className="tiny" role="alert" style={{ color: '#d4d4d4' }}>{msg}</p>}
      </div>
      {market && <OrderTicket paper={paper} market={market} balance={snap.balance} riskPercent={snap.riskPercent} />}
      <div className="card"><h4><Icon name="scale" size={14} />Scorecard</h4>
        <div className="score" style={snap.score.manual.trades > 0 ? { gridTemplateColumns: '1fr 1fr 1fr' } : undefined}><Col title="AI agent" s={snap.score.ai} tone="ai" /><Col title="Rules engine" s={snap.score.engine} tone="eng" />{snap.score.manual.trades > 0 && <Col title="You" s={snap.score.manual} tone="you" />}</div>
        <Curve pts={all.curve} />
        <p className="tiny">{all.trades === 0 ? 'No finished trades yet.' : all.reliable ? `All ${all.trades} trades · profit factor ${all.profitFactor ?? '–'} · worst drop ${all.maxDrawdownR.toFixed(1)}R` : 'Under 30 trades: too few to trust either number.'}</p>
      </div>
      {(plan || ideas.length > 0) && <div className="card"><h4><Icon name="target" size={14} />Ideas</h4>
        {plan && <div className="prow"><span className={`dir ${plan.direction === 'long' ? 'buy' : 'sell'}`}>{plan.direction === 'long' ? 'BUY' : 'SELL'}</span><span className="src ai">AI</span><div className="pmid"><b>{specOf(planOn).name} {px(planOn, plan.entry)}</b><small>S/L {px(planOn, plan.stop)} · T/P {px(planOn, plan.targets[0]!)} · RR {plan.rr}</small></div><div className="pres"><button className="followbtn" disabled={busy} onClick={() => void act('follow', { source: 'ai', symbol: planOn, entry: plan.entry })}>Follow</button></div></div>}
        {ideas.map((i) => <div key={i.id} className="prow"><span className={`dir ${i.dir}`}>{i.dir.toUpperCase()}</span><span className="src engine">Engine</span><div className="pmid"><b>{px(market?.symbol, i.entry)}</b><small>S/L {px(market?.symbol, i.stop)} · T/P {px(market?.symbol, i.target)} · RR {i.rr.toFixed(1)}</small></div><div className="pres">{followed.has(i.id) ? <small>Following</small> : <button className="followbtn" disabled={busy} onClick={() => void act('follow', { signalId: i.id })}>Follow</button>}</div></div>)}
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
  if (!runs) return <div className="stack" data-testid="runs"><Skeleton cards={2} label="Loading the agent log" /></div>;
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
