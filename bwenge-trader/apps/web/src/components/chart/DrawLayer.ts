import type { ISeriesPrimitive, SeriesAttachedParameter, Time } from 'lightweight-charts';
import { profile, profilePrims } from '../../lib/toolsMore.js';
import { handles, render, type Prim, type UserDrawing, type View } from '../../lib/tools.js';

export interface LayerState { items: UserDrawing[]; draft: UserDrawing | null; selectedId: string | null; hidden: boolean; /** Volume by price of what is in view. */ profile?: boolean }
const DASH: Record<string, number[]> = { solid: [], dashed: [6, 4], dotted: [1.5, 3] };

/** Paints the person's own drawings on top of the candles, with grab handles on the selected one. Geometry comes from lib/tools. */
export class DrawLayer implements ISeriesPrimitive<Time> {
  private param?: SeriesAttachedParameter<Time>;
  state: LayerState = { items: [], draft: null, selectedId: null, hidden: false };
  constructor(private view: () => View | null) {}
  attached(p: SeriesAttachedParameter<Time>) { this.param = p; }
  detached() { this.param = undefined; }
  updateAllViews() { /* computed at draw time */ }
  requestUpdate() { this.param?.requestUpdate(); }
  paneViews() { return [{ zOrder: () => 'top' as const, renderer: () => ({ draw: (target: any) => target.useMediaCoordinateSpace(({ context }: any) => this.paint(context as CanvasRenderingContext2D)) }) }]; }

  private paint(ctx: CanvasRenderingContext2D) {
    const v = this.view(); if (!v) return; const { items, draft, selectedId, hidden } = this.state;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, v.width, v.height); ctx.clip();
    if (this.state.profile && v.bars) { const p = profile(v.bars.filter((c) => { const x = v.toX(c.time); return x !== null && x >= 0 && x <= v.width; }), 40); if (p) for (const q of profilePrims(p, v, v.width - Math.min(180, v.width * 0.2), Math.min(180, v.width * 0.2), true, '#ffffff')) prim(ctx, q); }
    if (!hidden) for (const d of items) if (!d.hidden) for (const q of render(d, v, d.id === selectedId)) prim(ctx, q);
    if (draft) for (const q of render(draft, v, true)) prim(ctx, q);
    const sel = hidden ? null : items.find((d) => d.id === selectedId) ?? null;
    for (const d of [sel, draft]) if (d) for (const h of handles(d, v)) { ctx.beginPath(); ctx.arc(h.x, h.y, 5, 0, Math.PI * 2); ctx.fillStyle = '#000000'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = d.locked ? '#94a3b8' : d.style.color; ctx.setLineDash([]); ctx.stroke(); }
    ctx.restore();
  }
}

function prim(ctx: CanvasRenderingContext2D, q: Prim) {
  if (q.k === 'seg') { ctx.strokeStyle = q.color; ctx.lineWidth = q.width; ctx.setLineDash(DASH[q.dash] ?? []); ctx.beginPath(); ctx.moveTo(q.x1, q.y1); ctx.lineTo(q.x2, q.y2); ctx.stroke(); return; }
  if (q.k === 'rect') { ctx.fillStyle = q.fill; ctx.fillRect(q.x1, q.y1, q.x2 - q.x1, q.y2 - q.y1); if (q.stroke) { ctx.strokeStyle = q.stroke; ctx.lineWidth = q.width ?? 1; ctx.setLineDash(DASH[q.dash ?? 'solid'] ?? []); ctx.strokeRect(q.x1 + 0.5, q.y1 + 0.5, q.x2 - q.x1 - 1, q.y2 - q.y1 - 1); } return; }
  if (q.k === 'poly' || q.k === 'oval') {
    ctx.beginPath(); if (q.k === 'oval') ctx.ellipse(q.cx, q.cy, q.rx, q.ry, 0, 0, Math.PI * 2); else { q.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); if (q.close) ctx.closePath(); }
    if (q.fill) { ctx.fillStyle = q.fill; ctx.fill(); } if (q.stroke) { ctx.strokeStyle = q.stroke; ctx.lineWidth = q.width ?? 1; ctx.lineJoin = ctx.lineCap = 'round'; ctx.setLineDash(DASH[q.dash ?? 'solid'] ?? []); ctx.stroke(); ctx.lineJoin = 'miter'; ctx.lineCap = 'butt'; } return;
  }
  if (q.k === 'head') { const a = q.angle, s = q.size; ctx.fillStyle = q.color; ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(q.x - s * Math.cos(a - 0.45), q.y - s * Math.sin(a - 0.45)); ctx.lineTo(q.x - s * Math.cos(a + 0.45), q.y - s * Math.sin(a + 0.45)); ctx.closePath(); ctx.fill(); return; }
  const size = q.size ?? 11; ctx.font = `${q.bold ? 700 : 500} ${size}px ui-sans-serif, system-ui, sans-serif`; ctx.textAlign = q.align ?? 'left'; ctx.textBaseline = 'alphabetic'; ctx.setLineDash([]);
  if (q.bg) { const w = ctx.measureText(q.text).width + 10, x = q.align === 'center' ? q.x - w / 2 : q.align === 'right' ? q.x - w + 5 : q.x - 5, y = q.y - size - 3; ctx.fillStyle = q.bg; roundRect(ctx, x, y, w, size + 8, 4); ctx.fill(); }
  ctx.fillStyle = q.color; ctx.fillText(q.text, q.x, q.y);
}
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
