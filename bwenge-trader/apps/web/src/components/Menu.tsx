import { useEffect, useRef, useState, type ReactNode } from 'react';

/** A small popover: closes on outside click or Esc. */
export function Menu({ label, trigger, children, align = 'right' }: { label: string; trigger: ReactNode; children: ReactNode; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false); const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!open) return; const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }, key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); }; document.addEventListener('mousedown', down); document.addEventListener('keydown', key); return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); }; }, [open]);
  return <div className="menu" ref={box}><button className={`iconbtn ${open ? 'on' : ''}`} aria-label={label} aria-expanded={open} title={label} onClick={() => setOpen(!open)}>{trigger}</button>{open && <div className={`menupanel ${align}`} role="menu" onClick={(e) => { if ((e.target as HTMLElement).closest('[data-close]')) setOpen(false); }}>{children}</div>}</div>;
}
