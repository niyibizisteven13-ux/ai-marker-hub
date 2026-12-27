/* eslint-disable @typescript-eslint/no-explicit-any */
import { clearText, inkOn } from './clear.js';
import type { ISeriesPrimitive, Logical, SeriesAttachedParameter, Time, UTCTimestamp } from 'lightweight-charts';
import type { Candle, PineEdge, PineMark, PineOut } from '@bwenge/engine';

const FONT = "'Geist Variable', ui-sans-serif, sans-serif", SIZE = [11, 9, 10, 12, 15, 20], MARK = [5, 3, 4, 6, 8, 11];
/** Black or white, whichever reads on this colour. */
const on = (c: string) => { const n = parseInt(c.slice(1, 7), 16), l = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255); return l > 140 ? '#000' : '#fff'; };
const dash = (s: string) => (s === 'dashed' ? [6, 4] : s === 'dotted' ? [2, 3] : []);

/** Everything a script draws that is not a line series: fills, backgrounds, shapes, lines, boxes, labels and the entries of a strategy. */
export class PineLayer implements ISeriesPrimitive<Time> {
  private p?: SeriesAttachedParameter<Time>; private d: { out: PineOut; c: Candle[]; first: number; barMs: number; overlay: boolean } | null = null;
  attached(p: SeriesAttachedParameter<Time>) { this.p = p; } detached() { this.p = undefined; } updateAllViews() { /* worked out while painting */ }
  set(out: PineOut, c: Candle[], barMs: number, overlay: boolean) { this.d = { out, c, first: c[0]?.time ?? 0, barMs, overlay }; this.p?.requestUpdate(); }
  paneViews() { return (['bottom', 'top'] as const).map((z) => ({ zOrder: () => z, renderer: () => ({ draw: (t: any) => t.useMediaCoordinateSpace(({ context, mediaSize }: any) => { context.save(); try { this.paint(context, mediaSize.width, mediaSize.height, z); } finally { context.restore(); } }) }) })); }

  private paint(g: CanvasRenderingContext2D, w: number, h: number, z: 'bottom' | 'top') {
    const p = this.p, d = this.d; if (!p || !d || !d.c.length) return; const { out, c, barMs } = d, ts = p.chart.timeScale(), n = c.length, bar = ts.options().barSpacing, r = ts.getVisibleLogicalRange(); if (!r) return;
    // Where the script's first candle is on the chart now: older candles may have been loaded since it ran.
    const x0 = ts.timeToCoordinate((d.first / 1000) as UTCTimestamp), base = x0 === null ? null : ts.coordinateToLogical(x0); if (base === null) return;
    const X = (i: number) => ts.logicalToCoordinate((base + i) as Logical) ?? NaN, Y = (v: number) => (Number.isNaN(v) ? NaN : p.series.priceToCoordinate(v) ?? NaN);
    const at = (t: number) => { if (t >= c[n - 1]!.time) return n - 1 + (t - c[n - 1]!.time) / barMs; if (t <= c[0]!.time) return (t - c[0]!.time) / barMs; let a = 0, b = n - 1; while (a < b) { const m = (a + b + 1) >> 1; if (c[m]!.time <= t) a = m; else b = m - 1; } return a; }, XX = (v: number, time: boolean) => X(time ? at(v) : v);
    const from = Math.max(0, Math.floor(r.from - base) - 1), to = Math.min(n + 500, Math.ceil(r.to - base) + 1);
    if (z === 'bottom') {
      if (out.bg) this.runs(out.bg, from, Math.min(to, out.bg.length - 1), (col, a, b) => { g.fillStyle = col; g.fillRect(X(a) - bar / 2, 0, (b - a + 1) * bar, h); });
      const edge = (e: PineEdge) => ('level' in e ? () => e.level : ((v) => (i: number) => v?.[i] ?? NaN)(out.plots[e.plot]?.values));
      for (const f of out.fills) { const a = edge(f.a), b = edge(f.b), cs = f.colors; if (!cs) continue; let k = from; while (k < to) { const col = cs[k]; if (!col || Number.isNaN(a(k)) || Number.isNaN(b(k))) { k++; continue; } let e = k; while (e < to && cs[e] === col && !Number.isNaN(a(e + 1)) && !Number.isNaN(b(e + 1))) e++; if (e > k) { g.beginPath(); for (let i = k; i <= e; i++) { const x = X(i), y = Y(a(i)); if (i === k) g.moveTo(x, y); else g.lineTo(x, y); } for (let i = e; i >= k; i--) g.lineTo(X(i), Y(b(i))); g.closePath(); g.fillStyle = col; g.fill(); } k = Math.max(e, k + 1); } }
      for (const a of out.areas) { if (a.points.length < 2) continue; g.beginPath(); a.points.forEach(([t, v], i) => { const x = XX(t, a.time), y = Y(v); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); if (a.closed) g.closePath(); if (a.fill) { g.fillStyle = a.fill; g.fill(); } if (a.line && a.width) { g.strokeStyle = a.line; g.lineWidth = a.width; g.setLineDash([]); g.stroke(); } }
      for (const b of out.boxes) { let l = XX(b.x1, b.time), e = XX(b.x2, b.time); if (l > e) [l, e] = [e, l]; if (b.extend === 'right' || b.extend === 'both') e = w + 4; if (b.extend === 'left' || b.extend === 'both') l = -4; const y1 = Y(b.y1), y2 = Y(b.y2); if (![l, e, y1, y2].every(Number.isFinite) || e < 0 || l > w) continue; const t = Math.min(y1, y2), hh = Math.abs(y2 - y1); if (b.bg) { g.fillStyle = b.bg; g.fillRect(l, t, e - l, hh); } if (b.border && b.width) { g.strokeStyle = b.border; g.lineWidth = b.width; g.setLineDash(dash(b.style)); g.strokeRect(l, t, e - l, hh); } if (b.text) { g.fillStyle = b.textColor || '#fff'; g.font = `11px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(b.text, (l + e) / 2, t + hh / 2, Math.max(10, e - l - 4)); } }
      return;
    }
    for (const l of out.lines) { let x1 = XX(l.x1, l.time), y1 = Y(l.y1), x2 = XX(l.x2, l.time), y2 = Y(l.y2); if (![x1, y1, x2, y2].every(Number.isFinite) || !l.color) continue; if (l.extend !== 'none') { const m = x2 === x1 ? 0 : (y2 - y1) / (x2 - x1), first = x1 <= x2, L = l.extend !== 'right', R = l.extend !== 'left'; const a = first ? [x1, y1] : [x2, y2], b = first ? [x2, y2] : [x1, y1]; if (R) { b[1] = b[1]! + m * (w + 10 - b[0]!); b[0] = w + 10; } if (L) { a[1] = a[1]! + m * (-10 - a[0]!); a[0] = -10; } [x1, y1] = a as [number, number]; [x2, y2] = b as [number, number]; } if (Math.max(x1, x2) < 0 || Math.min(x1, x2) > w) continue; g.strokeStyle = l.color; g.lineWidth = l.width; g.setLineDash(dash(l.style)); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); if (l.style.startsWith('arrow')) { const right = l.style !== 'arrow_left', left = l.style !== 'arrow_right'; if (right) this.head(g, x1, y1, x2, y2, l.color); if (left) this.head(g, x2, y2, x1, y1, l.color); } }
    g.setLineDash([]); const pad = new Map<string, number>(), lift = (i: number, up: boolean, by: number) => { const k = `${i}${up}`, v = pad.get(k) ?? 6; pad.set(k, v + by); return v; };
    const near = (i: number, up: boolean) => { const k = c[Math.min(n - 1, Math.max(0, i))]!; const v = d.overlay ? (up ? k.high : k.low) : out.plots.find((q) => !q.hidden)?.values[i] ?? NaN; return Y(v); };
    for (const m of out.marks) for (const q of m.points) { if (q.i < from || q.i > to) continue; this.mark(g, m, q, X(q.i), near, lift, h); }
    for (const l of out.labels) { const i = l.time ? at(l.x) : l.x, x = X(i); if (!Number.isFinite(x) || x < -200 || x > w + 200) continue; const up = l.at === 'above', y = l.at === 'price' ? Y(l.y) : near(Math.round(i), up) + (up ? -4 : 4); if (Number.isFinite(y)) this.label(g, x, y, l); }
    if (out.report) for (const f of out.report.fills) { if (f.i < from || f.i > to) continue; const x = X(f.i), up = f.dir > 0, y = near(f.i, !up); if (!Number.isFinite(x) || !Number.isFinite(y)) continue; const off = lift(f.i, !up, bar > 9 ? 24 : 12), col = f.entry ? (up ? '#3ecf8e' : '#ff6b6b') : '#a3a3a3', yy = up ? y + off : y - off; g.fillStyle = col; this.arrow(g, x, yy, up, 4); if (bar > 9) { g.font = `10px ${FONT}`; g.textAlign = 'center'; g.textBaseline = up ? 'top' : 'bottom'; g.fillText(f.id.slice(0, 18), x, up ? yy + 10 : yy - 10); } }
  }
  private runs(v: Array<string | null>, a: number, b: number, f: (col: string, a: number, b: number) => void) { let i = a; while (i <= b) { const col = v[i]; if (!col) { i++; continue; } let e = i; while (e < b && v[e + 1] === col) e++; f(col, i, e); i = e + 1; } }
  private head(g: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, col: string) { const a = Math.atan2(y2 - y1, x2 - x1); g.fillStyle = col; g.beginPath(); g.moveTo(x2, y2); g.lineTo(x2 - 8 * Math.cos(a - 0.4), y2 - 8 * Math.sin(a - 0.4)); g.lineTo(x2 - 8 * Math.cos(a + 0.4), y2 - 8 * Math.sin(a + 0.4)); g.fill(); }
  /** An arrow whose tip is at y. */
  private arrow(g: CanvasRenderingContext2D, x: number, y: number, up: boolean, s: number) { const k = up ? 1 : -1; g.beginPath(); g.moveTo(x, y); g.lineTo(x + s, y + k * s * 1.2); g.lineTo(x + s * 0.35, y + k * s * 1.2); g.lineTo(x + s * 0.35, y + k * s * 2.2); g.lineTo(x - s * 0.35, y + k * s * 2.2); g.lineTo(x - s * 0.35, y + k * s * 1.2); g.lineTo(x - s, y + k * s * 1.2); g.closePath(); g.fill(); }
  private mark(g: CanvasRenderingContext2D, m: PineMark, q: PineMark['points'][number], x: number, near: (i: number, up: boolean) => number, lift: (i: number, up: boolean, by: number) => number, h: number) {
    const s = MARK[q.size]!, up = m.location === 'above' || m.location === 'top', named = m.style.startsWith('label'), th = SIZE[q.size]! + 2, tall = (named ? th + 9 : s * 2 + (q.text ? th : 0)) + 4; let y: number;
    if (m.location === 'absolute') y = near(q.i, true) && q.y === q.y ? (this.p!.series.priceToCoordinate(q.y) ?? NaN) : NaN; else if (m.location === 'top') y = 8 + s + lift(q.i, true, tall) - 6; else if (m.location === 'bottom') y = h - 8 - s - lift(q.i, false, tall) + 6; else { const b = near(q.i, up), o = lift(q.i, up, tall); y = up ? b - o - s : b + o + s; }
    if (!Number.isFinite(x) || !Number.isFinite(y)) return; g.fillStyle = q.color; g.strokeStyle = q.color; g.lineWidth = Math.max(1.5, s / 3); g.textAlign = 'center';
    if (named) { const dn = m.style === 'labeldown'; this.label(g, x, dn ? y + s : y - s, { text: q.text ?? '', color: q.color, textColor: q.textColor ?? on(q.color), style: dn ? 'down' : 'up', size: q.size }); return; }
    g.beginPath(); switch (m.style) {
      case 'char': g.font = `${s * 2 + 4}px ${FONT}`; g.textBaseline = 'middle'; g.fillText(q.char ?? '★', x, y); break;
      case 'triangleup': g.moveTo(x, y - s); g.lineTo(x + s, y + s); g.lineTo(x - s, y + s); g.fill(); break; case 'triangledown': g.moveTo(x, y + s); g.lineTo(x + s, y - s); g.lineTo(x - s, y - s); g.fill(); break;
      case 'arrowup': this.arrow(g, x, y - s, true, s); break; case 'arrowdown': this.arrow(g, x, y + s, false, s); break; case 'circle': g.arc(x, y, s, 0, 7); g.fill(); break; case 'square': g.fillRect(x - s, y - s, s * 2, s * 2); break; case 'diamond': g.moveTo(x, y - s); g.lineTo(x + s, y); g.lineTo(x, y + s); g.lineTo(x - s, y); g.fill(); break;
      case 'cross': g.moveTo(x - s, y); g.lineTo(x + s, y); g.moveTo(x, y - s); g.lineTo(x, y + s); g.stroke(); break; case 'flag': g.moveTo(x - s, y + s); g.lineTo(x - s, y - s); g.lineTo(x + s, y - s / 3); g.lineTo(x - s, y + s / 4); g.fill(); break;
      default: g.moveTo(x - s, y - s); g.lineTo(x + s, y + s); g.moveTo(x + s, y - s); g.lineTo(x - s, y + s); g.stroke();
    }
    if (q.text) { g.fillStyle = q.textColor ?? q.color; g.font = `${SIZE[q.size]}px ${FONT}`; g.textBaseline = up ? 'bottom' : 'top'; g.fillText(q.text, x, up ? y - s - 2 : y + s + 2); }
  }
  private label(g: CanvasRenderingContext2D, x: number, y: number, l: { text: string; color: string; textColor: string; style: string; size: number }) {
    const fs = SIZE[l.size] ?? 12, lines = l.text.split('\n'), plain = ['none', 'text_outline'].includes(l.style); g.font = `500 ${fs}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    if (!plain && !/^(down|up|left|right|center|lower|upper)/.test(l.style)) { const s = MARK[l.size] ?? 6; g.fillStyle = l.color; g.beginPath(); g.arc(x, y, s, 0, 7); g.fill(); if (l.text) { g.fillStyle = l.textColor; g.fillText(lines[0]!, x, y - s - fs); } return; }
    const w = Math.max(...lines.map((t) => g.measureText(t).width), 2) + 12, lh = fs + 4, h = lines.length * lh + 6, tip = 6; let bx = x - w / 2, by = y - h / 2;
    if (l.style === 'down') by = y - h - tip; else if (l.style === 'up') by = y + tip; else if (l.style === 'left') bx = x + tip; else if (l.style === 'right') bx = x - w - tip; else { if (l.style.startsWith('lower')) by = y - h - tip; if (l.style.startsWith('upper')) by = y + tip; if (l.style.endsWith('left')) bx = x; if (l.style.endsWith('right')) bx = x - w; }
    if (!plain && l.color) { g.save(); g.globalAlpha = 0.28; g.fillStyle = l.color; g.beginPath(); g.roundRect(bx, by, w, h, 3); g.fill(); g.beginPath(); if (l.style === 'down') { g.moveTo(x, y); g.lineTo(x - 5, y - tip - 0.5); g.lineTo(x + 5, y - tip - 0.5); } else if (l.style === 'up') { g.moveTo(x, y); g.lineTo(x - 5, y + tip + 0.5); g.lineTo(x + 5, y + tip + 0.5); } else if (l.style === 'left') { g.moveTo(x, y); g.lineTo(x + tip + 0.5, y - 5); g.lineTo(x + tip + 0.5, y + 5); } else if (l.style === 'right') { g.moveTo(x, y); g.lineTo(x - tip - 0.5, y - 5); g.lineTo(x - tip - 0.5, y + 5); } g.fill(); g.restore(); }
    const ink = plain ? l.textColor || '#fff' : inkOn(l.textColor || '#fff'); lines.forEach((t, i) => clearText(g, t, bx + w / 2, by + 3 + lh * (i + 0.5), ink));
  }
}
