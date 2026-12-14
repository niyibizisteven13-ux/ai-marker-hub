import { useState } from 'react';
import { Icon } from '@bwenge/ui';
import { TF_MS, type Candle, type Signal, type Timeframe } from '@bwenge/engine';
import type { LoggedSignal } from '@bwenge/core';
import { Chart } from './Chart.js';
import { mdHm } from '../lib/tz.js';
import { isFailed, isWin, useCharts, type ChartSnap, type Show, type SnapRow } from '../lib/useCharts.js';

const NAME: Record<string, string> = { XAUUSD: 'Gold', BTCUSD: 'Bitcoin' };
const KIND: Record<SnapRow['kind'], string> = { analysis: 'AI analysis', entry: 'Order placed', exit: 'Order finished', refused: 'Not opened', saved: 'Saved by you' };
const SHOWS: Array<[Show, string]> = [['all', 'All'], ['failed', 'Failed'], ['wins', 'Wins'], ['trades', 'Trades'], ['analyses', 'AI analyses'], ['saved', 'Saved']];
const OUT: Record<string, string> = { tp: 'target hit', sl: 'stopped out', expired: 'never filled', manual: 'closed by you', timeout: 'closed on time', cancelled: 'cancelled' };
const tone = (s: Pick<SnapRow, 'kind' | 'trade'>) => (isFailed(s) ? 'down' : isWin(s) ? 'up' : '');
const resultText = (s: Pick<SnapRow, 'kind' | 'trade'>) => { const t = s.trade; if (!t?.outcome) return s.kind === 'entry' ? 'still open' : ''; return `${OUT[t.outcome] ?? t.outcome}${t.r !== undefined ? ` · ${t.r >= 0 ? '+' : ''}${t.r}R` : ''}${t.pnl !== undefined ? ` · ${t.pnl >= 0 ? '+' : '−'}$${Math.abs(t.pnl).toFixed(2)}` : ''}`; };

/** The chart as it was: its candles, its drawings, and the trade or plan drawn as a position box. */
function signalsOf(c: ChartSnap, candles: Candle[], tf: Timeframe): LoggedSignal[] {
  const last = candles.at(-1)?.time ?? c.at, t = c.trade, p = c.plan;
  const box = (dir: 'long' | 'short', entry: number, stop: number, targets: number[], rr: number, time: number, status: Signal['status'], tag: string): LoggedSignal => ({ signal: { id: `mem-${c.id}`, symbol: c.symbol, timeframe: tf, time, direction: dir, entryPrice: entry, stopLoss: stop, takeProfits: targets, riskReward: rr, confidence: 0, reasons: [], tags: [tag], invalidationLevel: stop, expiresAt: Number.MAX_SAFE_INTEGER, status } as Signal, seenAt: time, source: 'live' });
  if (t) { const risk = Math.abs(t.entry - t.stop) || 1, start = t.time && t.time >= (candles[0]?.time ?? 0) ? t.time : last; return [box(t.direction, t.entry, t.stop, [t.target], Math.round((Math.abs(t.target - t.entry) / risk) * 100) / 100, start, t.outcome === 'tp' ? 'hit_tp' : t.outcome === 'sl' ? 'hit_sl' : 'triggered', t.source === 'ai' ? 'ai' : t.source === 'bot' ? 'bot' : 'manual')]; }
  if (p) return [box(p.direction, p.entry, p.stop, p.targets, p.rr, last, 'pending', 'ai')];
  return [];
}

function Viewer({ c, onClose, onDelete, onAsk }: { c: ChartSnap; onClose: () => void; onDelete: () => void; onAsk?: (q: string) => void }) {
  const tf = (c.tf in TF_MS ? c.tf : 'M15') as Timeframe, candles: Candle[] = c.candles.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 0 }));
  const lv = c.trade ? `${c.trade.direction === 'long' ? 'buy' : 'sell'} ${c.trade.entry}, stop ${c.trade.stop}, target ${c.trade.target}` : c.plan ? `${c.plan.direction === 'long' ? 'buy' : 'sell'} plan ${c.plan.entry}, stop ${c.plan.stop}` : `price ${c.price ?? ''}`;
  const res = resultText(c), failed = isFailed(c);
  const ask = `Look at my ${NAME[c.symbol] ?? c.symbol} chart from ${mdHm(c.at)} (${KIND[c.kind].toLowerCase()}: ${lv}${c.trade?.outcome ? `, ${res}` : ''}). ${failed ? 'Why did it fail, and what should I do differently next time?' : 'What can I learn from it, and is anything like it setting up now?'}`;
  return <div className="memview" data-testid="memview">
    <div className="memvhead"><b>{c.title}</b><button onClick={onClose} aria-label="Close chart" title="Close">×</button></div>
    <div className="memchart">{candles.length ? <Chart candles={candles} tf={tf} drawings={c.drawings} signals={signalsOf(c, candles, tf)} showEma={false} clean markers={false} resetKey={c.id} /> : <p className="tiny">No candles were available when this was kept.</p>}</div>
    <p className="tiny"><span className={`memkind k-${c.kind}`}>{KIND[c.kind]}</span> {NAME[c.symbol] ?? c.symbol} · {tf} · {mdHm(c.at)}{res ? <> · <b className={tone(c)}>{res}</b></> : null}</p>
    {c.question && <p className="tiny">You asked: "{c.question}"</p>}
    {c.why && <p className="memwhy">{c.why}</p>}
    {c.note && <p className="memwhy">Your note: {c.note}</p>}
    <div className="memact">{onAsk && <button onClick={() => onAsk(ask)}><Icon name="sparkle" size={13} /> Ask AI about this chart</button>}<button className="ghost" onClick={() => { if (window.confirm('Delete this chart from your memory?')) onDelete(); }}>Delete</button></div>
  </div>;
}

/** Everything the platform remembers for this person: every order (and why it failed), every refusal, every AI analysis and every chart they saved, redrawn exactly, plus the notes the AI keeps. */
export function MemoryPanel({ symbol, onAsk }: { symbol: string; onAsk?: (q: string) => void }) {
  const [show, setShow] = useState<Show>('all'), [both, setBoth] = useState(true), [q, setQ] = useState(''), [note, setNote] = useState(''), [view, setView] = useState<ChartSnap | null>(null), [opening, setOpening] = useState<string | null>(null);
  const m = useCharts(show, both ? null : symbol, q), d = m.data;
  if (!d) return <div className="stack" data-testid="memory"><p className="tiny">Loading your chart memory...</p></div>;
  if (d.off) return <div className="stack" data-testid="memory"><p className="tiny">The chart memory is not set up on this server.</p></div>;
  const open = async (id: string) => { setOpening(id); const c = await m.open(id); setOpening(null); if (c) setView(c); };
  return <div className="stack mempanel" data-testid="memory">
    <div className="bothead"><div><b><Icon name="folder" size={14} /> Chart memory</b><small>Every order, failure, AI analysis and saved chart, kept with its candles. The AI reads it before it answers you.</small></div></div>
    <div className="botmoney"><div><span>Charts</span><b>{d.count.charts}</b></div><div><span>Won</span><b className="up">{d.count.wins}</b></div><div><span>Failed</span><b className="down">{d.count.failed}</b></div><div><span>Talks</span><b>{d.count.talks}</b></div></div>
    {view && <Viewer c={view} onClose={() => setView(null)} onAsk={onAsk} onDelete={() => void m.post('delete', { id: view.id }).then(() => setView(null))} />}
    <div className="memfilters" role="group" aria-label="Show">{SHOWS.map(([k, t]) => <button key={k} className={show === k ? 'on' : ''} aria-pressed={show === k} onClick={() => setShow(k)}>{t}</button>)}</div>
    <div className="memsearch"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search (e.g. breakout, London, 2400)" aria-label="Search your charts" /><label><input type="checkbox" checked={!both} onChange={(e) => setBoth(!e.target.checked)} /> Only {NAME[symbol] ?? symbol}</label></div>
    <div className="memlist">
      {d.charts.map((s) => <button key={s.id} className={`memrow ${tone(s)}`} onClick={() => void open(s.id)} disabled={opening === s.id}>
        <span className={`memkind k-${s.kind}`}>{KIND[s.kind]}</span>
        <span className="memtitle">{s.title}</span>
        <span className="memmeta">{NAME[s.symbol] ?? s.symbol} · {mdHm(s.at)}{resultText(s) ? <> · <b className={tone(s)}>{resultText(s)}</b></> : null}</span>
        {s.why && <span className="memwhyline">{s.why}</span>}
      </button>)}
      {!d.charts.length && <p className="tiny">{show === 'all' && !q ? 'Nothing kept yet. Every order you place, every AI analysis that draws or plans, and every chart you save (Save chart, under the chart) appears here.' : 'Nothing matches.'}</p>}
    </div>
    <h4>What the AI remembers about you</h4>
    <ul className="memnotes">{d.notes.map((n) => <li key={n.at}><span>{n.text}</span><button onClick={() => void m.post('forget', { text: n.text })} aria-label={`Forget: ${n.text}`} title="Forget">×</button></li>)}{!d.notes.length && <li className="tiny">No notes yet. Tell the AI "remember I only trade London", or add one here.</li>}</ul>
    <form className="memadd" onSubmit={(e) => { e.preventDefault(); if (note.trim().length < 3) return; void m.post('remember', { text: note }).then((r) => { if (r.ok) setNote(''); }); }}><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Max risk 0.5% per trade" aria-label="A note for the AI" maxLength={300} /><button type="submit">Remember</button></form>
    {m.msg && <p className="tiny down" role="status">{m.msg}</p>}
  </div>;
}
