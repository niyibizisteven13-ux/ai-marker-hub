import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addTo, clearBook, DEFAULT_STYLE, emptyBook, parseDrawings, redo as redoBook, removeFrom, replaceIn, undo as undoBook, type Book, type DStyle, type ToolId, type UserDrawing } from './tools.js';

const KEY = (symbol: string) => `bwenge.draw.v1.${symbol}`;
const PREFS = 'bwenge.draw.prefs';
const load = (symbol: string) => { try { return parseDrawings(JSON.parse(localStorage.getItem(KEY(symbol)) ?? '[]')); } catch { return []; } };
const loadPrefs = (): { magnet: boolean; keep: boolean; style: DStyle } => { try { const j = JSON.parse(localStorage.getItem(PREFS) ?? '{}'); return { magnet: j.magnet !== false, keep: j.keep === true, style: { ...DEFAULT_STYLE, ...(j.style ?? {}) } }; } catch { return { magnet: true, keep: false, style: DEFAULT_STYLE }; } };

/**
 * The person's drawings for one market (kept in this browser, per market, across timeframes), the chosen tool, the selection,
 * and undo/redo. The chart and the toolbars share this one controller; nothing else changes drawings.
 */
export function useUserDrawings(symbol: string) {
  const [book, setBook] = useState<Book>(() => emptyBook(load(symbol)));
  const [tool, setToolState] = useState<ToolId>('cursor'), [selected, setSelected] = useState<string | null>(null), [hidden, setHidden] = useState(false);
  const [prefs, setPrefs] = useState(loadPrefs);
  const first = useRef(true);
  useEffect(() => { setBook(emptyBook(load(symbol))); setSelected(null); setToolState('cursor'); first.current = true; }, [symbol]);
  useEffect(() => { if (first.current) { first.current = false; return; } try { localStorage.setItem(KEY(symbol), JSON.stringify(book.items)); } catch { /* storage full: kept for this visit */ } }, [book.items]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch { /* ignore */ } }, [prefs]);

  const setTool = useCallback((t: ToolId) => { setToolState(t); if (t !== 'cursor') setSelected(null); }, []);
  /** A finished drawing: added, selected, and the cursor comes back unless "keep drawing" is on. */
  const add = useCallback((d: UserDrawing) => { setBook((b) => addTo(b, d)); setSelected(d.id); setToolState((t) => (prefs.keep ? t : 'cursor')); }, [prefs.keep]);
  const update = useCallback((d: UserDrawing) => setBook((b) => replaceIn(b, d)), []);
  const remove = useCallback((id: string) => { setBook((b) => removeFrom(b, id)); setSelected((s) => (s === id ? null : s)); }, []);
  const clear = useCallback(() => { setBook((b) => clearBook(b)); setSelected(null); }, []);
  const undo = useCallback(() => setBook((b) => undoBook(b)), []), redo = useCallback(() => setBook((b) => redoBook(b)), []);
  const style = useCallback((patch: Partial<DStyle>) => { setPrefs((p) => ({ ...p, style: { ...p.style, ...patch } })); setBook((b) => { const id = selectedRef.current; const d = id ? b.items.find((x) => x.id === id) : undefined; return d ? replaceIn(b, { ...d, style: { ...d.style, ...patch } }) : b; }); }, []);
  const selectedRef = useRef(selected); selectedRef.current = selected;
  const sel = book.items.find((x) => x.id === selected) ?? null;

  return useMemo(() => ({
    symbol, items: book.items, tool, setTool, selected: sel, select: setSelected, hidden, setHidden, add, update, remove, clear, undo, redo,
    canUndo: book.past.length > 0, canRedo: book.future.length > 0, magnet: prefs.magnet, setMagnet: (on: boolean) => setPrefs((p) => ({ ...p, magnet: on })),
    keep: prefs.keep, setKeep: (on: boolean) => setPrefs((p) => ({ ...p, keep: on })), style: prefs.style, setStyle: style,
  }), [symbol, book, tool, setTool, sel, hidden, add, update, remove, clear, undo, redo, prefs, style]);
}
export type DrawCtl = ReturnType<typeof useUserDrawings>;
