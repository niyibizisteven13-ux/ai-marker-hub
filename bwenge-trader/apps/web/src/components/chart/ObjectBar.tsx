import { useState } from 'react';
import { newId, PALETTE, positionStats, shift, toolOf, type Dash, type UserDrawing } from '../../lib/tools.js';
import type { DrawCtl } from '../../lib/useUserDrawings.js';
import { ToolIcon } from './ToolIcon.js';

const LEVELS = new Set(['hline', 'hray']);

const DASHES: Array<[Dash, string]> = [['solid', '—'], ['dashed', '- -'], ['dotted', '···']];
const TEXTED = new Set(['text', 'hline', 'hray', 'rect', 'callout', 'flag', 'pricelabel', 'arrowup', 'arrowdown']);

/** The small toolbar for the selected drawing: colour, thickness, line style, text, lock, copy, delete. */
export function ObjectBar({ d, draw, barMs, onAlert }: { d: UserDrawing; draw: DrawCtl; barMs: number; onAlert?: (price: number) => void }) {
  const [colors, setColors] = useState(false); const def = toolOf(d.tool), pos = d.tool === 'long' || d.tool === 'short' ? positionStats(d) : null;
  const edit = () => { const t = window.prompt(d.tool === 'text' || d.tool === 'callout' ? 'Text' : 'Label (empty for none)', d.text ?? ''); if (t !== null) draw.update({ ...d, text: t.slice(0, 200) }); };
  return <div className="objbar" role="toolbar" aria-label={`${def.name} settings`} onPointerDown={(e) => e.stopPropagation()}>
    <span className="ob-name">{def.name}{pos ? <em> · R:R {pos.valid ? pos.rr.toFixed(2) : '–'}</em> : null}</span>
    <div className="ob-color"><button className="ob-swatch" style={{ background: d.style.color }} onClick={() => setColors(!colors)} aria-label="Colour" aria-expanded={colors} disabled={d.locked} />
      {colors && <div className="ob-palette">{PALETTE.map((c) => <button key={c} style={{ background: c }} className={c === d.style.color ? 'on' : ''} onClick={() => { draw.setStyle({ color: c }); setColors(false); }} aria-label={`Colour ${c}`} />)}</div>}</div>
    <div className="ob-seg" role="group" aria-label="Thickness">{([1, 2, 3, 4] as const).map((w) => <button key={w} className={d.style.width === w ? 'on' : ''} onClick={() => draw.setStyle({ width: w })} disabled={d.locked} aria-label={`Thickness ${w}`} title={`${w}px`}><i style={{ height: w }} /></button>)}</div>
    <div className="ob-seg" role="group" aria-label="Line style">{DASHES.map(([k, t]) => <button key={k} className={d.style.dash === k ? 'on' : ''} onClick={() => draw.setStyle({ dash: k })} disabled={d.locked} aria-label={`${k} line`}>{t}</button>)}</div>
    {TEXTED.has(d.tool) && <button className="ob-btn" onClick={edit} disabled={d.locked} title="Edit text" aria-label="Edit text"><ToolIcon name="edit" size={16} /></button>}
    {onAlert && LEVELS.has(d.tool) && <button className="ob-btn" onClick={() => onAlert(d.pts[0]!.p)} title="Alert at this price" aria-label="Alert at this price"><ToolIcon name="bell" size={16} /></button>}
    <button className={`ob-btn ${d.locked ? 'on' : ''}`} onClick={() => draw.update({ ...d, locked: !d.locked })} title={d.locked ? 'Unlock' : 'Lock (cannot be moved)'} aria-label={d.locked ? 'Unlock' : 'Lock'} aria-pressed={!!d.locked}><ToolIcon name={d.locked ? 'lock' : 'unlock'} size={16} /></button>
    <button className="ob-btn" onClick={() => { const c = { ...shift(d, 3 * barMs, 0), id: newId(), locked: false }; draw.add(c); }} title="Copy" aria-label="Copy"><ToolIcon name="clone" size={16} /></button>
    <button className="ob-btn danger" onClick={() => draw.remove(d.id)} title="Delete · Del" aria-label="Delete"><ToolIcon name="trash" size={16} /></button>
    <button className="ob-btn" onClick={() => draw.select(null)} title="Done · Esc" aria-label="Deselect"><ToolIcon name="close" size={14} /></button>
  </div>;
}
