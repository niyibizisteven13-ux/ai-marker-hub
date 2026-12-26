import { useEffect, useMemo, useRef, useState } from 'react';
import type { Candle } from '@bwenge/engine';
import { ScriptDialog } from '../pro/ScriptDialog.js';
import { readTemplates, useKept } from '../../lib/kept.js';
import { clampParam, makeStudy, MAX_STUDIES, nameOf, STUDIES, STUDY_GROUPS, studyDef, studyLabel, type Study } from '../../lib/studies.js';
import { PALETTE } from '../../lib/tools.js';
import type { StudyCtl } from '../../lib/useStudyList.js';
import { ToolIcon } from './ToolIcon.js';

function useEsc(close: () => void) { useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [close]); }

/** "Indicators": search and add. Stays open so several can be added in a row; the count shows what is already on the chart. */
export function StudyPicker({ studies, onScript }: { studies: StudyCtl; onScript: () => void }) {
  const [sets, keep] = useKept('bwenge.templates.v1', readTemplates), saveSet = () => { const name = window.prompt('Name this set of indicators', '')?.trim().slice(0, 30); if (name) keep((l) => [{ name, studies: studies.list }, ...l.filter((x) => x.name !== name)]); };
  const [q, setQ] = useState(''), input = useRef<HTMLInputElement>(null), close = () => studies.setPicker(false); useEsc(close);
  useEffect(() => { input.current?.focus(); }, []);
  const found = useMemo(() => { const t = q.trim().toLowerCase(); return t ? STUDIES.filter((s) => `${s.name} ${s.short} ${s.about}`.toLowerCase().includes(t)) : STUDIES; }, [q]);
  const count = (id: string) => studies.list.filter((s) => s.id === id).length;
  return <div className="stscrim" onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
    <div className="stdlg picker" role="dialog" aria-modal="true" aria-label="Indicators">
      <header><b>Indicators</b><span className="muted">{studies.list.length}/{MAX_STUDIES}</span><button className="stx" onClick={close} aria-label="Close"><ToolIcon name="close" size={16} /></button></header>
      <label className="stsearch"><ToolIcon name="search" size={15} /><input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search indicators" /><button type="button" className="stscript" onClick={onScript}><ToolIcon name="code" size={15} />New script</button></label>
      {!q.trim() && sets.length > 0 && <div className="stsets" aria-label="Saved sets">{sets.map((t) => <span key={t.name}><button onClick={() => { if (!studies.list.length || window.confirm(`Replace the indicators on the chart with “${t.name}”?`)) { studies.setList(t.studies); studies.setPicker(false); } }}>{t.name}</button><button onClick={() => { if (window.confirm(`Delete “${t.name}”?`)) keep((l) => l.filter((x) => x.name !== t.name)); }} aria-label={`Delete the set ${t.name}`}><ToolIcon name="close" size={11} /></button></span>)}</div>}
      {!q.trim() && studies.list.length > 0 && <div className="ston" data-testid="on-chart"><h4>On your chart</h4>
        {studies.list.map((s) => { const d = studyDef(s.id); return <div key={s.uid} className={`stonrow${s.hidden ? ' off' : ''}`}>
          <span className="stdot" style={{ background: s.colors[(d.plots.find((x) => x.kind !== 'hist') ?? d.plots[0])?.key ?? ''] ?? d.plots[0]?.color ?? '#fff' }} /><span className="stonname">{studyLabel(s)} {!s.code && <span className="muted">· {d.name}</span>}</span>
          <button onClick={() => studies.toggle(s.uid)} aria-label={s.hidden ? `Show ${nameOf(s)}` : `Hide ${nameOf(s)}`} title={s.hidden ? 'Show' : 'Hide'}><ToolIcon name={s.hidden ? 'eyeoff' : 'eye'} size={15} /></button>
          <button onClick={() => { studies.setPicker(false); studies.edit(s.uid); }} aria-label={`${nameOf(s)} settings`} title="Settings"><ToolIcon name="gear" size={15} /></button>
          <button className="danger" onClick={() => studies.remove(s.uid)} aria-label={`Remove ${nameOf(s)}`} title="Remove" data-testid={`remove-${s.uid}`}><ToolIcon name="trash" size={15} /></button>
        </div>; })}
        <button className="stclear keep" onClick={saveSet}>Save as a set</button>{studies.list.length > 1 && <button className="stclear" onClick={() => { if (window.confirm('Remove all indicators from the chart?')) studies.setList([]); }}>Remove all</button>}
      </div>}
      <div className="stlist">
        {STUDY_GROUPS.map((g) => { const items = found.filter((s) => s.group === g); if (!items.length) return null; return <section key={g}><h4>{g}</h4>
          {items.map((s) => <button key={s.id} className="stitem" disabled={studies.full} onClick={() => studies.add(s.id)} data-testid={`add-${s.id}`}>
            <span className="stshort">{s.short}</span><span className="stmain"><b>{s.name}</b><em>{s.about}</em></span>
            <span className="stwhere">{s.pane ? 'own pane' : 'on price'}</span>{count(s.id) > 0 && <span className="stcount" aria-label={`${count(s.id)} on chart`}>{count(s.id)}</span>}
          </button>)}</section>; })}
        {!found.length && <p className="muted stempty">No indicator matches “{q}”.</p>}
      </div>
      {studies.full && <footer className="muted">{MAX_STUDIES} indicators is the most a chart holds. Remove one to add another.</footer>}
    </div>
  </div>;
}

/** The settings of one indicator: its lengths and its colours. Nothing changes on the chart until Apply. */
export function StudySettings({ s, studies }: { s: Study; studies: StudyCtl }) {
  const d = studyDef(s.id), [draft, setDraft] = useState<Study>(s), close = () => studies.edit(null); useEsc(close);
  const [raw, setRaw] = useState<Record<string, string>>(() => Object.fromEntries(d.params.map((p) => [p.key, String(s.params[p.key] ?? p.def)])));
  const apply = () => { studies.update({ ...draft, params: Object.fromEntries(d.params.map((p) => [p.key, clampParam(p, Number(raw[p.key]))])) }); close(); };
  const reset = () => { const f = makeStudy(s.id); setDraft({ ...draft, params: f.params, colors: f.colors }); setRaw(Object.fromEntries(d.params.map((p) => [p.key, String(f.params[p.key])]))); };
  return <div className="stscrim" onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
    <form className="stdlg settings" role="dialog" aria-modal="true" aria-label={`${d.name} settings`} onSubmit={(e) => { e.preventDefault(); apply(); }}>
      <header><b>{d.name}</b><button type="button" className="stx" onClick={close} aria-label="Close"><ToolIcon name="close" size={16} /></button></header>
      <p className="muted stabout">{d.about}</p>
      {d.params.length > 0 && <fieldset><legend>Inputs</legend>{d.params.map((p) => <label key={p.key} className="strow"><span>{p.label}</span>
        <input type="number" inputMode="decimal" min={p.min} max={p.max} step={p.step} value={raw[p.key] ?? ''} onChange={(e) => setRaw({ ...raw, [p.key]: e.target.value })} onBlur={() => setRaw({ ...raw, [p.key]: String(clampParam(p, Number(raw[p.key]))) })} aria-label={p.label} /></label>)}</fieldset>}
      <fieldset><legend>Style</legend>{d.plots.map((p) => { const cur = draft.colors[p.key] ?? p.color, sw = [...new Set([p.color, ...PALETTE])]; return <div key={p.key} className="strow"><span>{p.label}</span>
        <span className="stswatches" role="radiogroup" aria-label={`${p.label} colour`}>{sw.map((c) => <button type="button" key={c} role="radio" aria-checked={c === cur} className={c === cur ? 'on' : ''} style={{ background: c }} onClick={() => setDraft({ ...draft, colors: { ...draft.colors, [p.key]: c } })} aria-label={`Colour ${c}`} />)}</span></div>; })}</fieldset>
      <footer><button type="button" className="ghost" onClick={reset}>Defaults</button><button type="button" className="ghost danger" onClick={() => studies.remove(s.uid)}>Remove</button><span style={{ flex: 1 }} /><button type="button" className="ghost" onClick={close}>Cancel</button><button type="submit" className="primary">Apply</button></footer>
    </form>
  </div>;
}

/** Whichever dialog is open. */
export function StudyDialogs({ studies, candles, onAsk }: { studies: StudyCtl; candles: Candle[]; onAsk?: (q: string) => void }) {
  const [fresh, setFresh] = useState(false);
  const editing = studies.editing ? studies.list.find((s) => s.uid === studies.editing) : undefined;
  if (fresh || editing?.code !== undefined) return <ScriptDialog key={editing?.uid ?? 'new'} s={fresh ? null : editing!} studies={studies} candles={candles} onAsk={onAsk} onClose={() => { setFresh(false); studies.edit(null); }} />;
  return <>{studies.picker && <StudyPicker studies={studies} onScript={() => { studies.setPicker(false); setFresh(true); }} />}{editing && <StudySettings key={editing.uid} s={editing} studies={studies} />}</>;
}
