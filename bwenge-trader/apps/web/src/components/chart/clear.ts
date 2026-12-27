/** Words on the chart: no box behind them. A thin dark edge keeps them readable, and the candles stay in sight through and around them. */
export function clearText(g: CanvasRenderingContext2D, text: string, x: number, y: number, color: string) {
  g.save(); g.setLineDash([]); g.lineJoin = 'round'; g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.55)'; g.strokeText(text, x, y); g.globalAlpha = 0.86; g.fillStyle = color; g.fillText(text, x, y); g.restore();
}
/** A tint of an area goes under the candles; a solid mark stays on top. */
export const isTint = (fill: string | undefined) => { const a = /^rgba\([^)]*,\s*([\d.]+)\)$/.exec(fill ?? ''); return !!a && Number(a[1]) < 0.5; };
/** Dark ink was meant for a solid label; without the solid label it would vanish on black. */
export const inkOn = (ink: string) => { const h = /^#([0-9a-f]{6})/i.exec(ink)?.[1], c = h ? [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) : /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(ink)?.slice(1).map(Number); return c && c[0]! * 0.3 + c[1]! * 0.59 + c[2]! * 0.11 < 90 ? '#ffffff' : ink; };
