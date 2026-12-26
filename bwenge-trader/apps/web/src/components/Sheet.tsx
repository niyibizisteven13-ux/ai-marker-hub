import { useEffect, useRef, useState, type PointerEvent as RP, type ReactNode } from 'react';
import { Icon } from '@bwenge/ui';

export type Detent = 'half' | 'full';
/** A page that rides over the chart. It rests at half or full height; drag it by its top, throw it down to close. */
export function Sheet({ title, detent, onDetent, onClose, children }: { title: string; detent: Detent; onDetent: (d: Detent) => void; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLElement>(null), from = useRef<{ y: number; h: number; t: number } | null>(null), [pull, setPull] = useState<number | null>(null), [keys, setKeys] = useState(0);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  // Safari lays its keyboard over the page: lift the sheet by what it covers.
  useEffect(() => { const v = window.visualViewport; if (!v) return; const f = () => setKeys(v.scale > 1.01 ? 0 : Math.max(0, Math.round(window.innerHeight - v.height - v.offsetTop))); f(); v.addEventListener('resize', f); v.addEventListener('scroll', f); return () => { v.removeEventListener('resize', f); v.removeEventListener('scroll', f); }; }, []);
  const down = (e: RP<HTMLElement>) => { if ((e.target as HTMLElement).closest('button')) return; e.currentTarget.setPointerCapture(e.pointerId); from.current = { y: e.clientY, h: box.current!.offsetHeight, t: Date.now() }; };
  const move = (e: RP<HTMLElement>) => { const f = from.current; if (f) setPull(Math.max(80, Math.min(window.innerHeight - 12, f.h + f.y - e.clientY))); };
  const up = (e: RP<HTMLElement>) => {
    const f = from.current; from.current = null; setPull(null); if (!f) return; const dy = e.clientY - f.y, fast = Math.abs(dy) / Math.max(1, Date.now() - f.t) > 0.5;
    if (Math.abs(dy) < 8) return onDetent(detent === 'half' ? 'full' : 'half'); // a tap on the handle
    if (dy < 0) { if (fast || dy < -60) onDetent('full'); return; }
    if (detent === 'half' ? fast || dy > 90 : dy > window.innerHeight * 0.5) onClose(); else if (fast || dy > 90) onDetent('half');
  };
  return (
    <section ref={box} className={`sheet-ph ${detent}${pull !== null ? ' pulling' : ''}`} style={{ ...(pull !== null ? { height: pull } : {}), ...(keys ? { bottom: keys, maxHeight: `calc(100dvh - ${keys + 12}px)` } : {}) }} role="dialog" aria-label={title}>
      <header onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { from.current = null; setPull(null); }}><i aria-hidden /><b>{title}</b><button onClick={onClose} aria-label="Close"><Icon name="x" size={16} /></button></header>
      <div className="sheet-body">{children}</div>
    </section>
  );
}
