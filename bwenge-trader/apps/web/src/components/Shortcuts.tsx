import { useEffect, useRef } from 'react';
import { Icon } from '@bwenge/ui';
import { SHORTCUTS, typedTf } from '../lib/keys.js';
import { TF_LABEL } from '../lib/tfLabel.js';

export function ShortcutHelp({ onClose }: { onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => { const back = document.activeElement as HTMLElement | null; close.current?.focus(); const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => { window.removeEventListener('keydown', k); back?.focus?.(); }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="ss-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><div className="keys" role="dialog" aria-modal="true" aria-label="Shortcuts"><header><b>Shortcuts</b><button ref={close} className="iconbtn" onClick={onClose} aria-label="Close"><Icon name="x" size={18} /></button></header><dl>{SHORTCUTS.map(([k, what]) => <div key={what}><dt>{what}</dt><dd>{k.map((x) => <kbd key={x}>{x}</kbd>)}</dd></div>)}</dl></div></div>;
}
/** The timeframe being typed, large, in the middle of the chart. */
export function TypedTf({ text }: { text: string }) { if (!text) return null; const t = typedTf(text); return <div className="typed" role="status"><b>{text}</b><span>{t ? TF_LABEL[t] : 'No such chart'}</span></div>; }
