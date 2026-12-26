import { useEffect, useRef, type ReactNode } from 'react';
import { toolOf, type DrawTool } from '../../lib/tools.js';
import { ToolIcon } from './ToolIcon.js';

/** The tools on the circle, clockwise from the top. */
const RING: DrawTool[] = ['trend', 'hline', 'fib', 'long', 'rect', 'text', 'vline', 'short', 'measure', 'ray'];
/** On the phone the circle also holds the chart's own tools, so there it draws only with the everyday ones; the rest are under More. */
const SHORT: DrawTool[] = ['trend', 'hline', 'fib', 'long', 'short', 'rect', 'text'];
/** One of the chart's own tools. `run` gets the price that was pressed. */
export interface RingTool { icon: ReactNode; label: string; run: (price: number) => void; on?: boolean }

/**
 * The circle of tools that opens where you press on the chart (long-press or right-click; a tap on a phone).
 * The drawing you pick starts at that exact point. Esc, a click outside or the centre button closes it.
 */
export function RadialMenu({ x, y, price, digits, bounds, tools, onPick, onClose }: { x: number; y: number; price: number; digits: number; bounds: { w: number; h: number }; tools?: RingTool[]; onPick: (t: DrawTool) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null), draws = tools?.length ? SHORT : RING, n = draws.length + (tools?.length ?? 0);
  // Room for every name; smaller only when the chart is, and kept fully on screen: the centre moves in from the edges.
  const R = n > 10 ? 112 : 86, full = R + 30, k = Math.min(1, Math.min(bounds.w, bounds.h) / (full * 2)), edge = full * k;
  const cx = Math.min(Math.max(x, edge), bounds.w - edge), cy = Math.min(Math.max(y, edge), bounds.h - edge);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }; window.addEventListener('keydown', key, true); return () => window.removeEventListener('keydown', key, true); }, [onClose]);
  const at = (i: number) => { const a = -Math.PI / 2 + (i / n) * Math.PI * 2; return { left: Math.cos(a) * R, top: Math.sin(a) * R }; };
  return <div className="radial-scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) { e.stopPropagation(); onClose(); } }} onContextMenu={(e) => { e.preventDefault(); onClose(); }}>
    <div ref={ref} tabIndex={-1} className="radial" style={{ left: cx, top: cy, scale: String(k) }} role="menu" aria-label="Chart tools">
      <svg className="radial-ring" style={{ left: -full, top: -full }} width={full * 2} height={full * 2} viewBox={`0 0 ${full * 2} ${full * 2}`} aria-hidden="true"><circle cx={full} cy={full} r={R} /></svg>
      {draws.map((t, i) => { const def = toolOf(t); return <button key={t} role="menuitem" className={`radial-item t-${t}`} style={at(i)} onClick={() => onPick(t)} title={`${def.name}${def.key ? ` (Alt+${def.key.toUpperCase()})` : ''}`} aria-label={def.name}><ToolIcon name={t} size={20} /><span>{def.name.replace(' position', '').replace(' line', '').replace('Fib retracement', 'Fibonacci')}</span></button>; })}
      {tools?.map((t, i) => <button key={t.label} role="menuitem" className={`radial-item${t.on ? ' on' : ''}`} style={at(draws.length + i)} onClick={() => { onClose(); t.run(price); }}>{t.icon}<span>{t.label}</span></button>)}
      <button className="radial-center" onClick={onClose} aria-label="Close tools"><ToolIcon name="close" size={16} /><small>{price.toFixed(digits)}</small></button>
    </div>
  </div>;
}
