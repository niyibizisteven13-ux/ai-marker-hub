import { nameOf, studyDef, studyLabel, type Study } from '../../lib/studies.js';
import type { StudyCtl } from '../../lib/useStudyList.js';
import { dock } from '../../lib/dock.js';
import type { PaneBox } from './useStudySeries.js';
import { ToolIcon } from './ToolIcon.js';

/**
 * The indicator names and values at the top of each pane (like TradingView): the values follow the crosshair, or show the
 * latest bar. Each line has hide, settings and remove. Hidden indicators stay listed on the price pane, dimmed, so they can come back.
 */
/** Without the crosshair, the newest bar that has a value (the forming candle may not have one yet). */
const lastSet = (v: Array<number | null>, from: number) => { for (let i = from; i >= Math.max(0, from - 3); i--) if (v[i] !== null && v[i] !== undefined) return i; return from; };

export function StudyLegend({ boxes, hover, studies, n }: { boxes: PaneBox[]; hover: number | null; studies: StudyCtl; n: number }) {
  const at = hover === null || hover < 0 || hover >= n ? n - 1 : hover, hidden = studies.list.filter((s) => s.hidden);
  return <>{boxes.map((b) => {
    const rows = b.rows.map(({ s, out }) => <Row key={s.uid} s={s} studies={studies} note={out.note} bad={out.bad}
      values={out.plots.filter((p) => p.kind !== 'dots').map((p) => { const i = hover === null ? lastSet(p.values, at) : at; return { color: p.barColors?.[i] ?? p.color, v: p.values[i], label: p.label }; })} digits={out.digits} />);
    const extra = b.pane === 0 ? hidden.map((s) => <Row key={s.uid} s={s} studies={studies} values={[]} digits={2} />) : [];
    if (!rows.length && !extra.length) return null;
    return <div key={b.pane} className={`studylg ${b.pane === 0 ? 'p0' : 'pn'}`} style={b.pane === 0 ? { ['--p0h' as string]: `${b.height}px` } : { top: b.top + 4 }} data-testid={`legend-${b.pane}`}>{rows}{extra}</div>;
  })}</>;
}

function Row({ s, studies, values, digits, note, bad }: { s: Study; studies: StudyCtl; values: Array<{ color: string; v: number | null | undefined; label: string }>; digits: number; note?: string; bad?: boolean }) {
  const d = studyDef(s.id), name = nameOf(s), many = values.length > 6;
  return <div className={`lgrow${s.hidden ? ' off' : ''}`} title={d.about}>
    <button className="lgname" onClick={() => studies.edit(s.uid)} title={`${name}: settings`}>{studyLabel(s)}</button>
    {!many && values.map((x, i) => <span key={i} className="lgval" style={{ color: x.color }} title={x.label}>{x.v === null || x.v === undefined ? '–' : x.v.toFixed(digits)}</span>)}
    {note && <span className={`lgnote${bad ? ' bad' : ''}`}>{note}</span>}
    <span className="lgbtns" onPointerDown={(e) => e.stopPropagation()}>
      <button onClick={() => studies.toggle(s.uid)} aria-label={s.hidden ? `Show ${name}` : `Hide ${name}`} title={s.hidden ? 'Show' : 'Hide'}><ToolIcon name={s.hidden ? 'eyeoff' : 'eye'} size={13} /></button>
      <button onClick={() => studies.edit(s.uid)} aria-label={`${name} settings`} title="Settings"><ToolIcon name="gear" size={13} /></button>
      {s.code !== undefined && <button onClick={() => dock.show(s)} aria-label={`Edit the code of ${name}`} title="Code"><ToolIcon name="code" size={13} /></button>}
      <button onClick={() => studies.remove(s.uid)} aria-label={`Remove ${name}`} title="Remove"><ToolIcon name="close" size={12} /></button>
    </span>
  </div>;
}
