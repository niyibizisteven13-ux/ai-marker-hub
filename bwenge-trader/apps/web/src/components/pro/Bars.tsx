import { useRef } from 'react';
import { TF_MS, type Candle, type Timeframe } from '@bwenge/engine';
import { Menu } from '../Menu.js';
import { ToolIcon } from '../chart/ToolIcon.js';
import type { ReplayCtl } from '../../lib/useReplay.js';
import { Icon } from '@bwenge/ui';
import { full } from '../../lib/tz.js';

export interface Span { from: number; to: number; tf: Timeframe; /** The day asked for. */ at?: number }
const DAY = 86_400_000;
export const RANGES: Array<[string, string, number, Timeframe]> = [['1D', 'One day', DAY, 'M5'], ['5D', 'Five days', 5 * DAY, 'M15'], ['1M', 'One month', 30 * DAY, 'H1'], ['3M', 'Three months', 91 * DAY, 'H4'], ['6M', 'Six months', 182 * DAY, 'D1'], ['1Y', 'One year', 365 * DAY, 'D1'], ['All', 'Everything', 4000 * DAY, 'W1']];
/** The view around a date. Far back, small candles would take thousands of downloads, so the timeframe grows until the date is near. */
export function around(t: number, tf: Timeframe, now: number): Span { const order: Timeframe[] = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1', 'W1'], use = (now - t) / TF_MS[tf] < 4000 ? tf : order.find((x) => TF_MS[x] > TF_MS[tf] && (now - t) / TF_MS[x] < 4000) ?? 'W1'; return { from: t - 60 * TF_MS[use], to: t + 60 * TF_MS[use], tf: use, at: t }; }

/** How far back to look, and straight to a date. */
export function RangeBar({ tf, go }: { tf: Timeframe; go: (s: Span) => void }) {
  const date = useRef<HTMLInputElement>(null);
  return <div className="ranges" role="group" aria-label="Range">
    {RANGES.map(([k, name, ms, t]) => <button key={k} aria-label={name} title={name} onClick={() => go({ from: Date.now() - ms, to: Date.now(), tf: t })}>{k}</button>)}
    <label className="godate" title="Go to a date"><ToolIcon name="daterange" size={16} /><input ref={date} type="date" aria-label="Go to a date" max={new Date().toISOString().slice(0, 10)} onClick={() => { try { date.current?.showPicker(); } catch { /* the field itself opens it */ } }} onChange={(e) => { const t = Date.parse(e.target.value); if (Number.isFinite(t) && t > Date.UTC(2005, 0, 1) && t < Date.now()) { go(around(t, tf, Date.now())); e.target.blur(); } }} /></label>
  </div>;
}

/** Everything that takes the chart somewhere else. */
export function SaveMenu({ onShot, onCopyShot, onCsv, onKeep }: { onShot: () => void; onCopyShot: () => void; onCsv: () => void; onKeep?: () => void }) {
  return <Menu label="Save the chart" trigger={<ToolIcon name="camera" size={16} />}><button className="mrow" data-close onClick={onShot}><ToolIcon name="camera" size={16} /><span>Save image</span></button><button className="mrow" data-close onClick={onCopyShot}><ToolIcon name="clone" size={16} /><span>Copy image</span></button><button className="mrow" data-close onClick={onCsv}><ToolIcon name="save" size={16} /><span>Candles as CSV</span></button>{onKeep && <button className="mrow" data-close onClick={onKeep}><Icon name="folder" size={16} /><span>Keep in chart memory</span></button>}</Menu>;
}

/** Replay on real history, with practice trades. */
/** The days people replay from. */
const starts = (now = new Date()): Array<[string, number]> => { const y = now.getUTCFullYear(), back = (n: number) => Date.UTC(y - n, now.getUTCMonth(), now.getUTCDate()); return [[`January ${y}`, Date.UTC(y, 0, 1)], ['1 year ago', back(1)], ['2 years ago', back(2)], ['5 years ago', back(5)]]; };
export function ReplayBar({ r, from, scripts, onScripts }: { r: ReplayCtl; from: (t: number) => void; /** The indicators are on the chart. Undefined when there are none. */ scripts?: boolean; onScripts?: () => void }) {
  const last: Candle | undefined = r.shown[r.shown.length - 1], open = r.practice.side ? (r.practice.side * (r.price - r.practice.at) * 100) / r.practice.at : null, all = r.practice.done.reduce((a, b) => a + b, 0) + (open ?? 0), show = r.practice.side !== 0 || r.practice.done.length > 0;
  return <div className="replay live" data-testid="live-replay">
    <button onClick={() => r.step(-1)} aria-label="Back one candle" title="Back"><ToolIcon name="replay" size={16} /></button>
    <button onClick={() => r.play(!r.playing)} aria-label={r.playing ? 'Pause' : 'Play'} title={r.playing ? 'Pause' : 'Play'}><Icon name={r.playing ? 'pause' : 'play'} size={16} /></button>
    <button onClick={() => r.step(1)} aria-label="Next candle" title="Next"><Icon name="step" size={16} /></button>
    <input type="range" min={20} max={r.total} value={Math.min(r.n, r.total)} onChange={(e) => r.seek(Number(e.target.value) - 1)} aria-label="Position in history" />
    {scripts !== undefined && <button className={scripts ? 'on' : ''} onClick={onScripts} aria-pressed={scripts} aria-label="Indicators" title={scripts ? 'Candles only' : 'Show indicators'}><ToolIcon name="fx" size={16} /></button>}
    <Menu label="Replay from" trigger={<span className="rwhen">{last ? full(last.time).slice(0, 16) : r.loading ? '…' : 'Replay from'}</span>}>
      {starts().map(([k, t]) => <button key={k} className="mrow" data-close onClick={() => from(t)}><span>{k}</span></button>)}
      <label className="mrow rdate"><span>A day</span><input type="date" aria-label="Replay from a day" min="2015-01-01" max={new Date().toISOString().slice(0, 10)} onChange={(e) => { const t = Date.parse(e.target.value); if (Number.isFinite(t) && t > Date.UTC(2015, 0, 1) && t < Date.now()) from(t); }} /></label>
    </Menu>
    <select value={r.speed} onChange={(e) => r.setSpeed(Number(e.target.value))} aria-label="Replay speed">{[0.5, 1, 2, 5, 10, 30].map((v) => <option key={v} value={v}>{v}×</option>)}</select>
    <button className="rbuy" onClick={() => r.act(1)} aria-pressed={r.practice.side === 1}>Buy</button><button className="rsell" onClick={() => r.act(-1)} aria-pressed={r.practice.side === -1}>Sell</button>{r.practice.side !== 0 && <button onClick={() => r.act(0)}>Close</button>}
    {show && <b className={all >= 0 ? 'up' : 'down'} title={`${r.practice.done.length} closed, before costs`}>{all >= 0 ? '+' : '−'}{Math.abs(all).toFixed(2)}%</b>}
    <button onClick={r.stop} aria-label="Leave replay" title="Back to live">Exit</button>
  </div>;
}
