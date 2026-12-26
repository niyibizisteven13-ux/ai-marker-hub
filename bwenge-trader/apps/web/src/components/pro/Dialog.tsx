import { useEffect, useRef, type ReactNode } from 'react';
import { ToolIcon } from '../chart/ToolIcon.js';

/** A panel over the page: Escape, the cross and a click outside close it, and the keyboard starts inside. */
export function Dialog({ title, side, wide, onClose, children, foot }: { title: string; side?: ReactNode; wide?: boolean; onClose: () => void; children: ReactNode; foot?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), close = useRef(onClose); close.current = onClose;
  useEffect(() => { const from = document.activeElement as HTMLElement | null, k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close.current(); } }; window.addEventListener('keydown', k, true); const el = ref.current; (el?.querySelector<HTMLElement>('[data-first]') ?? el)?.focus(); return () => { window.removeEventListener('keydown', k, true); from?.focus?.(); }; }, []);
  return <div className="stscrim" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div ref={ref} tabIndex={-1} className={`stdlg pro${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
      <header><b>{title}</b>{side}<button className="stx" onClick={onClose} aria-label="Close"><ToolIcon name="close" size={16} /></button></header>{children}{foot && <footer>{foot}</footer>}
    </div></div>;
}
