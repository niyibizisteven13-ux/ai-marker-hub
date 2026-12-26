import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { Candle, PineReport, PineSide, PineTrade } from '@bwenge/engine';
import { priceText, type SymbolId } from '@bwenge/data';
import { mainChart } from '../../lib/chartLink.js';
import { dock, useDock } from '../../lib/dock.js';
import { NEW_STRATEGY } from '../../lib/pineExamples.js';
import { usePineRuns } from '../../lib/pine.js';
import type { Study } from '../../lib/studies.js';
import { useMedia } from '../../lib/useMedia.js';
import type { StudyCtl } from '../../lib/useStudyList.js';
import { full } from '../../lib/tz.js';

const n0 = (v: number, d = 2) => Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }), signed = (v: number, d = 2) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${n0(v, d)}`, tone = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : ''), day = (t: number) => full(t).slice(0, 10);
/** Points for the line: never more than the screen can show, and never without the highest and lowest. */
export function thin(v: number[], max: number): number[] { if (v.length <= max) return v.map((_, i) => i); const out: number[] = [], step = (v.length - 1) / (max / 2); for (let k = 0; k < max / 2; k++) { const a = Math.round(k * step), b = Math.round((k + 1) * step); let lo = a, hi = a; for (let i = a; i < b; i++) { if (v[i]! < v[lo]!) lo = i; if (v[i]! > v[hi]!) hi = i; } out.push(...(lo === hi ? [lo] : lo < hi ? [lo, hi] : [hi, lo])); } if (out[0] !== 0) out.unshift(0); if (out.at(-1) !== v.length - 1) out.push(v.length - 1); return out; }

function Equity({ r, candles }: { r: PineReport; candles: Candle[] }) {
  const box = useRef<HTMLDivElement>(null), [at, setAt] = useState<number | null>(null), W = 1000, H = 200, v = r.equity, n = v.length;
  const { lo, span, path } = useMemo(() => { const l = Math.min(r.capital, ...v.length ? [v.reduce((a, b) => Math.min(a, b), Infinity)] : []), h = Math.max(r.capital, ...v.length ? [v.reduce((a, b) => Math.max(a, b), -Infinity)] : []), s = h - l || 1, y = (x: number) => H - 8 - ((x - l) / s) * (H - 16); return { lo: l, span: s, path: thin(v, 1200).map((i, k) => `${k ? 'L' : 'M'}${((i / Math.max(1, n - 1)) * W).toFixed(1)} ${y(v[i]!).toFixed(1)}`).join('') }; }, [v, r.capital, n]);
  const y = (x: number) => H - 8 - ((x - lo) / span) * (H - 16), base = y(r.capital), pick = (e: PointerEvent) => { const b = box.current!.getBoundingClientRect(); setAt(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - b.left) / b.width) * (n - 1))))); };
  const key = (e: KeyboardEvent) => { const d = { ArrowLeft: -1, ArrowRight: 1, PageUp: -50, PageDown: 50 }[e.key]; if (!d) return; e.preventDefault(); setAt((x) => Math.max(0, Math.min(n - 1, (x ?? n - 1) + d))); };
  if (n < 2) return null; const pct = at === null ? 0 : (at / (n - 1)) * 100;
  return <figure className="eq"><figcaption><span>Account value</span><span className="muted">Dashed: the {n0(r.capital, 0)} it began with</span></figcaption>
    <div className="eq-plot" ref={box} tabIndex={0} role="img" aria-label={`Account value from ${n0(v[0]!)} to ${n0(v[n - 1]!)}. Use the arrow keys to read it.`} onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)} onKeyDown={key}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden><line x1="0" x2={W} y1={base} y2={base} className="eq-base" vectorEffect="non-scaling-stroke" /><path d={path} className="eq-line" vectorEffect="non-scaling-stroke" /></svg>
      <span className="eq-ax" style={{ top: 0 }}>{n0(lo + span, 0)}</span><span className="eq-ax" style={{ bottom: 0 }}>{n0(lo, 0)}</span>
      {at !== null && <><i className="eq-x" style={{ left: `${pct}%` }} /><i className="eq-dot" style={{ left: `${pct}%`, top: `${(y(v[at]!) / H) * 100}%` }} /><div className="eq-tip" style={pct > 60 ? { right: `${100 - pct}%`, marginRight: 10 } : { left: `${pct}%`, marginLeft: 10 }}><b>{n0(v[at]!)}</b><small className={tone(v[at]! - r.capital)}>{signed((100 * (v[at]! - r.capital)) / r.capital)}%</small><small className="muted">{candles[at] ? full(candles[at]!.time) : ''}</small></div></>}
    </div></figure>;
}
const ROWS: Array<[string, (s: PineSide) => string, ((s: PineSide) => string)?]> = [['Net profit', (s) => signed(s.net), (s) => tone(s.net)], ['Gross profit', (s) => n0(s.gross)], ['Gross loss', (s) => n0(s.loss)], ['Profit factor', (s) => (s.loss > 0 ? n0(s.gross / s.loss) : '–')], ['Trades', (s) => String(s.trades)], ['Won', (s) => (s.trades ? `${Math.round((100 * s.wins) / s.trades)}%` : '–')], ['Average trade', (s) => signed(s.avg), (s) => tone(s.avg)], ['Largest win', (s) => n0(s.largestWin)], ['Largest loss', (s) => n0(s.largestLoss)], ['Candles per trade', (s) => (s.trades ? n0(s.bars, 0) : '–')]];

function Report({ s, r, candles, symbol, wide }: { s: Study; r: PineReport; candles: Candle[]; symbol: SymbolId; wide: boolean }) {
  const [view, setView] = useState<'overview' | 'numbers' | 'trades'>('overview'), [much, setMuch] = useState(100), list = useMemo(() => [...r.trades].reverse(), [r.trades]);
  const go = (t: PineTrade) => { const pad = Math.max(20, (t.exitBar - t.entryBar) * 0.6), a = candles[Math.max(0, Math.round(t.entryBar - pad))], b = candles[Math.min(candles.length - 1, Math.round(t.exitBar + pad))]; if (a && b) mainChart()?.show(a.time, b.time); };
  const facts: Array<[string, string, string, string?]> = [['Net profit', signed(r.net), tone(r.net), `${signed(r.netPct)}%`], ['Worst fall', n0(r.drawdown), '', `${n0(r.drawdownPct)}%`], ['Trades', String(r.all.trades), ''], ['Won', r.all.trades ? `${n0(r.winRate, 0)}%` : '–', ''], ['Profit factor', r.factor === null ? '–' : n0(r.factor), ''], ['Buy and hold', `${signed(r.holdPct)}%`, tone(r.holdPct)], ['Fees', n0(r.fees), '']];
  const overview = <><dl className="tfacts">{facts.map(([k, v, c, sub]) => <div key={k}><dt>{k}</dt><dd className={c}>{v}{sub && <small>{sub}</small>}</dd></div>)}</dl><Equity r={r} candles={candles} /></>;
  return <><div className="pine-bar"><div className="dtabs" role="tablist" aria-label="Test results">{([['overview', 'Overview'], ['numbers', 'Numbers'], ['trades', `Trades ${r.trades.length}`]] as const).map(([k, t]) => <button key={k} role="tab" aria-selected={view === k} onClick={() => setView(k)}>{t}</button>)}</div><span className="grow" />{wide && candles.length > 0 && <span className="muted">{day(candles[0]!.time)} to {day(candles[candles.length - 1]!.time)}, {candles.length.toLocaleString('en-US')} candles</span>}<button className="dbtn" onClick={() => dock.show(s)}>Edit code</button></div>
    <div className="tbody">{view === 'overview' && overview}
      {view === 'numbers' && <table className="ttab"><thead><tr><th /><th>All</th><th>Long</th><th>Short</th></tr></thead><tbody>{ROWS.map(([k, f, c]) => <tr key={k}><th>{k}</th>{[r.all, r.long, r.short].map((x, i) => <td key={i} className={c?.(x)}>{f(x)}</td>)}</tr>)}<tr><th>Sharpe ratio</th><td>{r.sharpe === null ? '–' : signed(r.sharpe)}</td><td /><td /></tr></tbody></table>}
      {view === 'trades' && (list.length ? <><table className="ttab trades"><thead><tr><th>#</th><th>Side</th><th>In</th><th>Price</th><th>Out</th><th>Price</th><th>Profit</th><th>%</th><th>Total</th></tr></thead><tbody>{list.slice(0, much).map((t) => <tr key={`${t.n}${t.open}`} tabIndex={0} onClick={() => go(t)} onKeyDown={(e) => { if (e.key === 'Enter') go(t); }} title="Show on the chart"><td>{t.n}</td><td>{t.dir === 'long' ? 'Long' : 'Short'}</td><td>{full(t.entryAt)}</td><td>{priceText(symbol, t.entry)}</td><td>{t.open ? 'Open' : full(t.exitAt)}</td><td>{priceText(symbol, t.exit)}</td><td className={tone(t.pnl)}>{signed(t.pnl)}</td><td className={tone(t.pct)}>{signed(t.pct)}</td><td>{signed(t.cum)}</td></tr>)}</tbody></table>{list.length > much && <button className="dbtn" onClick={() => setMuch(much + 200)}>Show more</button>}</> : <p className="muted">No trades on these candles.</p>)}
      <p className="tnote">{r.all.trades > 0 && r.all.trades < 30 ? 'Fewer than 30 trades: too few to judge it. ' : ''}{r.fees === 0 && r.all.trades > 0 ? 'No costs are counted, so real results would be worse. ' : ''}Worked out on past candles. It does not tell you what comes next.{r.notes.map((x) => ` ${x}`)}</p>
    </div></>;
}
/** How a strategy on the chart would have done on the candles shown. */
export function Tester({ studies, symbol, chart }: { studies: StudyCtl; symbol: SymbolId; chart: string }) {
  const runs = usePineRuns(), { test } = useDock(), wide = useMedia('(min-width: 1100px)'), all = studies.list.filter((s) => s.code !== undefined && !s.hidden && (runs.get(s.uid)?.out?.report || (/^\s*strategy\(/m.test(s.code)))), s = all.find((x) => x.uid === test) ?? all[0], run = s && runs.get(s.uid);
  return <div className="pine tester" data-testid="tester">
    {all.length > 1 && <div className="tpick"><select aria-label="Strategy" value={s!.uid} onChange={(e) => dock.test(e.target.value)}>{all.map((x) => <option key={x.uid} value={x.uid}>{x.name}</option>)}</select></div>}
    {!s ? <div className="tempty"><p>Put a strategy on the chart to test it here.</p><button className="dbtn pri" onClick={() => dock.load(NEW_STRATEGY)}>New strategy</button></div>
      : run?.error ? <div className="tempty"><p className="aerr">{run.error.line ? `Line ${run.error.line}: ` : ''}{run.error.text}</p><button className="dbtn" onClick={() => dock.show(s)}>Edit code</button></div>
      : run?.out?.report && run.key === chart ? <Report key={s.uid} s={s} r={run.out.report} candles={run.candles} symbol={symbol} wide={wide} /> : <div className="tempty"><p className="muted">Working it out.</p></div>}
  </div>;
}
