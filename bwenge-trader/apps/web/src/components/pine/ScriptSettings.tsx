import { useMemo, useState } from 'react';
import type { PineInput } from '@bwenge/engine';
import { dock } from '../../lib/dock.js';
import { usePineRuns } from '../../lib/pine.js';
import type { Study } from '../../lib/studies.js';
import type { StudyCtl } from '../../lib/useStudyList.js';
import { Dialog } from '../pro/Dialog.js';

const FRAMES: Array<[string, string]> = [['', 'Chart'], ['1', '1 minute'], ['5', '5 minutes'], ['15', '15 minutes'], ['30', '30 minutes'], ['60', '1 hour'], ['240', '4 hours'], ['D', '1 day'], ['W', '1 week']], SOURCES = ['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4', 'hlcc4', 'volume'];
type V = string | number | boolean;
const local = (ms: number) => { const d = new Date(ms); return Number.isFinite(ms) ? new Date(ms - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : ''; };
/** Keeps a number inside what the script allows; anything that is not a number goes back to the script's own. */
export const fit = (i: PineInput, raw: string): number => { const n = raw.trim() === '' ? NaN : Number(raw), x = Number.isFinite(n) ? n : Number(i.def), v = i.type === 'int' ? Math.trunc(x) : x; return Math.min(i.max ?? Infinity, Math.max(i.min ?? -Infinity, v)); };

function Field({ i, v, set }: { i: PineInput; v: V; set: (v: V) => void }) {
  const [raw, setRaw] = useState(String(v)); const label = i.title;
  if (i.options?.length) return <select aria-label={label} value={String(v)} onChange={(e) => set(i.options!.find((o) => String(o) === e.target.value) ?? e.target.value)}>{i.options.map((o) => <option key={String(o)} value={String(o)}>{String(o)}</option>)}</select>;
  switch (i.type) {
    case 'bool': return <input type="checkbox" aria-label={label} checked={v === true} onChange={(e) => set(e.target.checked)} />;
    case 'color': return <input type="color" aria-label={label} value={/^#[0-9a-f]{6}/i.test(String(v)) ? String(v).slice(0, 7) : '#ffffff'} onChange={(e) => set(e.target.value + (/^#[0-9a-f]{8}$/i.test(String(v)) ? String(v).slice(7) : ''))} />;
    case 'source': return <select aria-label={label} value={String(v)} onChange={(e) => set(e.target.value)}>{[...new Set([String(v), ...SOURCES])].filter(Boolean).map((s) => <option key={s}>{s}</option>)}</select>;
    case 'timeframe': return <select aria-label={label} value={String(v)} onChange={(e) => set(e.target.value)}>{[...FRAMES, ...(FRAMES.some(([k]) => k === v) ? [] : [[String(v), String(v)] as [string, string]])].map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>;
    case 'time': return <input type="datetime-local" aria-label={label} value={local(Number(v))} onChange={(e) => { const t = Date.parse(e.target.value); if (Number.isFinite(t)) set(t); }} />;
    case 'int': case 'float': case 'price': return <input type="number" inputMode="decimal" aria-label={label} value={raw} min={i.min} max={i.max} step={i.step ?? (i.type === 'int' ? 1 : 'any')} onChange={(e) => { setRaw(e.target.value); set(fit(i, e.target.value)); }} onBlur={() => setRaw(String(fit(i, raw)))} />;
    case 'text': return <textarea aria-label={label} rows={3} value={String(v)} onChange={(e) => set(e.target.value)} />;
    default: return <input type="text" aria-label={label} value={String(v)} onChange={(e) => set(e.target.value)} />;
  }
}
/** The settings a script asks for with input.*. Only what the person changed is kept, so a new version of the script brings its own new defaults. */
export function ScriptSettings({ s, studies }: { s: Study; studies: StudyCtl }) {
  const run = usePineRuns().get(s.uid), inputs = run?.out?.inputs ?? [], close = () => studies.edit(null), [mine, setMine] = useState<Record<string, V>>(s.inputs ?? {}), [turn, setTurn] = useState(0);
  const groups = useMemo(() => { const m = new Map<string, PineInput[]>(); for (const i of inputs) m.set(i.group ?? '', [...(m.get(i.group ?? '') ?? []), i]); return [...m]; }, [inputs]);
  const apply = () => { const kept = Object.fromEntries(Object.entries(mine).filter(([k, v]) => { const i = inputs.find((x) => x.key === k); return i && i.def !== v; })), { inputs: _old, ...rest } = s; studies.update(Object.keys(kept).length ? { ...rest, inputs: kept } : rest); close(); };
  return <Dialog title={s.name ?? 'Script'} onClose={close} foot={<><button className="ghost" onClick={() => { if (dock.show(s)) close(); }}>Edit code</button><button className="ghost danger" onClick={() => studies.remove(s.uid)}>Remove</button><span style={{ flex: 1 }} />{inputs.length > 0 && <button className="ghost" onClick={() => { setMine({}); setTurn((n) => n + 1); }}>Defaults</button>}<button className="primary" onClick={inputs.length ? apply : close}>{inputs.length ? 'Apply' : 'Close'}</button></>}>
    <div className="pset">{run?.error && <p className="aerr">{run.error.line ? `Line ${run.error.line}: ` : ''}{run.error.text}</p>}{!run && <p className="muted">Working it out.</p>}{run?.out && !inputs.length && <p className="muted">This script has no settings. Add them with input.int, input.float or input.bool.</p>}
      {groups.map(([g, list]) => <fieldset key={g || '-'}>{g && <legend>{g}</legend>}{list.map((i) => <label key={`${i.key}${turn}`} className={`strow${i.type === 'text' ? ' tall' : ''}`} title={i.tip}><span>{i.title}</span><Field i={i} v={mine[i.key] ?? i.def} set={(v) => setMine((m) => ({ ...m, [i.key]: v }))} /></label>)}</fieldset>)}</div>
  </Dialog>;
}
