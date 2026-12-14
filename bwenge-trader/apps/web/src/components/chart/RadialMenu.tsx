import { useEffect, useRef } from 'react';
import { toolOf, type DrawTool } from '../../lib/tools.js';
import { ToolIcon } from './ToolIcon.js';

/** The tools on the circle, clockwise from the top (MetaTrader 5 style). */
export const RING: DrawTool[] = ['trend', 'hline', 'fib', 'long', 'rect', 'text', 'vline', 'short', 'measure', 'ray'];
const R = 86;

/**
 * The circle of tools that opens where you press on the chart (long-press or right-click; a tap on a phone).
 * The tool you pick starts at that exact point. Esc, a click outside or the centre button closes it.
 */
export function RadialMenu({ x, y, price, bounds, onPick, onClose }: { x: number; y: number; price: string; bounds: { w: number; h: number }; onPick: (t: DrawTool) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // Kept fully on screen: the centre moves in from the edges.
  const cx = Math.min(Math.max(x, R + 30), bounds.w - R - 30), cy = Math.min(Math.max(y, R + 30), bounds.h - R - 30);
  useEffect(() => { ref.current?.querySelector<HTMLButtonElement>('button')?.focus(); const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }; window.addEventListener('keydown', k, true); return () => window.removeEventListener('keydown', k, true); }, [onClose]);
  return <div className="radial-scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) { e.stopPropagation(); onClose(); } }} onContextMenu={(e) => { e.preventDefault(); onClose(); }}>
    <div ref={ref} className="radial" style={{ left: cx, top: cy }} role="menu" aria-label="Drawing tools">
      <svg className="radial-ring" width={R * 2 + 60} height={R * 2 + 60} viewBox={`0 0 ${R * 2 + 60} ${R * 2 + 60}`} aria-hidden="true"><circle cx={R + 30} cy={R + 30} r={R} /></svg>
      {RING.map((t, i) => { const a = -Math.PI / 2 + (i / RING.length) * Math.PI * 2, def = toolOf(t); return <button key={t} role="menuitem" className={`radial-item t-${t}`} style={{ left: Math.cos(a) * R, top: Math.sin(a) * R }} onClick={() => onPick(t)} title={`${def.name}${def.key ? ` (Alt+${def.key.toUpperCase()})` : ''}`} aria-label={def.name}><ToolIcon name={t} size={20} /><span>{def.name.replace(' position', '').replace(' line', '').replace('Fib retracement', 'Fibonacci')}</span></button>; })}
      <button className="radial-center" onClick={onClose} aria-label="Close tools"><ToolIcon name="close" size={16} /><small>{price}</small></button>
    </div>
  </div>;
}
