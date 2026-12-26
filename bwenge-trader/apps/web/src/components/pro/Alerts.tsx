import { useState } from 'react';
import { specOf, type SymbolId } from '@bwenge/data';
import { Dialog } from './Dialog.js';
import { ToolIcon } from '../chart/ToolIcon.js';
import { px } from '../../lib/markets.js';
import type { AlertKind, AlertsCtl } from '../../lib/alerts.js';
import type { Study } from '../../lib/studies.js';

const WHEN: Array<[string, string]> = [['touch', 'Price reaches'], ['close_above', 'Closes above'], ['close_below', 'Closes below'], ['rsi_above', 'RSI goes above'], ['rsi_below', 'RSI goes below'], ['ema_above', 'Closes above EMA'], ['ema_below', 'Closes below EMA']];
const TFS: Array<[string, string]> = [['M5', '5m'], ['M15', '15m'], ['M30', '30m'], ['H1', '1h'], ['H4', '4h'], ['D1', '1d']], HOURS: Array<[number, string]> = [[24, '1 day'], [168, '1 week'], [720, '1 month']];
export interface ScriptAlert { key: string; name: string; title: string; code: string; inputs?: Record<string, string | number | boolean> }
/** What the scripts on the chart can tell you about: their own alerts, and a strategy's orders. */
export const scriptAlerts = (list: Study[], runs: ReadonlyMap<string, { out?: { alerts: Array<{ title: string }>; report?: unknown } }>): ScriptAlert[] => list.flatMap((s) => { const o = s.code === undefined ? undefined : runs.get(s.uid)?.out; return o ? [...(o.report ? ['Strategy orders'] : []), ...new Set(o.alerts.map((a) => a.title))].map((title) => ({ key: `script:${s.uid}:${title}`, name: s.name ?? 'Script', title, code: s.code!, ...(s.inputs ? { inputs: s.inputs } : {}) })) : []; });
const start = (w: string, price: number | null, digits: number) => (w.startsWith('rsi') ? (w === 'rsi_above' ? '70' : '30') : w.startsWith('ema') ? '50' : price === null ? '' : price.toFixed(digits));

export function AlertDialog({ symbol, price, at, tf, alerts, scripts, onDone, onClose }: { /** Scripts on the chart that have alerts or orders. */ scripts: ScriptAlert[]; symbol: SymbolId; price: number | null; /** A level picked on the chart. */ at?: number; tf: string; alerts: AlertsCtl; onDone: (m: string) => void; onClose: () => void }) {
  const s = specOf(symbol), [when, setWhen] = useState('touch'), [value, setValue] = useState(() => start('touch', at ?? price, s.decimals)), [frame, setFrame] = useState(TFS.some(([k]) => k === tf) ? tf : 'M15'), [hours, setHours] = useState(168), [note, setNote] = useState(''), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const make = async () => {
    const own = scripts.find((x) => x.key === when);
    if (own) { setBusy(true); const e = await alerts.add({ symbol, kind: 'script', price: 0, tf: frame, hours, note, code: own.code, title: own.title, ...(own.inputs ? { inputs: own.inputs } : {}) }); setBusy(false); if (e) setErr(e); else { onDone('Alert set'); onClose(); } return; }
    const n = Number(value); if (!Number.isFinite(n) || n <= 0) { setErr('Type a number.'); return; } if (when === 'touch' && price === null) { setErr('Wait for the live price.'); return; } if (when === 'touch' && n === price) { setErr('Price is there now. Pick another level.'); return; }
    setBusy(true); const kind = (when === 'touch' ? (n > price! ? 'above' : 'below') : when) as AlertKind, e = await alerts.add({ symbol, kind, price: n, tf: frame, hours, note }); setBusy(false); if (e) setErr(e); else { onDone('Alert set'); onClose(); }
  };
  return <Dialog title="Alerts" side={<span className="muted">{s.name}{price !== null ? ` ${px(symbol, price)}` : ''}</span>} onClose={onClose}>
    <form className="aform" onSubmit={(e) => { e.preventDefault(); void make(); }}>
      <div className="arow"><select value={when} aria-label="Condition" onChange={(e) => { const from = start(when, price, s.decimals).length > 0 && (when.startsWith('rsi') || when.startsWith('ema')) , to = e.target.value; if (from || to.startsWith('rsi') || to.startsWith('ema')) setValue(start(to, at ?? price, s.decimals)); setWhen(to); }}>{WHEN.map(([k, t]) => <option key={k} value={k}>{t}</option>)}{scripts.length > 0 && <optgroup label="Your scripts">{scripts.map((x) => <option key={x.key} value={x.key}>{x.name}: {x.title}</option>)}</optgroup>}</select>
        {!when.startsWith('script:') && <input data-first type="number" step="any" value={value} onChange={(e) => { setValue(e.target.value); setErr(null); }} aria-label={when.startsWith('ema') ? 'EMA length' : when.startsWith('rsi') ? 'RSI value' : 'Price'} />}</div>
      <div className="arow">{when !== 'touch' && <span className="seg" role="group" aria-label="Candle">{TFS.map(([k, t]) => <button type="button" key={k} className={frame === k ? 'on' : ''} aria-pressed={frame === k} onClick={() => setFrame(k)}>{t}</button>)}</span>}<span className="seg" role="group" aria-label="Keep for">{HOURS.map(([h, t]) => <button type="button" key={h} className={hours === h ? 'on' : ''} aria-pressed={hours === h} onClick={() => setHours(h)}>{t}</button>)}</span></div>
      <div className="arow"><input value={note} maxLength={160} onChange={(e) => setNote(e.target.value)} placeholder="Note" aria-label="Note" /><button className="primary" type="submit" disabled={busy}>Set alert</button></div>
      {err && <p className="aerr" role="alert">{err}</p>}
    </form>
    {alerts.active.length > 0 && <div className="stlist">{alerts.active.map((a) => <div key={a.id} className="objrow"><ToolIcon name="bell" size={15} /><span><b>{a.text}</b>{a.note && <small>{a.note}</small>}</span><button onClick={() => void alerts.cancel(a.id)} aria-label={`Remove alert: ${a.text}`}><ToolIcon name="trash" size={15} /></button></div>)}</div>}
  </Dialog>;
}
