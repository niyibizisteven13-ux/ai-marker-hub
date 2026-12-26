import { Dialog } from './Dialog.js';
import { ToolIcon } from '../chart/ToolIcon.js';
import { toolOf } from '../../lib/tools.js';
import { nameOf, studyLabel } from '../../lib/studies.js';
import type { DrawCtl } from '../../lib/useUserDrawings.js';
import type { StudyCtl } from '../../lib/useStudyList.js';

/** Everything on the chart in one list. */
export function Objects({ draw, studies, onClose }: { draw: DrawCtl; studies: StudyCtl; onClose: () => void }) {
  const ds = [...draw.items].reverse();
  return <Dialog title="Objects" side={<span className="muted">{ds.length + studies.list.length}</span>} onClose={onClose}><div className="stlist">
    {!ds.length && !studies.list.length && <p className="muted stempty">Nothing drawn yet.</p>}
    {ds.length > 0 && <h4>Drawings</h4>}{ds.map((d) => { const t = toolOf(d.tool); return <div key={d.id} className={`objrow${d.hidden ? ' off' : ''}`}><i style={{ color: d.style.color }}><ToolIcon name={d.tool} size={16} /></i><button className="objname" onClick={() => { draw.select(d.id); onClose(); }}><b>{t.name}</b>{d.text && <small>{d.text}</small>}</button>
      <button onClick={() => draw.update({ ...d, hidden: !d.hidden })} aria-label={d.hidden ? `Show ${t.name}` : `Hide ${t.name}`}><ToolIcon name={d.hidden ? 'eyeoff' : 'eye'} size={15} /></button><button onClick={() => draw.update({ ...d, locked: !d.locked })} aria-pressed={!!d.locked} aria-label={d.locked ? `Unlock ${t.name}` : `Lock ${t.name}`}><ToolIcon name={d.locked ? 'lock' : 'unlock'} size={15} /></button><button onClick={() => draw.remove(d.id)} aria-label={`Delete ${t.name}`}><ToolIcon name="trash" size={15} /></button></div>; })}
    {studies.list.length > 0 && <h4>Indicators</h4>}{studies.list.map((s) => <div key={s.uid} className={`objrow${s.hidden ? ' off' : ''}`}><i><ToolIcon name={s.code !== undefined ? 'code' : 'fx'} size={16} /></i><button className="objname" onClick={() => { onClose(); studies.edit(s.uid); }}><b>{studyLabel(s)}</b><small>{nameOf(s)}</small></button><button onClick={() => studies.toggle(s.uid)} aria-label={s.hidden ? `Show ${nameOf(s)}` : `Hide ${nameOf(s)}`}><ToolIcon name={s.hidden ? 'eyeoff' : 'eye'} size={15} /></button><button onClick={() => studies.remove(s.uid)} aria-label={`Delete ${nameOf(s)}`}><ToolIcon name="trash" size={15} /></button></div>)}
  </div></Dialog>;
}
