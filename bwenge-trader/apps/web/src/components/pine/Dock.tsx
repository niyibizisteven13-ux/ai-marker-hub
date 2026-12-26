import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { clampDock, dock, useDock, type DockTab } from '../../lib/dock.js';
import { ToolIcon } from '../chart/ToolIcon.js';

export const DOCK_TABS: Array<[DockTab, string]> = [['pine', 'Pine editor'], ['tester', 'Strategy tester']];
/** The panel under the chart. On a phone it covers the screen. */
export function Dock({ phone, children }: { phone: boolean; children: (tab: DockTab) => ReactNode }) {
  const { tab, h } = useDock(), box = useRef<HTMLElement>(null), [big, setBig] = useState(false); if (!tab) return null;
  const room = () => box.current?.parentElement?.clientHeight ?? window.innerHeight, height = clampDock(h, typeof window === 'undefined' ? 900 : window.innerHeight - 120);
  const drag = (e: PointerEvent<HTMLDivElement>) => { e.preventDefault(); const el = e.currentTarget, from = e.clientY, start = box.current!.clientHeight; el.setPointerCapture(e.pointerId); document.body.classList.add('dragging'); const move = (m: globalThis.PointerEvent) => dock.size(clampDock(start + from - m.clientY, room())), up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); document.body.classList.remove('dragging'); }; el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); };
  const nudge = (e: KeyboardEvent) => { const d = e.key === 'ArrowUp' ? 24 : e.key === 'ArrowDown' ? -24 : 0; if (d) { e.preventDefault(); dock.size(clampDock(height + d, room())); } };
  return <section ref={box} className={`dock${phone ? ' over' : big ? ' big' : ''}`} style={phone ? undefined : { height: big ? undefined : height }} aria-label={DOCK_TABS.find(([k]) => k === tab)![1]}>
    {!phone && !big && <div className="dock-grip" role="separator" tabIndex={0} aria-orientation="horizontal" aria-label="Resize" onPointerDown={drag} onKeyDown={nudge} onDoubleClick={() => dock.size(340)} />}
    <div className="dock-top">{phone && <div className="dtabs" role="tablist" aria-label="Tools">{DOCK_TABS.map(([k, t]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => dock.open(k)}>{t}</button>)}</div>}{!phone && <button className="iconbtn" onClick={() => setBig(!big)} aria-label={big ? 'Smaller' : 'Full height'} title={big ? 'Smaller' : 'Full height'}><ToolIcon name={big ? 'exitfull' : 'full'} size={15} /></button>}<button className="iconbtn" onClick={dock.close} aria-label="Close panel under the chart" title="Close"><ToolIcon name="close" size={15} /></button></div>
    {children(tab)}
  </section>;
}
