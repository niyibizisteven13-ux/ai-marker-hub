import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CandlestickSeries, ColorType, CrosshairMode, createChart, createSeriesMarkers, type IChartApi, type IPriceLine, type ISeriesApi, type SeriesMarker, type UTCTimestamp } from 'lightweight-charts';
import { Icon } from '@bwenge/ui';
import { Spark } from './Spark.js';
import { fullCandle, formingCandle, place, snapshot, type Bar } from '../lib/replay.js';
import { mdHm } from '../lib/tz.js';
import type { BtReport } from '../lib/useBacktest.js';

const SPEEDS: Array<[string, number]> = [['1×', 1.2], ['4×', 5], ['16×', 20], ['60×', 80]]; // candles per second
const START = 90, UP = '#3ecf8e', DOWN = '#ff6b6b', ENTRY = '#ffffff';
const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 0 });
const r1 = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}R`;

/** Watch the backtest happen: candles form tick by tick, trades open and close on the chart, and the results build up as you watch. */
export function LiveBacktest({ report, onClose, symbol = 'XAUUSD' }: { report: BtReport; onClose: () => void; symbol?: string }) {
  const host = useRef<HTMLDivElement>(null); const [bars, setBars] = useState<Bar[] | null>(null); const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(true); const [speed, setSpeed] = useState(1); const [, tick] = useState(0);
  const pos = useRef(START), playRef = useRef(true), speedRef = useRef(1), jump = useRef(false);
  playRef.current = playing; speedRef.current = speed;
  useEffect(() => { const tf = report.params.tf ?? 'M15', days = Math.min({ M5: 30, M15: 90, H1: 365, H4: 365 }[tf], report.params.days); fetch(`/api/backtest/candles?days=${days}&symbol=${symbol}${tf === 'M15' ? '' : `&tf=${tf}`}`).then((r) => (r.ok ? r.json() : Promise.reject())).then((j: { bars: Bar[] }) => (j.bars?.length > START + 10 ? setBars(j.bars) : setError('Not enough candles to replay.'))).catch(() => setError('Could not load the candles.')); }, [report]);
  const placed = useMemo(() => (bars ? place(report.replay, bars) : []), [bars, report]);
  const first = placed[0]?.inPos;
  useEffect(() => { if (bars && first !== undefined) pos.current = Math.max(START, first - 40); jump.current = true; }, [bars, first]);
  const snap = useRef(snapshot([], 0, 0, 10_000)); const cur = useRef({ price: 0, time: 0, forming: 0 });

  useEffect(() => {
    if (!bars || !host.current) return;
    const chart: IChartApi = createChart(host.current, { autoSize: true, layout: { attributionLogo: false, background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#a3a3a3', fontFamily: "'Geist Variable', ui-sans-serif, system-ui, sans-serif" }, grid: { vertLines: { color: 'rgba(255,255,255,0.03)' }, horzLines: { color: 'rgba(255,255,255,0.03)' } }, crosshair: { mode: CrosshairMode.Normal }, rightPriceScale: { borderColor: 'rgba(255,255,255,0.08)' }, timeScale: { borderColor: 'rgba(255,255,255,0.08)', timeVisible: true, secondsVisible: false, rightOffset: 12 } });
    const series: ISeriesApi<'Candlestick'> = chart.addSeries(CandlestickSeries, { upColor: UP, downColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, borderVisible: false, priceLineColor: ENTRY });
    const markers = createSeriesMarkers(series, []); let lines: IPriceLine[] = [], openKey = -1, shown = -1, lastCount = -1, raf = 0, last = performance.now(), hud = 0;
    const clear = () => { lines.forEach((l) => series.removePriceLine(l)); lines = []; };
    const frame = (now: number) => {
      const dt = Math.min(0.25, (now - last) / 1000); last = now;
      if (playRef.current) { pos.current = Math.min(bars.length - 1.001, pos.current + dt * SPEEDS[speedRef.current]![1]); if (pos.current >= bars.length - 1.01) { playRef.current = false; setPlaying(false); } }
      const i = Math.floor(pos.current), f = pos.current - i;
      if (jump.current || i < shown || i - shown > 4) { series.setData(bars.slice(0, i).map((b) => ({ ...fullCandle(b), time: b[0] as UTCTimestamp }))); shown = i - 1; jump.current = false; chart.timeScale().scrollToRealTime(); }
      for (let k = shown + 1; k < i; k++) series.update({ ...fullCandle(bars[k]!), time: bars[k]![0] as UTCTimestamp }); shown = i - 1;
      const c = formingCandle(bars[i]!, f); series.update({ ...c, time: c.time as UTCTimestamp });
      snap.current = snapshot(placed, pos.current, c.close, 10_000); cur.current = { price: c.close, time: c.time, forming: f };
      const s = snap.current, key = s.open ? placed.indexOf(s.open) : -1;
      if (key !== openKey) { clear(); openKey = key; if (s.open) lines = [[s.open.entry, ENTRY, 'Entry'], [s.open.stop, DOWN, 'Stop'], [s.open.target, UP, 'Target']].map(([price, color, title]) => series.createPriceLine({ price: price as number, color: color as string, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: title as string })); }
      if (s.closed.length + (s.open ? 1 : 0) !== lastCount) {
        lastCount = s.closed.length + (s.open ? 1 : 0); const m: SeriesMarker<UTCTimestamp>[] = [];
        for (const t of [...s.closed, ...(s.open ? [s.open] : [])]) { m.push({ time: t.in as UTCTimestamp, position: t.dir === 1 ? 'belowBar' : 'aboveBar', shape: t.dir === 1 ? 'arrowUp' : 'arrowDown', color: t.dir === 1 ? UP : DOWN, text: t.dir === 1 ? 'BUY' : 'SELL' }); if (s.closed.includes(t)) m.push({ time: t.out as UTCTimestamp, position: t.dir === 1 ? 'aboveBar' : 'belowBar', shape: 'circle', color: t.r >= 0 ? UP : DOWN, text: r1(t.r) }); }
        markers.setMarkers(m.sort((a, b) => (a.time as number) - (b.time as number)));
      }
      if (now - hud > 90) { hud = now; tick((n) => n + 1); }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame); return () => { cancelAnimationFrame(raf); chart.remove(); };
  }, [bars, placed]);

  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); else if (e.key === ' ' && !(e.target as HTMLElement).closest('button,input')) { e.preventDefault(); setPlaying((p) => !p); } }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const seek = (v: number) => { pos.current = v; jump.current = true; tick((n) => n + 1); };
  const next = () => { const n = placed.find((t) => t.inPos > pos.current + 1); if (n) seek(Math.max(START, n.inPos - 12)); };
  const s = snap.current, done = s.closed.length, rate = done ? s.wins / done : 0, eq = s.equity ?? 10_000, eqPct = (eq / 10_000 - 1) * 100;
  const pts = [10_000, ...s.closed.map((t) => t.eq)], lo = Math.min(...pts), hi = Math.max(...pts), span = hi - lo || 1;
  const spark = pts.map((v, i) => `${i ? 'L' : 'M'}${(i / Math.max(1, pts.length - 1)) * 100} ${28 - ((v - lo) / span) * 24}`).join(' ');
  const when = cur.current.time ? mdHm(cur.current.time * 1000) : '';
  return createPortal(
    <div className="btlive" role="dialog" aria-label="Live backtest">
      <header className="live-top"><Spark size={16} /><b>Live backtest</b><span className="chip">{report.params.strategies === 'both' ? 'Zones + Swift' : report.params.strategies === 'smc' ? 'Zones' : 'Swift'}</span><span className="chip">{report.params.exit.toUpperCase()}</span><span className="when">{when && `${when} UTC`}</span><button className="ib" onClick={onClose} aria-label="Close" title="Close (Esc)"><Icon name="shrink" size={15} /></button></header>
      <div className="live-main">
        <div className="live-chart">{!bars && !error && <div className="live-load"><Spark size={26} /></div>}{error && <div className="live-load">{error}</div>}<div ref={host} className="live-host" /></div>
        <aside className="live-hud">
          <div className="hud-eq"><span>Account</span><b>${fmt(eq)}</b><em className={eqPct >= 0 ? 'up' : 'down'}>{eqPct >= 0 ? '+' : ''}{eqPct.toFixed(1)}%</em><svg viewBox="0 0 100 30" preserveAspectRatio="none"><path d={spark} fill="none" stroke={eqPct >= 0 ? UP : DOWN} strokeWidth="1.6" vectorEffect="non-scaling-stroke" /></svg></div>
          <div className="hud-grid"><div><b>{done}</b><span>Trades</span></div><div><b>{done ? `${Math.round(rate * 100)}%` : '–'}</b><span>Win rate</span></div><div><b className={s.sumR >= 0 ? 'up' : 'down'}>{done ? r1(s.sumR) : '–'}</b><span>Total</span></div></div>
          <div className={`hud-open ${s.open ? (s.open.dir === 1 ? 'buy' : 'sell') : ''}`}>{s.open ? <><span className="dir">{s.open.dir === 1 ? 'BUY' : 'SELL'}</span><span className="px">{s.open.entry.toFixed(2)}</span><em className={(s.floatingR ?? 0) >= 0 ? 'up' : 'down'}>{r1(s.floatingR ?? 0)}</em></> : <span className="idle">Waiting for a setup</span>}</div>
          <div className="hud-recent">{[...s.closed].reverse().slice(0, 7).map((t, i) => <div key={i}><span className={`dir ${t.dir === 1 ? 'buy' : 'sell'}`}>{t.dir === 1 ? 'BUY' : 'SELL'}</span><span className="sub">{t.swift ? 'Swift' : 'Zones'}</span><em className={t.r >= 0 ? 'up' : 'down'}>{r1(t.r)}</em></div>)}</div>
        </aside>
      </div>
      <footer className="live-bar">
        <button className="pbtn" onClick={() => { if (!playing && bars && pos.current >= bars.length - 1.5) seek(START); setPlaying((p) => !p); }} aria-label={playing ? 'Pause' : 'Play'} title="Space"><Icon name={playing ? 'pause' : 'play'} size={17} /></button>
        <button className="pbtn ghost" onClick={next} aria-label="Next trade" title="Jump to the next trade"><Icon name="step" size={16} /></button>
        <div className="seg" role="group" aria-label="Speed">{SPEEDS.map(([t], i) => <button key={t} className={i === speed ? 'on' : ''} onClick={() => setSpeed(i)}>{t}</button>)}</div>
        <input type="range" min={START} max={Math.max(START + 1, (bars?.length ?? 2) - 1)} step={1} value={Math.round(pos.current)} onChange={(e) => seek(Number(e.target.value))} aria-label="Position" />
      </footer>
    </div>,
    document.body,
  );
}
