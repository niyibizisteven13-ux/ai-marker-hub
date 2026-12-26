export type Dock = 'right' | 'left' | 'bottom';
export interface Layout { dock: Dock; /** Panel width (side docks) or height (bottom dock), in pixels. */ size: number; open: boolean }
/** Width of the icon rail at the right edge. */
export const RAIL = 48;
export const DEFAULT_LAYOUT: Layout = { dock: 'right', size: 320, open: true };
const KEY = 'bwenge.layout.v1';

/** Keeps the panel usable: never thinner than 300 px (taller than 160 px) and never more than 60 % of the screen. */
export function clampSize(dock: Dock, size: number, viewW: number, viewH: number): number {
  const [lo, hi] = dock === 'bottom' ? [160, Math.max(160, viewH * 0.6)] : [300, Math.max(300, Math.min(760, viewW * 0.6))];
  return Math.round(Math.min(hi, Math.max(lo, Number.isFinite(size) ? size : DEFAULT_LAYOUT.size)));
}
/** Size the panel should have after the handle is dragged to a point, measured inside the main area. */
export function sizeFromPointer(dock: Dock, x: number, y: number, box: { left: number; right: number; bottom: number }): number {
  return dock === 'right' ? box.right - x : dock === 'left' ? x - box.left : box.bottom - y;
}
export function parseLayout(raw: unknown): Layout {
  let o: Record<string, unknown> = {}; try { o = typeof raw === 'string' ? JSON.parse(raw) : {}; } catch { /* use defaults */ }
  if (!o || typeof o !== 'object') o = {};
  const dock: Dock = o.dock === 'left' || o.dock === 'bottom' ? o.dock : 'right';
  const n = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  return { dock, size: n(o.size, dock === 'bottom' ? 280 : DEFAULT_LAYOUT.size), open: o.open !== false };
}
export const loadLayout = (s: Pick<Storage, 'getItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined): Layout => { try { return parseLayout(s?.getItem(KEY)); } catch { return DEFAULT_LAYOUT; } };
export const saveLayout = (l: Layout, s: Pick<Storage, 'setItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined) => { try { s?.setItem(KEY, JSON.stringify(l)); } catch { /* ignore */ } };
