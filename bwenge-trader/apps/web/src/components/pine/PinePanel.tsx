import { asWall, loadAccess, openWall } from '../../lib/access.js';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { Candle, Timeframe } from '@bwenge/engine';
import type { SymbolId } from '@bwenge/data';
import { AiMark, Icon } from '@bwenge/ui';
import { dock, titleOf, useDock } from '../../lib/dock.js';
import { EXAMPLES, NEW_INDICATOR, NEW_STRATEGY } from '../../lib/pineExamples.js';
import { PINE_MAX, runOnChart, type PineResult } from '../../lib/pine.js';
import { makeScript } from '../../lib/studies.js';
import { readScripts, useKept } from '../../lib/kept.js';
import type { StudyCtl } from '../../lib/useStudyList.js';
import { Menu } from '../Menu.js';
import { Spark } from '../Spark.js';
import { ToolIcon } from '../chart/ToolIcon.js';

const Editor = lazy(() => import('./Editor.js'));
/** What the script gives, in a few words. */
export function gives(r: PineResult): string { const o = r.out!, n = o.plots.filter((p) => !p.hidden).length, many = (k: number, w: string) => (k ? `${k} ${w}${k === 1 ? '' : 's'}` : ''); return [o.report ? many(o.report.all.trades, 'trade') || 'No trades' : '', many(n, 'plot'), many(o.alerts.length, 'alert')].filter(Boolean).join(', ') || 'Nothing drawn yet'; }

/** Write a script, see at once whether it runs, and put it on the chart. */
export function PinePanel({ studies, candles, symbol, tf, live, ai, say }: { studies: StudyCtl; candles: Candle[]; symbol: SymbolId; tf: Timeframe; live: boolean; ai: boolean; say: (m: string) => void }) {
  const { draft } = useDock(), [kept, keep] = useKept('bwenge.scripts.v1', readScripts), [res, setRes] = useState<PineResult | null>(null), [jump, setJump] = useState<{ line: number; col: number } | null>(null);
  const on = draft.uid ? studies.list.find((s) => s.uid === draft.uid) : undefined, name = titleOf(draft.code), dirty = draft.code !== draft.saved, latest = useRef(candles); latest.current = candles; const ready = candles.length > 0;
  useEffect(() => { let go = true; const t = setTimeout(() => { if (!draft.code.trim()) { setRes(null); return; } void runOnChart(draft.code, latest.current, { symbol, tf, live }).then((r) => { if (go) setRes(r); }); }, 350); return () => { go = false; clearTimeout(t); }; }, [draft.code, symbol, tf, live, ready]);
  const fault = res?.error ?? null, newest = useRef(res); newest.current = res;
  const save = () => { const code = dock.get().draft.code; if (!code.trim()) return; keep((l) => [{ name: titleOf(code), code }, ...l.filter((x) => x.name !== titleOf(code))]); dock.kept(); say(`Saved ${titleOf(code)}`); };
  const add = async () => {
    const code = dock.get().draft.code; if (!code.trim()) return; const r = await runOnChart(code, latest.current, { symbol, tf, live }); setRes(r); if (!r.out) { if (r.error?.line) setJump({ line: r.error.line, col: r.error.col }); return; }
    const old = studies.list.find((s) => s.uid === dock.get().draft.uid); if (!old && studies.full) { say('The chart is full. Remove an indicator first.'); return; }
    const s = { ...makeScript(code, titleOf(code), !r.out.overlay, old?.uid), ...(old?.inputs ? { inputs: old.inputs } : {}) }; studies.put(s); keep((l) => [{ name: s.name!, code }, ...l.filter((x) => x.name !== s.name)]); dock.kept(s.uid); if (r.out.report) dock.test(s.uid); say(old ? 'Chart updated' : `${s.name} is on the chart`);
  };
  const [want, setWant] = useState(''), [asking, setAsking] = useState(false), [note, setNote] = useState<{ text: string; back?: string; bad?: boolean } | null>(null), stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []); useEffect(() => setNote(null), [draft.id]);
  const ask = async (q: string, error?: string) => {
    if (q.trim().length < 2 || asking) return; setAsking(true); setNote(null); const c = new AbortController(), before = dock.get().draft; stop.current = c;
    try {
      const r = await fetch('/api/ai/pine', { method: 'POST', signal: c.signal, headers: { 'content-type': 'application/json', 'x-requested-with': 'bwenge' }, body: JSON.stringify({ ask: q, code: before.code === NEW_INDICATOR ? '' : before.code, ...(error ? { error } : {}) }) }), j = (await r.json().catch(() => ({}))) as { code?: string; note?: string; error?: string; wall?: string }; void loadAccess(); if (asWall(j.wall)) openWall(asWall(j.wall)!);
      if (!r.ok) setNote({ text: j.error ?? 'The AI could not answer right now.', bad: true });
      else if (!j.code) setNote({ text: j.note ?? '' });
      else if (dock.get().draft.id !== before.id || dock.get().draft.code !== before.code) setNote({ text: 'The script changed while the AI was writing, so its version was not used.', bad: true });
      else { dock.edit(j.code); setWant(''); setNote({ text: j.note ?? 'Done.', back: before.code }); }
    } catch { if (!c.signal.aborted) setNote({ text: 'No connection.', bad: true }); } finally { setAsking(false); }
  };
  const faultText = fault ? `${fault.line ? `Line ${fault.line}: ` : ''}${fault.text}` : '', logs = useMemo(() => res?.out?.logs.slice(-50) ?? [], [res]), [seeLogs, setSeeLogs] = useState(false);
  return <div className="pine" data-testid="pine">
    <div className="pine-bar">
      <Menu label="Scripts" align="left" trigger={<span className="pine-name">{name}{dirty && <i aria-label="Not saved" title="Not saved" />}<Icon name="chevron" size={13} /></span>}>
        <button className="mrow" data-close onClick={() => dock.load(NEW_INDICATOR)}><span>New indicator</span></button><button className="mrow" data-close onClick={() => dock.load(NEW_STRATEGY)}><span>New strategy</span></button>
        {kept.length > 0 && <><h5>Yours</h5><div className="pine-list">{kept.map((k) => <div key={k.name} className="pine-item"><button className="mrow" data-close onClick={() => dock.load(k.code, studies.list.find((s) => s.code === k.code)?.uid ?? null, k.code)}><span>{k.name}</span></button><button className="iconbtn" aria-label={`Delete ${k.name}`} title="Delete" onClick={() => { if (window.confirm(`Delete “${k.name}”? It stays on the chart if it is there.`)) keep((l) => l.filter((x) => x.name !== k.name)); }}><ToolIcon name="trash" size={14} /></button></div>)}</div></>}
        <h5>Examples</h5>{EXAMPLES.map((e) => <button key={e.name} className="mrow" data-close onClick={() => dock.load(e.code)}><span>{e.name}</span></button>)}
      </Menu>
      <span className="grow" />
      {on && res?.out?.report && <button className="dbtn" onClick={() => { dock.test(on.uid); dock.open('tester'); }}>Results</button>}{on && <button className="dbtn" onClick={() => studies.edit(on.uid)}>Settings</button>}<button className="dbtn" onClick={save} disabled={!dirty} title="Save (Ctrl S)">Save</button><button className="dbtn pri" onClick={() => void add()} disabled={!draft.code.trim() || (!!on && on.code === draft.code)} title="Ctrl Enter">{on ? 'Update chart' : 'Add to chart'}</button>
    </div>
    <Suspense fallback={<div className="pine-code pine-wait"><Spark size={32} /></div>}><Editor doc={draft.id} code={draft.code} fault={fault} jump={jump} onChange={(c) => dock.edit(c.slice(0, PINE_MAX))} onSave={save} onRun={() => void add()} /></Suspense>
    {seeLogs && logs.length > 0 && <ul className="pine-logs" aria-label="Logs">{logs.map((l, i) => <li key={i} className={l.level}>{l.text}</li>)}</ul>}
    <div className="pine-foot">
      <div className={`pine-stat${fault ? ' bad' : ''}`} role="status">{fault ? <><button onClick={() => setJump({ line: Math.max(1, fault.line), col: fault.col })} title="Go to the line">{faultText}</button>{ai && <button className="dbtn" disabled={asking} onClick={() => void ask('Fix this error and change nothing else.', faultText)}>Fix with AI</button>}</> : res?.out ? <span>{gives(res)}</span> : <span>Checking</span>}{logs.length > 0 && !fault && <button className="dbtn" onClick={() => setSeeLogs((v) => !v)} aria-expanded={seeLogs}>Logs {logs.length}</button>}</div>
      {ai && <form className="pine-ask" onSubmit={(e) => { e.preventDefault(); void ask(want); }}><AiMark size={16} busy={asking} /><input value={want} onChange={(e) => setWant(e.target.value)} maxLength={1000} disabled={asking} placeholder={asking ? 'Writing' : 'Describe a script or a change'} aria-label="Ask the AI to write or change this script" />{asking ? <button type="button" onClick={() => stop.current?.abort()} aria-label="Stop" title="Stop"><i className="stopdot" aria-hidden /></button> : <button type="submit" disabled={want.trim().length < 2} aria-label="Write it" title="Write it"><Icon name="up" size={14} /></button>}</form>}
    </div>
    {note && <div className={`pine-note${note.bad ? ' bad' : ''}`} role="status"><span>{note.text}</span>{note.back !== undefined && <button className="dbtn" onClick={() => { dock.edit(note.back!); setNote(null); }}>Undo</button>}<button className="dbtn" onClick={() => setNote(null)}>{note.back !== undefined ? 'Keep' : 'Close'}</button></div>}
  </div>;
}
