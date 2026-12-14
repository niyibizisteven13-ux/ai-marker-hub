import type { ReactElement } from 'react';
import type { ToolId } from '../../lib/tools.js';

/** Small line icons for the drawing tools (24×24, drawn with the current colour). */
const P: Record<ToolId | 'magnet' | 'eye' | 'eyeoff' | 'trash' | 'undo' | 'redo' | 'lock' | 'unlock' | 'clone' | 'full' | 'exitfull' | 'keep' | 'close' | 'edit' | 'gear' | 'fx' | 'search', ReactElement> = {
  cursor: <path d="M6 3l12 9-5.5 1.2L15 19l-2.4 1-2.4-5.6L6 18z" />,
  trend: <><path d="M5 19L19 5" /><circle cx="5" cy="19" r="2" /><circle cx="19" cy="5" r="2" /></>,
  ray: <><path d="M5 19L21 3" /><circle cx="5" cy="19" r="2" /><circle cx="12" cy="12" r="2" /></>,
  extended: <><path d="M2 22L22 2" /><circle cx="8" cy="16" r="2" /><circle cx="16" cy="8" r="2" /></>,
  hline: <><path d="M2 12h20" /><circle cx="12" cy="12" r="2" /></>,
  hray: <><path d="M6 12h16" /><circle cx="6" cy="12" r="2" /></>,
  vline: <><path d="M12 2v20" /><circle cx="12" cy="12" r="2" /></>,
  channel: <><path d="M3 15L15 3M9 21L21 9" /><path d="M6 18L18 6" strokeDasharray="2 2" /></>,
  fib: <><path d="M3 4h18M3 9h18M3 13h18M3 17h18M3 21h18" /><path d="M5 21L19 4" strokeDasharray="2 2" /></>,
  fibext: <><path d="M3 3h18M3 8h18M3 12h18M3 21h18" /><path d="M5 21L12 12 19 15" /></>,
  rect: <rect x="4" y="6" width="16" height="12" rx="1" />,
  arrow: <><path d="M5 19L18 6" /><path d="M10 6h8v8" /></>,
  long: <><rect x="4" y="4" width="16" height="9" rx="1" /><rect x="4" y="13" width="16" height="6" rx="1" opacity=".55" /><path d="M8 10l4-3 4 3" /></>,
  short: <><rect x="4" y="5" width="16" height="6" rx="1" opacity=".55" /><rect x="4" y="11" width="16" height="9" rx="1" /><path d="M8 14l4 3 4-3" /></>,
  measure: <><path d="M4 20L20 4" /><path d="M7 20l-3 0 0-3M17 4h3v3" /><path d="M9 15l2 2M12 12l2 2M15 9l2 2" /></>,
  text: <><path d="M5 5h14M12 5v14M9 19h6" /></>,
  magnet: <path d="M6 4v8a6 6 0 0012 0V4h-4v8a2 2 0 01-4 0V4zM6 8h4M14 8h4" />,
  eye: <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  eyeoff: <><path d="M3 3l18 18M10.6 5.1A10 10 0 0112 5c6 0 10 7 10 7a17 17 0 01-3.2 3.9M6.6 6.6C3.8 8.4 2 12 2 12s4 7 10 7a9.8 9.8 0 005.4-1.6" /></>,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />,
  undo: <path d="M9 7L4 12l5 5M4 12h11a5 5 0 010 10h-3" />,
  redo: <path d="M15 7l5 5-5 5M20 12H9a5 5 0 000 10h3" />,
  lock: <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 018 0v4" /></>,
  unlock: <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 017.5-2" /></>,
  clone: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3" /></>,
  full: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  exitfull: <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />,
  keep: <><path d="M12 2l3 7h7l-5.5 4.5L18.5 21 12 16.5 5.5 21l2-7.5L2 9h7z" /></>,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  edit: <path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" />,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" /></>,
  fx: <><path d="M3 17c3 0 4-10 7-10M5 11h5" /><path d="M13 9l7 8M20 9l-7 8" /></>,
  search: <><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></>,
};
export type ToolIconName = keyof typeof P;
export function ToolIcon({ name, size = 18 }: { name: ToolIconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[name]}</svg>;
}
