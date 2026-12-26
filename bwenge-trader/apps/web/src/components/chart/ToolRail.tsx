import { useEffect, useRef, useState } from 'react';
import { GROUPS, TOOLS, toolOf, type ToolGroup, type ToolId } from '../../lib/tools.js';
import type { DrawCtl } from '../../lib/useUserDrawings.js';
import { ToolIcon } from './ToolIcon.js';

/**
 * The drawing toolbar down the left of the chart (TradingView style): one button per tool group showing the last tool used in it,
 * with a flyout for the rest; then magnet, keep drawing, show/hide, undo, redo, remove all; and full width at the bottom.
 */
export function ToolRail({ draw, full, onFull }: { draw: DrawCtl; full: boolean; onFull: () => void }) {
  const [last, setLast] = useState<Record<ToolGroup, ToolId>>({ cursor: 'cursor', lines: 'trend', fib: 'fib', forks: 'pitchfork', shapes: 'rect', patterns: 'xabcd', positions: 'long', notes: 'text' });
  const [open, setOpen] = useState<ToolGroup | null>(null); const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!open) return; const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(null); }; window.addEventListener('pointerdown', close); return () => window.removeEventListener('pointerdown', close); }, [open]);
  useEffect(() => { const g = toolOf(draw.tool).group; setLast((l) => (l[g] === draw.tool ? l : { ...l, [g]: draw.tool })); }, [draw.tool]);
  const choose = (t: ToolId) => { draw.setTool(draw.tool === t && t !== 'cursor' ? 'cursor' : t); setOpen(null); };
  const tip = (t: ToolId) => { const d = toolOf(t); return `${d.name}${d.key ? ` · Alt+${d.key.toUpperCase()}` : ''}`; };
  return <div className="toolrail" ref={ref} role="toolbar" aria-label="Drawing tools" aria-orientation="vertical">
    {GROUPS.map((g) => { const tools = TOOLS.filter((t) => t.group === g.id), cur = last[g.id], on = toolOf(draw.tool).group === g.id && (g.id !== 'cursor' || draw.tool === 'cursor');
      return <div key={g.id} className="tr-group">
        <button className={`tr-btn ${on ? 'on' : ''}`} onClick={() => choose(cur)} title={tip(cur)} aria-label={toolOf(cur).name} aria-pressed={on}><ToolIcon name={cur} /></button>
        {tools.length > 1 && <button className="tr-more" onClick={() => setOpen(open === g.id ? null : g.id)} aria-label={`More ${g.name.toLowerCase()} tools`} aria-expanded={open === g.id}>›</button>}
        {open === g.id && <div className="tr-fly" role="menu" aria-label={g.name}><b>{g.name}</b>{tools.map((t) => <button key={t.id} role="menuitem" className={draw.tool === t.id ? 'on' : ''} onClick={() => { setLast((l) => ({ ...l, [g.id]: t.id })); choose(t.id); }}><ToolIcon name={t.id} /><span>{t.name}</span>{t.key && <kbd>Alt+{t.key.toUpperCase()}</kbd>}</button>)}</div>}
      </div>; })}
    <i className="tr-sep" />
    <button className={`tr-btn ${draw.magnet ? 'on' : ''}`} onClick={() => draw.setMagnet(!draw.magnet)} title="Magnet: snap points to the candle's open, high, low or close" aria-label="Magnet" aria-pressed={draw.magnet}><ToolIcon name="magnet" /></button>
    <button className={`tr-btn ${draw.keep ? 'on' : ''}`} onClick={() => draw.setKeep(!draw.keep)} title="Keep drawing: the tool stays chosen after each drawing" aria-label="Keep drawing" aria-pressed={draw.keep}><ToolIcon name="keep" /></button>
    <button className={`tr-btn ${draw.hidden ? 'on' : ''}`} onClick={() => draw.setHidden(!draw.hidden)} title={draw.hidden ? 'Show my drawings' : 'Hide my drawings'} aria-label={draw.hidden ? 'Show my drawings' : 'Hide my drawings'} aria-pressed={draw.hidden}><ToolIcon name={draw.hidden ? 'eyeoff' : 'eye'} /></button>
    <button className="tr-btn" onClick={draw.undo} disabled={!draw.canUndo} title="Undo · Ctrl+Z" aria-label="Undo"><ToolIcon name="undo" /></button>
    <button className="tr-btn" onClick={draw.redo} disabled={!draw.canRedo} title="Redo · Ctrl+Y" aria-label="Redo"><ToolIcon name="redo" /></button>
    <button className="tr-btn" onClick={() => { if (draw.items.length && window.confirm(`Remove all ${draw.items.length} drawing${draw.items.length > 1 ? 's' : ''} on this market? (Undo brings them back.)`)) draw.clear(); }} disabled={!draw.items.length} title="Remove all my drawings" aria-label="Remove all drawings"><ToolIcon name="trash" /></button>
    <span className="tr-grow" />
    <button className={`tr-btn ${full ? 'on' : ''}`} onClick={onFull} title={full ? 'Show the side panel' : 'Full width chart'} aria-label={full ? 'Show the side panel' : 'Full width chart'} aria-pressed={full}><ToolIcon name={full ? 'exitfull' : 'full'} /></button>
  </div>;
}
