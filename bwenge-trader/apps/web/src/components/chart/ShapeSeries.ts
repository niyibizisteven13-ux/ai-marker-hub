import { customSeriesDefaultOptions, type CustomData, type CustomSeriesOptions, type CustomSeriesPricePlotValues, type ICustomSeriesPaneRenderer, type ICustomSeriesPaneView, type PaneRendererCustomData, type PriceToCoordinateConverter, type Time } from 'lightweight-charts';
import type { Brick } from '../../lib/bricks.js';

export type Shape = 'kagi' | 'pnf' | 'volcandles' | 'hlcarea';
type Row = CustomData<Time> & Omit<Brick, 'time'>;
/** The chart types the library does not have. */
export class ShapeSeries implements ICustomSeriesPaneView<Time, Row, CustomSeriesOptions> {
  private data: PaneRendererCustomData<Time, Row> | null = null;
  constructor(private shape: Shape, private up: string, private down: string) {}
  priceValueBuilder(r: Row): CustomSeriesPricePlotValues { return [r.low, r.high, r.close]; }
  isWhitespace(r: Row | CustomData<Time>): r is never { return (r as Row).close === undefined; }
  defaultOptions() { return customSeriesDefaultOptions; }
  update(d: PaneRendererCustomData<Time, Row>) { this.data = d; }
  renderer(): ICustomSeriesPaneRenderer { return { draw: (target, y) => target.useMediaCoordinateSpace(({ context }) => this.paint(context, y)) }; }
  private paint(ctx: CanvasRenderingContext2D, y: PriceToCoordinateConverter) {
    const d = this.data, r = d?.visibleRange; if (!d || !r) return; const w = d.barSpacing, at = (p: number) => y(p) ?? 0, bars = d.bars.slice(Math.max(0, r.from - 1), r.to + 1); ctx.save(); ctx.lineJoin = 'round';
    if (this.shape === 'hlcarea') {
      if (bars.length > 1) { const path = (k: 'high' | 'low' | 'close', back = false) => (back ? [...bars].reverse() : bars).forEach((b, i) => (i || back ? ctx.lineTo(b.x, at(b.originalData[k])) : ctx.moveTo(b.x, at(b.originalData[k])))); ctx.beginPath(); path('high'); path('close', true); ctx.closePath(); ctx.fillStyle = 'rgba(62,207,142,.16)'; ctx.fill(); ctx.beginPath(); path('close'); path('low', true); ctx.closePath(); ctx.fillStyle = 'rgba(255,107,107,.16)'; ctx.fill(); ctx.beginPath(); path('close'); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke(); }
      ctx.restore(); return;
    }
    const big = this.shape === 'volcandles' ? Math.max(1, ...bars.map((b) => b.originalData.volume ?? 0)) : 1;
    bars.forEach((b, i) => {
      const o = b.originalData, up = o.close >= o.open; ctx.fillStyle = ctx.strokeStyle = up ? this.up : this.down;
      if (this.shape === 'volcandles') { const k = Math.max(1, w * 0.95 * Math.sqrt((o.volume ?? 0) / big)), a = at(Math.max(o.open, o.close)), h = Math.max(1, at(Math.min(o.open, o.close)) - a); ctx.fillRect(b.x - 0.5, at(o.high), 1, at(o.low) - at(o.high)); ctx.fillRect(b.x - k / 2, a, k, h); return; }
      if (this.shape === 'pnf') { const box = o.box ?? 1, n = Math.round((o.high - o.low) / box), h = Math.abs(at(0) - at(box)), s = Math.max(1, Math.min(w, h) * 0.36); ctx.lineWidth = Math.min(1.8, Math.max(0.8, s / 4)); if (h < 3) { ctx.fillRect(b.x - w * 0.3, at(o.high), w * 0.6, at(o.low) - at(o.high)); return; } ctx.beginPath(); for (let j = 0; j < n; j++) { const cy = at(o.low + box * (j + 0.5)); if (up) { ctx.moveTo(b.x - s, cy - s); ctx.lineTo(b.x + s, cy + s); ctx.moveTo(b.x + s, cy - s); ctx.lineTo(b.x - s, cy + s); } else { ctx.moveTo(b.x + s, cy); ctx.arc(b.x, cy, s, 0, Math.PI * 2); } } ctx.stroke(); return; }
      const ln = (y1: number, y2: number, thick: boolean, x2 = b.x) => { ctx.lineWidth = thick ? 3 : 1; ctx.strokeStyle = thick ? this.up : this.down; ctx.beginPath(); ctx.moveTo(b.x, y1); ctx.lineTo(x2, y2); ctx.stroke(); }; const thick = !!o.thick, end = o.flip === undefined ? thick : !thick, a = at(o.open), z = at(o.close);
      if (o.flip === undefined) ln(a, z, thick); else { ln(a, at(o.flip), thick); ln(at(o.flip), z, end); } if (bars[i + 1]) ln(z, z, end, bars[i + 1]!.x);
    });
    ctx.restore();
  }
}
