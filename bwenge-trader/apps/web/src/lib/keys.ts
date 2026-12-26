import { useEffect, useRef, useState } from 'react';
import type { Timeframe } from '@bwenge/engine';

const MINUTES: Record<number, Timeframe> = { 1: 'M1', 2: 'M2', 3: 'M3', 5: 'M5', 10: 'M10', 15: 'M15', 30: 'M30', 45: 'M45', 60: 'H1', 120: 'H2', 180: 'H3', 240: 'H4', 360: 'H6', 720: 'H12', 1440: 'D1', 10080: 'W1' };
/** What a person typed as a timeframe: 15, 4h, 1d, 1w. Null when there is no such chart. */
export function typedTf(text: string): Timeframe | null { const m = /^(\d{1,4})([mhdw]?)$/i.exec(text.trim()); if (!m) return null; return MINUTES[Number(m[1]) * ({ m: 1, h: 60, d: 1440, w: 10080 }[m[2]!.toLowerCase()] ?? 1)] ?? null; }

export const SHORTCUTS: Array<[keys: string[], what: string]> = [[['1', '5'], 'Type a timeframe: 15, 4h, 1d'], [['[', ']'], 'Previous, next market'], [['Ctrl', 'K'], 'Search markets'], [['/'], 'Indicators'], [['A'], 'Ask AI'], [['M'], 'Markets'], [['S'], 'Signal'], [['N'], 'News'], [['Alt', 'A'], 'New alert'], [['C'], 'Compare'], [['R'], 'Replay'], [['E'], 'Screener'], [['O'], 'Objects'], [['F'], 'Chart only'], [['?'], 'Shortcuts']];

/** The keyboard, for people who never leave the chart. Returns what is being typed as a timeframe. */
export function useKeys(o: { on: boolean; tfs: readonly string[]; tf: (t: Timeframe) => void; step: (by: 1 | -1) => void; open: Record<string, (() => void) | undefined>; help: () => void }): string {
  const [typed, setTyped] = useState(''), at = useRef(o), buf = useRef(''), timer = useRef<ReturnType<typeof setTimeout> | null>(null); at.current = o;
  useEffect(() => {
    const put = (t: string) => { buf.current = t; setTyped(t); if (timer.current) clearTimeout(timer.current); };
    const use = () => { const t = typedTf(buf.current); put(''); if (t && at.current.tfs.includes(t)) at.current.tf(t); };
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null; if (!at.current.on || e.ctrlKey || e.metaKey || e.altKey || el?.closest?.('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]')) return;
      const c = e.key;
      if (/^\d$/.test(c) || (buf.current && /^[mhdw]$/i.test(c))) { e.preventDefault(); put((buf.current + c).slice(-5)); timer.current = setTimeout(use, /\d/.test(c) ? 1100 : 250); return; }
      if (buf.current) { if (c === 'Enter') { e.preventDefault(); use(); } else if (c === 'Escape') put(''); else if (c === 'Backspace') { e.preventDefault(); put(buf.current.slice(0, -1)); if (buf.current) timer.current = setTimeout(use, 1100); } return; }
      if (c === '?') { e.preventDefault(); at.current.help(); } else if (c === '[' || c === ']') { e.preventDefault(); at.current.step(c === ']' ? 1 : -1); } else { const f = at.current.open[c.toLowerCase()]; if (f && c.length === 1) { e.preventDefault(); f(); } }
    };
    window.addEventListener('keydown', k); return () => { window.removeEventListener('keydown', k); if (timer.current) clearTimeout(timer.current); };
  }, []);
  return typed;
}
