import { useCallback, useEffect, useState } from 'react';
import { FRAME_NAME, type Decision, type Frame, type Leg, type Thesis, type Way } from '@bwenge/core';
import { specOf } from '@bwenge/data';

const HEAD: Record<Decision, string> = { buy: 'Buy', sell: 'Sell', wait: 'Wait', hold: 'Hold', none: 'No trade' }, WAY: Record<Way, string> = { up: 'Up', down: 'Down', flat: '', unknown: '' };
export const priceIn = (symbol: string, n: number) => n.toLocaleString('en-US', { minimumFractionDigits: specOf(symbol).decimals, maximumFractionDigits: specOf(symbol).decimals });
type Act = (path: string, body: object) => Promise<string | null>;
interface Row { symbol: string; name: string; decision: Decision | null; legs: Leg[]; price: number | null }

/** The orders of a decision and the button that puts them on the demo account. */
export function DecisionOrders({ symbol, legs, frame, act, waiting = false, onDone }: { symbol: string; legs: Leg[]; frame?: Frame; act?: Act; waiting?: boolean; onDone?: () => void }) {
  const [busy, setBusy] = useState(false), [said, setSaid] = useState<string | null>(null), key = `${symbol}${frame ?? ''}${legs.map((l) => l.entry).join()}`; useEffect(() => { setSaid(null); }, [key]); if (!legs.length) return null;
  return <div className="dcorders" data-testid="decision-orders">
    {[...legs].sort((a, b) => b.entry - a.entry).map((l) => <div key={l.side} className="dcleg"><b className={l.side === 'buy' ? 'up' : 'down'}>{l.side === 'buy' ? 'Buy above' : 'Sell below'}</b><strong>{priceIn(symbol, l.entry)}</strong><span>Stop {priceIn(symbol, l.stop)}</span></div>)}
    {said ? <p className="dcsay" role="status">{said}</p> : waiting ? <p className="dcsay">Waiting on your demo account. The levels move with every new candle.</p> : act && <button className="dcgo" disabled={busy} onClick={async () => { setBusy(true); const no = await act('decide', { symbol, seen: legs.map((l) => l.entry), ...(frame ? { frame } : {}) }); setBusy(false); setSaid(no ?? 'Placed on your demo account.'); onDone?.(); }}>{busy ? 'Placing' : 'Place on demo'}</button>}
  </div>;
}

/** What the AI decides on this market. The answer first; everything it rests on is one tap away. */
export function DecisionCard({ symbol, act, onOpen }: { symbol: string; act?: Act; onOpen?: (symbol: string) => void }) {
  const [got, setGot] = useState<{ thesis: Thesis; waiting: boolean } | null>(null), [failed, setFailed] = useState(false), [frame, setFrame] = useState<Frame | null>(null), [show, setShow] = useState<'why' | 'all' | null>(null), [rows, setRows] = useState<Row[] | null>(null), [round, setRound] = useState(0), again = useCallback(() => setRound((n) => n + 1), []);
  useEffect(() => { setGot(null); setFailed(false); setFrame(null); }, [symbol]);
  useEffect(() => { let on = true; const load = () => fetch(`/api/decision?symbol=${symbol}${frame ? `&frame=${frame}` : ''}`).then((r) => (r.ok ? r.json() : Promise.reject())).then((j) => { if (on) { if (j.thesis) setGot(j); setFailed(!j.thesis); } }).catch(() => { if (on) setFailed(true); }); void load(); const t = setInterval(load, 60_000); return () => { on = false; clearInterval(t); }; }, [symbol, round, frame]);
  useEffect(() => { if (show !== 'all') return; let on = true; fetch('/api/decisions').then((r) => r.json()).then((j) => { if (on) setRows(j.markets ?? []); }).catch(() => { if (on) setRows([]); }); return () => { on = false; }; }, [show]);
  if (!got || got.thesis.symbol !== symbol) return <div className="dc" data-testid="decision"><div className="dctop"><h3 className="dcwait">{failed ? 'No decision' : 'Reading'}</h3></div><p>{failed ? 'The prices do not load. It tries again by itself.' : `Looking at everything on ${specOf(symbol).name}.`}</p></div>;
  const t = got.thesis, no = t.checks.filter((c) => c.ok !== 'yes'), m = t.methods.find((x) => x.status === 'trial') ?? t.methods.find((x) => x.status === 'failed' && x.before) ?? t.methods[0]!, live = (rows ?? []).filter((r) => r.decision && r.decision !== 'none');
  const tab = (k: 'why' | 'all', label: string) => <button aria-expanded={show === k} className={show === k ? 'on' : ''} onClick={() => setShow(show === k ? null : k)}>{label}</button>;
  return <section className="dc" data-testid="decision" aria-label={`Decision on ${t.name}`}>
    <div className="dctop"><h3 className={t.decision === 'buy' ? 'up' : t.decision === 'sell' ? 'down' : ''}>{HEAD[t.decision]}</h3>{t.price !== null && <span>{priceIn(symbol, t.price)}</span>}</div>
    <p>{t.legs.length ? t.why.split('. ')[0]!.replace(/\.?$/, '.') : t.why}</p>
    {(t.frames?.length ?? 0) > 1 && <div className="dcframes" role="group" aria-label="Timeframe">{t.frames.map((f) => <button key={f.frame} aria-pressed={f.frame === t.frame} className={f.frame === t.frame ? 'on' : ''} title={`$${(f.since * 10).toFixed(2)} made for each $10 at risk since 2025`} onClick={() => setFrame(f.frame)}>{FRAME_NAME[f.frame]}</button>)}</div>}
    <DecisionOrders symbol={symbol} frame={t.frame} legs={t.legs} waiting={got.waiting} {...(act ? { act } : {})} onDone={again} />
    <div className="dctabs">{tab('why', 'Why')}{tab('all', 'All markets')}</div>
    {show === 'why' && <div className="dcwhy">
      <dl>{t.reports.map((r) => <div key={r.id} className={r.quality === 'missing' ? 'none' : ''}><dt>{r.title}{WAY[r.way] && <i className={r.way}>{WAY[r.way]}</i>}</dt><dd>{r.says.map((s) => <span key={s}>{s}</span>)}{r.but?.map((s) => <span key={s} className="but">But {s[0]!.toLowerCase()}{s.slice(1)}</span>)}</dd></div>)}</dl>
      {t.scenarios.length > 0 && <><h4>How it can go</h4><dl>{t.scenarios.map((s) => <div key={s.way}><dt>{s.way === 'up' ? 'Up' : s.way === 'down' ? 'Down' : 'Nothing'}{s.chance !== undefined && <i>{s.chance}%</i>}</dt><dd><span>{s.needs}</span>{s.ends && <span className="but">Over when: {s.ends[0]!.toLowerCase()}{s.ends.slice(1)}</span>}</dd></div>)}</dl></>}
      <h4>Method</h4><dl><div><dt>{m.name}</dt><dd><span>{m.say}</span></dd></div></dl>
      <h4>Checks</h4><dl>{no.map((c) => <div key={c.ask}><dt>{c.ask}</dt><dd><span>{c.say}</span></dd></div>)}<div><dt>Passed</dt><dd><span>{t.checks.length - no.length} of {t.checks.length}</span></dd></div></dl>
    </div>}
    {show === 'all' && <div className="dcall">{rows === null ? <p>Reading.</p> : live.length ? live.map((r) => <button key={r.symbol} onClick={() => onOpen?.(r.symbol)}><b>{r.name}</b><span>{HEAD[r.decision!]}</span><em>{r.legs[0] ? `${r.legs[0].side === 'buy' ? 'Above' : 'Below'} ${priceIn(r.symbol, r.legs[0].entry)}` : ''}</em></button>) : <p>No market has a tested trade now.</p>}</div>}
  </section>;
}
