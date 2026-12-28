import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CandlestickSeries, ColorType, CrosshairMode, createChart, type UTCTimestamp } from 'lightweight-charts';
import { priceText, specOf, type SymbolId } from '@bwenge/data';
import { Icon, Mark } from '@bwenge/ui';
import { Spark } from './Spark.js';
import { useLook } from '../lib/look.js';
import { fullCandle, formingCandle, place, snapshot, track, type Bar, type Placed } from '../lib/replay.js';
import { TF_LABEL } from '../lib/tfLabel.js';
import { full } from '../lib/tz.js';
import type { BtReport } from '../lib/useBacktest.js';
import '../backtest.css';

const SPEEDS: Array<[string, number]> = [['1×', 1.2], ['4×', 5], ['16×', 20], ['60×', 80]]; // candles per second
const START = 90, CASH = 10_000, NAME = { both: 'Zones and Swift', smc: 'Zones', swift: 'Swift' } as Record<string, string>;
const r1 = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}R`, tone = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : '');

/** The test as it happened: only the candles, forming one after the other. The trades stay beside and below the chart, never on it. */
export function LiveBacktest({ report, onClose, symbol = 'XAUUSD' }: { report: BtReport; onClose: () => void; symbol?: string }) {
  const host = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), [bars, setBars] = useState<Bar[] | null>(null), [error, setError] = useState<string | null>(null), look = useLook();
  const [playing, setPlaying] = useState(true), [speed, setSpeed] = useState(1), [, tick] = useState(0), pos = useRef(START), playRef = useRef(true), speedRef = useRef(1), jump = useRef(false); playRef.current = playing; speedRef.current = speed;
  const tf = report.params.tf ?? 'M15', up = look.tint ? look.up : '#ffffff', down = look.tint ? look.down : '#777777';
  useEffect(() => { const days = Math.min({ M5: 30, M15: 90, H1: 365, H4: 365 }[tf], report.params.days); fetch(`/api/backtest/candles?days=${days}&symbol=${symbol}${tf === 'M15' ? '' : `&tf=${tf}`}`).then((r) => (r.ok ? r.json() : Promise.reject())).then((j: { bars: Bar[] }) => (j.bars?.length > START + 10 ? setBars(j.bars) : setError('Not enough candles to play.'))).catch(() => setError('Could not load the candles.')); }, [report, symbol, tf]);
  const placed = useMemo(() => (bars ? place(report.replay, bars) : []), [bars, report]), first = placed[0]?.inPos, last = bars ? bars.length - 1.001 : 1;
  useEffect(() => { if (bars && first !== undefined) pos.current = Math.max(START, first - 40); jump.current = true; }, [bars, first]);
  const snap = useRef(snapshot([], 0, 0, CASH)), cur = useRef({ price: 0, time: 0 });

  useEffect(() => {
    if (!bars || !host.current) return;
    const chart = createChart(host.current, { autoSize: true, layout: { attributionLogo: false, background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#8f8f8f', fontFamily: "'Geist Variable', ui-sans-serif, system-ui, sans-serif" }, grid: { vertLines: { visible: false }, horzLines: { visible: false } }, crosshair: { mode: CrosshairMode.Normal }, rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.16, bottom: 0.12 } }, timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 14, barSpacing: 9 } });
    const s = specOf(symbol as SymbolId).decimals, series = chart.addSeries(CandlestickSeries, { upColor: up, downColor: down, wickUpColor: up, wickDownColor: down, borderVisible: false, priceLineColor: '#5a5a5a', priceFormat: { type: 'price', precision: s, minMove: 1 / 10 ** s } }); let shown = -1, raf = 0, before = performance.now(), told = 0;
    const frame = (now: number) => {
      const dt = Math.min(0.25, (now - before) / 1000), end = bars.length - 1.001; before = now;
      if (playRef.current) { pos.current = Math.min(end, pos.current + dt * SPEEDS[speedRef.current]![1]); if (pos.current >= end - 0.01) { playRef.current = false; setPlaying(false); } }
      const i = Math.floor(pos.current);
      if (jump.current || i < shown || i - shown > 4) { series.setData(bars.slice(0, i).map((b) => ({ ...fullCandle(b), time: b[0] as UTCTimestamp }))); shown = i - 1; jump.current = false; chart.timeScale().scrollToRealTime(); }
      for (let k = shown + 1; k < i; k++) series.update({ ...fullCandle(bars[k]!), time: bars[k]![0] as UTCTimestamp }); shown = i - 1;
      const c = formingCandle(bars[i]!, pos.current - i); series.update({ ...c, time: c.time as UTCTimestamp });
      snap.current = snapshot(placed, pos.current, c.close, CASH); cur.current = { price: c.close, time: c.time };
      if (now - told > 90) { told = now; tick((n) => n + 1); } raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame); return () => { cancelAnimationFrame(raf); chart.remove(); };
  }, [bars, placed, up, down, symbol]);

  const seek = (v: number) => { pos.current = Math.max(START, Math.min(last, v)); jump.current = true; tick((n) => n + 1); }, toggle = () => { if (!playRef.current && pos.current >= last - 0.5) seek(START); setPlaying((p) => !p); };
  const next = () => { const n = placed.find((t) => t.inPos > pos.current + 1); if (n) seek(n.inPos - 12); }, step = (by: number) => { setPlaying(false); seek(Math.floor(pos.current) + by + 0.999); };
  const keys = useRef((_: KeyboardEvent) => {}); keys.current = (e) => {
    if (e.key === 'Escape') return onClose(); if (e.ctrlKey || e.metaKey || e.altKey) return; const at = e.target as HTMLElement, field = !!at.closest?.('input');
    if (e.key === ' ' && !at.closest?.('button,input')) { e.preventDefault(); toggle(); } else if (!field && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); step(e.key === 'ArrowRight' ? 1 : -1); } else if (e.key.toLowerCase() === 'n') next();
  };
  // The app's own shortcuts rest while this covers the screen.
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key !== 'Tab') e.stopPropagation(); keys.current(e); }; window.addEventListener('keydown', k, true); const was = document.activeElement as HTMLElement | null; box.current?.focus(); return () => { window.removeEventListener('keydown', k, true); was?.focus?.(); }; }, []);

  const s = snap.current, done = s.closed.length, eq = s.equity ?? CASH, gain = (eq / CASH - 1) * 100, now = pos.current, t = useMemo(() => track(placed, START, last, CASH), [placed, last]), seen = t.pts.filter((p) => p.pos <= now), at = (p: number) => ((p - START) / Math.max(1, last - START)) * 1000, line = `${seen.map((p, i) => `${i ? `H${at(p.pos).toFixed(1)}V` : `M0 `}${p.y.toFixed(1)}`).join('')}H${at(now).toFixed(1)}`;
  const Trade = ({ x, live }: { x: Placed; live?: number }) => <button onClick={() => { setPlaying(false); seek(x.inPos + 0.999); }} title="Go to this trade"><i className={x.dir === 1 ? 'buy' : 'sell'}>{x.dir === 1 ? 'Buy' : 'Sell'}</i><span>{priceText(symbol as SymbolId, x.entry)}</span><em className={tone(live ?? x.r)}>{r1(live ?? x.r)}</em></button>;
  return createPortal(
    <div className="btlive" role="dialog" aria-modal="true" aria-label="Backtest" tabIndex={-1} ref={box}>
      <header className="live-top"><Mark size={20} /><b>{specOf(symbol as SymbolId).name}</b><span>{TF_LABEL[tf] ?? tf}</span><span className="bt-how">{NAME[report.params.strategies] ?? 'Swift'}</span><time className="when">{cur.current.time ? full(cur.current.time * 1000).slice(0, 16) : ''}</time><button className="iconbtn" onClick={onClose} aria-label="Close" title="Close (Esc)"><Icon name="x" size={18} /></button></header>
      <div className="live-main">
        <div className="live-chart">{!bars && <div className="live-load" role="status">{error ?? <Spark size={40} />}</div>}<div ref={host} className="live-host" /></div>
        <aside className="live-hud">
          <div className="hud-eq"><b>${eq.toLocaleString('en-US', { maximumFractionDigits: 0 })}</b><em className={tone(Number(gain.toFixed(1)))}>{gain > 0 ? '+' : gain < 0 ? '−' : ''}{Math.abs(gain).toFixed(1)}%</em></div>
          <dl className="hud-grid"><div><dt>Trades</dt><dd>{done}</dd></div><div><dt>Won</dt><dd>{done ? `${Math.round((s.wins / done) * 100)}%` : '–'}</dd></div><div><dt>Result</dt><dd className={tone(s.sumR)}>{done ? r1(s.sumR) : '–'}</dd></div></dl>
          <div className={`hud-open${s.open ? (s.open.dir === 1 ? ' buy' : ' sell') : ''}`}><h3>Open</h3>{s.open ? <Trade x={s.open} live={s.floatingR ?? 0} /> : <p>No trade</p>}</div>
          {done > 0 && <div className="hud-recent"><h3>Closed</h3>{s.closed.slice(-60).reverse().map((x) => <Trade key={`${x.in}${x.out}`} x={x} />)}</div>}
        </aside>
      </div>
      <footer className="live-bar">
        <button className="pbtn" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'} title="Space"><Icon name={playing ? 'pause' : 'play'} size={18} /></button>
        <button className="iconbtn" onClick={next} aria-label="Next trade" title="Next trade (N)"><Icon name="step" size={18} /></button>
        <div className="live-track"><svg viewBox="0 0 1000 40" preserveAspectRatio="none" aria-hidden><line x1="0" x2="1000" y1={t.base} y2={t.base} className="base" vectorEffect="non-scaling-stroke" />{seen.length > 0 && <path d={line} vectorEffect="non-scaling-stroke" />}</svg>
          {s.closed.map((x) => <i key={`${x.in}${x.out}`} className={x.r >= 0 ? 'up' : 'down'} style={{ left: `${at(x.outPos) / 10}%` }} />)}<b style={{ left: `${at(now) / 10}%` }} />
          <input type="range" min={START} max={Math.max(START + 1, Math.floor(last))} step={1} value={Math.floor(now)} onChange={(e) => seek(Number(e.target.value))} aria-label="Position" aria-valuetext={cur.current.time ? full(cur.current.time * 1000).slice(0, 16) : undefined} /></div>
        <div className="live-speed" role="group" aria-label="Speed">{SPEEDS.map(([w], i) => <button key={w} className={i === speed ? 'on' : ''} aria-pressed={i === speed} onClick={() => setSpeed(i)}>{w}</button>)}</div>
      </footer>
    </div>,
    document.body,
  );
}
