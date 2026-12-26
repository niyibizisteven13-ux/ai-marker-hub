/**
 * The person's own drawing tools (TradingView / MetaTrader style): the tool list, the drawings, their geometry on screen,
 * hit-testing and editing. Pure: no React and no chart library, so every rule here is tested on its own.
 *
 * A drawing is stored as points in TIME (ms) and PRICE, never in pixels or bar numbers, so it stays in place across
 * timeframes, zoom, scrolling and new candles.
 */

import type { Candle } from '@bwenge/engine';
import { FREE, insidePoly, MAX_PTS, MORE_TOOLS, OPEN, renderMore, thin, WORDED, type MoreTool } from './toolsMore.js';

export type ToolId = MoreTool | 'cursor' | 'trend' | 'ray' | 'extended' | 'hline' | 'hray' | 'vline' | 'channel' | 'rect' | 'fib' | 'fibext' | 'long' | 'short' | 'measure' | 'text' | 'arrow';
export type DrawTool = Exclude<ToolId, 'cursor'>;
export type ToolGroup = 'cursor' | 'lines' | 'forks' | 'fib' | 'shapes' | 'patterns' | 'positions' | 'notes';
export interface Pt { t: number; p: number }
export type Dash = 'solid' | 'dashed' | 'dotted';
export interface DStyle { color: string; width: 1 | 2 | 3 | 4; dash: Dash }
export interface UserDrawing { id: string; tool: DrawTool; pts: Pt[]; style: DStyle; text?: string; locked?: boolean; hidden?: boolean }
export interface ToolDef { id: ToolId; name: string; group: ToolGroup; /** Clicks needed to place it. */ anchors: number; /** Alt + this key selects it. */ key?: string; hint: string }

export const TOOLS: ToolDef[] = [
  { id: 'cursor', name: 'Cursor', group: 'cursor', anchors: 0, hint: 'Select, move and edit drawings' },
  { id: 'trend', name: 'Trend line', group: 'lines', anchors: 2, key: 't', hint: 'Click two points' },
  { id: 'ray', name: 'Ray', group: 'lines', anchors: 2, hint: 'A line from the first point on through the second' },
  { id: 'extended', name: 'Extended line', group: 'lines', anchors: 2, hint: 'A line through two points, both ways' },
  { id: 'hline', name: 'Horizontal line', group: 'lines', anchors: 1, key: 'h', hint: 'Click a price' },
  { id: 'hray', name: 'Horizontal ray', group: 'lines', anchors: 1, key: 'j', hint: 'A level from this candle to the right' },
  { id: 'vline', name: 'Vertical line', group: 'lines', anchors: 1, key: 'v', hint: 'Click a moment' },
  { id: 'channel', name: 'Parallel channel', group: 'lines', anchors: 3, hint: 'Two points for the line, a third for its width' },
  { id: 'fib', name: 'Fib retracement', group: 'fib', anchors: 2, key: 'f', hint: 'From the swing start to the swing end' },
  { id: 'fibext', name: 'Fib extension', group: 'fib', anchors: 2, hint: 'Targets beyond the swing: 1.272, 1.618, 2.618' },
  { id: 'rect', name: 'Rectangle', group: 'shapes', anchors: 2, key: 'r', hint: 'Two corners (a zone)' },
  { id: 'arrow', name: 'Arrow', group: 'shapes', anchors: 2, hint: 'From the tail to the head' },
  { id: 'long', name: 'Long position', group: 'positions', anchors: 1, key: 'l', hint: 'Click the entry; drag stop and target' },
  { id: 'short', name: 'Short position', group: 'positions', anchors: 1, key: 's', hint: 'Click the entry; drag stop and target' },
  { id: 'measure', name: 'Measure', group: 'positions', anchors: 2, key: 'm', hint: 'Price change, percent, candles and time between two points' },
  { id: 'text', name: 'Text', group: 'notes', anchors: 1, key: 'x', hint: 'Click where the note goes' },
  ...MORE_TOOLS,
];
export const toolOf = (id: ToolId) => TOOLS.find((t) => t.id === id)!;
export const GROUPS: Array<{ id: ToolGroup; name: string }> = [{ id: 'cursor', name: 'Cursor' }, { id: 'lines', name: 'Lines' }, { id: 'fib', name: 'Fibonacci' }, { id: 'forks', name: 'Pitchforks and Gann' }, { id: 'shapes', name: 'Shapes' }, { id: 'patterns', name: 'Patterns and cycles' }, { id: 'positions', name: 'Positions and measure' }, { id: 'notes', name: 'Text' }];
export const PALETTE = ['#ffffff', '#e6b84a', '#3ecf8e', '#ff6b6b', '#a78bfa', '#f472b6', '#3b82f6', '#94a3b8'];
export const DEFAULT_STYLE: DStyle = { color: PALETTE[0]!, width: 2, dash: 'solid' };
export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
export const FIBEXT_LEVELS = [0, 0.618, 1, 1.272, 1.618, 2, 2.618];

// ---------------- Time and price on screen ----------------

/** Candle open times (ascending). */
export type Times = ArrayLike<number>;
/** A moment as a (fractional) candle index: exact on the loaded candles, measured at the timeframe's pace before and after them, and spread evenly over gaps such as weekends. */
export function timeToLogical(times: Times, barMs: number, t: number): number {
  const n = times.length; if (!n) return 0; const first = times[0]!, last = times[n - 1]!;
  if (t <= first) return (t - first) / barMs; if (t >= last) return n - 1 + (t - last) / barMs;
  let lo = 0, hi = n - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (times[mid]! <= t) lo = mid; else hi = mid; }
  const a = times[lo]!, b = times[hi]!, span = b - a; if (span <= 0) return lo;
  // Inside a gap longer than one candle, the moment sits on the candle before it, then moves to the next one at its open.
  return span > barMs * 1.5 ? lo + Math.min(1, (t - a) / barMs) : lo + (t - a) / span;
}
export function logicalToTime(times: Times, barMs: number, l: number): number {
  const n = times.length; if (!n) return 0; const first = times[0]!, last = times[n - 1]!;
  if (l <= 0) return first + l * barMs; if (l >= n - 1) return last + (l - (n - 1)) * barMs;
  const i = Math.floor(l), f = l - i, a = times[i]!, b = times[i + 1]!; return b - a > barMs * 1.5 ? a + f * barMs : a + f * (b - a);
}

/** What the geometry needs from the chart: points to pixels and back, the pane size and the timeframe. */
export interface View { toX(t: number): number | null; toY(p: number): number | null; width: number; height: number; barMs: number; /** Price decimals for labels. */ digits: number; /** The candles, for tools that measure them. */ bars?: Candle[] }
export type Prim =
  | { k: 'seg'; x1: number; y1: number; x2: number; y2: number; color: string; width: number; dash: Dash }
  | { k: 'rect'; x1: number; y1: number; x2: number; y2: number; fill: string; stroke?: string; width?: number; dash?: Dash }
  | { k: 'text'; x: number; y: number; text: string; color: string; bg?: string; align?: 'left' | 'center' | 'right'; size?: number; bold?: boolean }
  | { k: 'poly'; pts: Array<{ x: number; y: number }>; stroke?: string; fill?: string; width?: number; dash?: Dash; close?: boolean }
  | { k: 'oval'; cx: number; cy: number; rx: number; ry: number; stroke?: string; fill?: string; width?: number; dash?: Dash }
  | { k: 'head'; x: number; y: number; angle: number; color: string; size: number };

export const alpha = (hex: string, a: number) => { const h = hex.replace('#', ''), n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };
const fmt = (p: number, d: number) => p.toFixed(d);
/** Where a line through (x1,y1) and (x2,y2) meets the vertical x. */
const yAtX = (x1: number, y1: number, x2: number, y2: number, x: number) => (x2 === x1 ? y2 : y1 + ((y2 - y1) / (x2 - x1)) * (x - x1));
const duration = (ms: number) => { const m = Math.round(Math.abs(ms) / 60_000); return m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${Math.floor(m / 1440)}d${Math.floor((m % 1440) / 60) ? ` ${Math.floor((m % 1440) / 60)}h` : ''}`; };

/** Risk and reward of a long or short position drawing (points: entry, stop, target). */
export function positionStats(d: Pick<UserDrawing, 'tool' | 'pts'>) {
  const [e, s, g] = d.pts as [Pt, Pt, Pt], long = d.tool === 'long', risk = long ? e.p - s.p : s.p - e.p, reward = long ? g.p - e.p : e.p - g.p;
  return { entry: e.p, stop: s.p, target: g.p, risk, reward, rr: risk > 0 ? reward / risk : 0, riskPct: (risk / e.p) * 100, rewardPct: (reward / e.p) * 100, valid: risk > 0 && reward > 0 };
}

/** The shapes that paint one drawing. */
export function render(d: UserDrawing, v: View, selected = false): Prim[] {
  const out: Prim[] = [], c = d.style.color, w = d.style.width + (selected ? 0.5 : 0), dash = d.style.dash;
  const xy = (pt: Pt) => { const x = v.toX(pt.t), y = v.toY(pt.p); return x === null || y === null ? null : { x, y }; };
  const P = d.pts.map(xy); if (P.some((q) => q === null)) return out; const pts = P as Array<{ x: number; y: number }>;
  const seg = (x1: number, y1: number, x2: number, y2: number, color = c, width = w, ds: Dash = dash) => out.push({ k: 'seg', x1, y1, x2, y2, color, width, dash: ds });
  const more = renderMore(d, v, pts, w, alpha, duration); if (more) return more;
  const a = pts[0]!, b = pts[1];
  switch (d.tool) {
    case 'trend': seg(a.x, a.y, b!.x, b!.y); break;
    case 'ray': { const x = b!.x >= a.x ? v.width : 0; seg(a.x, a.y, x, yAtX(a.x, a.y, b!.x, b!.y, x)); break; }
    case 'extended': if (a.x === b!.x) seg(a.x, 0, a.x, v.height); else seg(0, yAtX(a.x, a.y, b!.x, b!.y, 0), v.width, yAtX(a.x, a.y, b!.x, b!.y, v.width)); break;
    case 'hline': seg(0, a.y, v.width, a.y); out.push({ k: 'text', x: v.width - 4, y: a.y - 4, text: d.text || fmt(d.pts[0]!.p, v.digits), color: c, align: 'right', size: 11 }); break;
    case 'hray': seg(a.x, a.y, v.width, a.y); out.push({ k: 'text', x: v.width - 4, y: a.y - 4, text: d.text || fmt(d.pts[0]!.p, v.digits), color: c, align: 'right', size: 11 }); break;
    case 'vline': seg(a.x, 0, a.x, v.height); break;
    case 'channel': {
      const c2 = pts[2]; seg(a.x, a.y, b!.x, b!.y); if (!c2) break; const off = c2.y - yAtX(a.x, a.y, b!.x, b!.y, c2.x);
      seg(a.x, a.y + off, b!.x, b!.y + off); seg(a.x, a.y + off / 2, b!.x, b!.y + off / 2, alpha(c, 0.5), 1, 'dashed');
      break;
    }
    case 'rect': out.push({ k: 'rect', x1: Math.min(a.x, b!.x), y1: Math.min(a.y, b!.y), x2: Math.max(a.x, b!.x), y2: Math.max(a.y, b!.y), fill: alpha(c, 0.12), stroke: c, width: d.style.width, dash }); if (d.text) out.push({ k: 'text', x: Math.min(a.x, b!.x) + 4, y: Math.min(a.y, b!.y) + 13, text: d.text, color: c, size: 11 }); break;
    case 'arrow': { seg(a.x, a.y, b!.x, b!.y); out.push({ k: 'head', x: b!.x, y: b!.y, angle: Math.atan2(b!.y - a.y, b!.x - a.x), color: c, size: 8 + d.style.width * 2 }); break; }
    case 'fib': case 'fibext': {
      const levels = d.tool === 'fib' ? FIB_LEVELS : FIBEXT_LEVELS, p1 = d.pts[0]!.p, p2 = d.pts[1]!.p, x1 = Math.min(a.x, b!.x), x2 = Math.max(v.width, Math.max(a.x, b!.x));
      const priceOf = (r: number) => (d.tool === 'fib' ? p2 + (p1 - p2) * r : p1 + (p2 - p1) * r);
      const ys = levels.map((r) => v.toY(priceOf(r)));
      for (let i = 0; i < levels.length - 1; i++) { const y1 = ys[i], y2 = ys[i + 1]; if (y1 == null || y2 == null) continue; out.push({ k: 'rect', x1, y1: Math.min(y1, y2), x2, y2: Math.max(y1, y2), fill: alpha(FIB_COLORS[i % FIB_COLORS.length]!, 0.07) }); }
      levels.forEach((r, i) => { const y = ys[i]; if (y == null) return; const key = r === 0.618 || r === 0.5 || r === 1.618; seg(x1, y, x2, y, key ? alpha(c, 1) : alpha(c, 0.65), key ? w : 1, 'solid'); out.push({ k: 'text', x: x1 + 4, y: y - 3, text: `${r} (${fmt(priceOf(r), v.digits)})`, color: alpha(c, 0.95), size: 10 }); });
      seg(a.x, a.y, b!.x, b!.y, alpha(c, 0.5), 1, 'dashed'); break;
    }
    case 'long': case 'short': {
      const s = positionStats(d), e = pts[0]!, st = pts[1]!, tg = pts[2]!, x1 = Math.min(e.x, st.x), x2 = Math.max(e.x, st.x, x1 + 8);
      out.push({ k: 'rect', x1, y1: Math.min(e.y, tg.y), x2, y2: Math.max(e.y, tg.y), fill: 'rgba(62,207,142,0.2)', stroke: 'rgba(62,207,142,0.8)', width: 1 });
      out.push({ k: 'rect', x1, y1: Math.min(e.y, st.y), x2, y2: Math.max(e.y, st.y), fill: 'rgba(255,107,107,0.2)', stroke: 'rgba(255,107,107,0.8)', width: 1 });
      seg(x1, e.y, x2, e.y, '#ffffff', 1, 'solid');
      const cx = (x1 + x2) / 2, up = d.tool === 'long';
      out.push({ k: 'text', x: cx, y: up ? tg.y - 6 : tg.y + 15, text: `Target ${fmt(s.target, v.digits)} (${s.rewardPct.toFixed(2)}%) ${s.reward >= 0 ? '+' : ''}${fmt(s.reward, v.digits)}`, color: '#fff', bg: 'rgba(62,207,142,0.9)', align: 'center', size: 11 });
      out.push({ k: 'text', x: cx, y: up ? st.y + 15 : st.y - 6, text: `Stop ${fmt(s.stop, v.digits)} (${s.riskPct.toFixed(2)}%) ${fmt(-s.risk, v.digits)}`, color: '#fff', bg: 'rgba(255,107,107,0.9)', align: 'center', size: 11 });
      out.push({ k: 'text', x: cx, y: e.y + (up ? 15 : -6), text: `${up ? 'Long' : 'Short'} ${fmt(s.entry, v.digits)} · R:R ${s.valid ? s.rr.toFixed(2) : '–'}`, color: '#000000', bg: 'rgba(255,255,255,0.92)', align: 'center', size: 11, bold: true });
      break;
    }
    case 'measure': {
      const p1 = d.pts[0]!, p2 = d.pts[1]!, dp = p2.p - p1.p, up = dp >= 0, col = up ? '#ffffff' : '#ff6b6b', bars = Math.round((p2.t - p1.t) / v.barMs);
      out.push({ k: 'rect', x1: Math.min(a.x, b!.x), y1: Math.min(a.y, b!.y), x2: Math.max(a.x, b!.x), y2: Math.max(a.y, b!.y), fill: alpha(col, 0.18) });
      const mx = (a.x + b!.x) / 2; seg(mx, a.y, mx, b!.y, col, 1, 'solid'); out.push({ k: 'head', x: mx, y: b!.y, angle: up ? -Math.PI / 2 : Math.PI / 2, color: col, size: 8 });
      out.push({ k: 'text', x: mx, y: up ? Math.min(a.y, b!.y) - 8 : Math.max(a.y, b!.y) + 18, text: `${up ? '+' : ''}${fmt(dp, v.digits)} (${((dp / p1.p) * 100).toFixed(2)}%) · ${bars} bars, ${duration(p2.t - p1.t)}`, color: '#fff', bg: alpha(col, 0.92), align: 'center', size: 11 });
      break;
    }
    case 'text': out.push({ k: 'text', x: a.x, y: a.y, text: d.text || 'Text', color: '#fff', bg: alpha(c, 0.9), size: 12 + (d.style.width - 2) * 2 }); break;
  }
  return out;
}
const FIB_COLORS = ['#8f8f8f', '#a3a3a3', '#bdbdbd', '#ffffff', '#ffffff', '#bdbdbd', '#8f8f8f'];

/** The grab points of a drawing on screen (in point order). Positions also get a right-edge handle for their length. */
export function handles(d: UserDrawing, v: View): Array<{ i: number; x: number; y: number }> {
  const hs: Array<{ i: number; x: number; y: number }> = []; if (FREE.has(d.tool)) return hs;
  d.pts.forEach((pt, i) => { const x = v.toX(pt.t), y = v.toY(pt.p); if (x === null || y === null) return; if (d.tool === 'hline') hs.push({ i, x: v.width / 2, y }); else if (d.tool === 'vline') hs.push({ i, x, y: v.height / 2 }); else if ((d.tool === 'long' || d.tool === 'short') && i > 0) { const ex = v.toX(d.pts[0]!.t); hs.push({ i, x: ex === null ? x : ex, y }); } else hs.push({ i, x, y }); });
  if (d.tool === 'long' || d.tool === 'short') { const x = v.toX(d.pts[1]!.t), y = v.toY(d.pts[0]!.p); if (x !== null && y !== null) hs.push({ i: 3, x, y }); }
  return hs;
}

const distSeg = (px: number, py: number, x1: number, y1: number, x2: number, y2: number) => { const dx = x2 - x1, dy = y2 - y1, l = dx * dx + dy * dy; const t = l ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l)) : 0; return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy)); };
/** Is (x, y) on this drawing (within `tol` pixels of a line, or inside a filled shape)? */
export function hits(d: UserDrawing, v: View, x: number, y: number, tol = 6): boolean {
  for (const q of render(d, v)) {
    if (q.k === 'seg' && distSeg(x, y, q.x1, q.y1, q.x2, q.y2) <= tol) return true;
    if (q.k === 'rect' && (q.stroke || d.tool === 'measure' || d.tool === 'pricerange' || d.tool === 'daterange' || d.tool === 'long' || d.tool === 'short') && x >= q.x1 - tol && x <= q.x2 + tol && y >= q.y1 - tol && y <= q.y2 + tol) return true;
    if (q.k === 'poly') { const n = q.pts.length; for (let i = 1; i < n; i++) if (q.stroke && distSeg(x, y, q.pts[i - 1]!.x, q.pts[i - 1]!.y, q.pts[i]!.x, q.pts[i]!.y) <= tol + (q.width ?? 1) / 2) return true; if (q.fill && insidePoly(q.pts, x, y)) return true; }
    if (q.k === 'oval') { const r = Math.hypot((x - q.cx) / q.rx, (y - q.cy) / q.ry); if (q.fill ? r <= 1 + tol / Math.min(q.rx, q.ry) : Math.abs(r - 1) * Math.min(q.rx, q.ry) <= tol) return true; }
    if (q.k === 'text' && (d.tool === 'text' || d.tool === 'callout' || d.tool === 'pricelabel')) { const w = (q.text.length * (q.size ?? 11) * 0.6) + 8; if (x >= q.x - 4 && x <= q.x + w && y >= q.y - (q.size ?? 11) - 4 && y <= q.y + 6) return true; }
  }
  return false;
}
/** The top-most drawing under the pointer (the newest wins). */
export function pick(items: UserDrawing[], v: View, x: number, y: number): UserDrawing | null { for (let i = items.length - 1; i >= 0; i--) if (!items[i]!.hidden && hits(items[i]!, v, x, y)) return items[i]!; return null; }
export function pickHandle(d: UserDrawing, v: View, x: number, y: number, tol = 9) { let best: { i: number; d: number } | null = null; for (const h of handles(d, v)) { const dd = Math.hypot(h.x - x, h.y - y); if (dd <= tol && (!best || dd < best.d)) best = { i: h.i, d: dd }; } return best?.i ?? null; }

// ---------------- Creating and editing ----------------

let seq = 0;
export const newId = () => `d${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
/**
 * A new drawing from its first point. One-click tools come out finished; the position tools come out with a stop one `step`
 * away and a target two steps away (1:2), lasting 20 candles, ready to be dragged.
 */
export function start(tool: DrawTool, pt: Pt, style: DStyle, step: number, barMs: number): UserDrawing {
  const base = { id: newId(), tool, style: { ...style } };
  if (tool === 'long' || tool === 'short') { const s = tool === 'long' ? -1 : 1, end = pt.t + 20 * barMs; return { ...base, pts: [pt, { t: end, p: pt.p + s * step }, { t: end, p: pt.p - s * 2 * step }] }; }
  const n = toolOf(tool).anchors; return { ...base, pts: Array.from({ length: Math.max(1, n === 1 ? 1 : 2) }, () => ({ ...pt })), ...(WORDED.has(tool) ? { text: 'Text' } : {}) };
}
/** While placing: the last point follows the pointer. */
export function follow(d: UserDrawing, pt: Pt): UserDrawing { const pts = [...d.pts]; pts[pts.length - 1] = pt; return { ...d, pts }; }
/** A click while placing: the next point is fixed. Returns the drawing and whether it is complete. */
export function place(d: UserDrawing, pt: Pt): { d: UserDrawing; done: boolean } {
  const need = toolOf(d.tool).anchors, pts = [...d.pts]; pts[pts.length - 1] = pt; if (pts.length >= need) return { d: { ...d, pts }, done: true };
  pts.push({ ...pt }); return { d: { ...d, pts }, done: false };
}
/** Ends a path or polygon where it stands: the point under the pointer goes, unless it is a new one. */
export const endOpen = (d: UserDrawing): UserDrawing | null => { const pts = d.pts.filter((q, i, a) => !i || q.t !== a[i - 1]!.t || q.p !== a[i - 1]!.p); return pts.length < (d.tool === 'polygon' ? 3 : 2) ? null : { ...d, pts }; };
/** One more point of a freehand line. */
export const extend = (d: UserDrawing, pt: Pt): UserDrawing => ({ ...d, pts: [...d.pts, pt] });
export const isOpen = (t: ToolId) => OPEN.has(t), isFree = (t: ToolId) => FREE.has(t), wantsText = (t: ToolId) => WORDED.has(t), slim = (d: UserDrawing): UserDrawing => ({ ...d, pts: thin(d.pts) });
/** Too small to be meant (a click without a drag on a two-point tool). */
export const degenerate = (d: UserDrawing, v: View) => { if (toolOf(d.tool).anchors !== 2) return false; const a = d.pts[0]!, b = d.pts[1]!; const xa = v.toX(a.t), xb = v.toX(b.t), ya = v.toY(a.p), yb = v.toY(b.p); return xa !== null && xb !== null && ya !== null && yb !== null && Math.hypot(xa - xb, ya - yb) < 4; };

/** Drags handle `i` to `pt`. Positions keep their three points consistent (stop and target end together; the entry moves the start). */
export function moveHandle(d: UserDrawing, i: number, pt: Pt): UserDrawing {
  const pts = d.pts.map((q) => ({ ...q }));
  if (d.tool === 'long' || d.tool === 'short') {
    if (i === 0) { pts[0] = { t: Math.min(pt.t, pts[1]!.t), p: pt.p }; }
    else if (i === 3) { const t = Math.max(pt.t, pts[0]!.t); pts[1]!.t = t; pts[2]!.t = t; }
    else { const long = d.tool === 'long', e = pts[0]!.p; const p = i === 1 ? (long ? Math.min(pt.p, e) : Math.max(pt.p, e)) : (long ? Math.max(pt.p, e) : Math.min(pt.p, e)); pts[i]!.p = p; }
    return { ...d, pts };
  }
  if (d.tool === 'hline') pts[0] = { t: pts[0]!.t, p: pt.p }; else if (d.tool === 'vline') pts[0] = { t: pt.t, p: pts[0]!.p }; else pts[i] = pt;
  return { ...d, pts };
}
/** Moves the whole drawing by a time and price change. */
export const shift = (d: UserDrawing, dt: number, dp: number): UserDrawing => ({ ...d, pts: d.pts.map((q) => ({ t: q.t + dt, p: q.p + dp })) });

/** Magnet: snaps a price to the nearest open, high, low or close of the candle at that moment when it is within `px` pixels. */
export function snap(pt: Pt, candle: { open: number; high: number; low: number; close: number } | undefined, toY: (p: number) => number | null, y: number, px = 14): Pt {
  if (!candle) return pt; let best: number | null = null, bd = px;
  for (const p of [candle.open, candle.high, candle.low, candle.close]) { const yy = toY(p); if (yy === null) continue; const dd = Math.abs(yy - y); if (dd <= bd) { bd = dd; best = p; } }
  return best === null ? pt : { t: pt.t, p: best };
}

// ---------------- The list, with undo ----------------

export interface Book { items: UserDrawing[]; past: UserDrawing[][]; future: UserDrawing[][] }
export const emptyBook = (items: UserDrawing[] = []): Book => ({ items, past: [], future: [] });
const commit = (b: Book, items: UserDrawing[]): Book => ({ items, past: [...b.past, b.items].slice(-100), future: [] });
export const addTo = (b: Book, d: UserDrawing) => commit(b, [...b.items.filter((x) => x.id !== d.id), d]);
export const replaceIn = (b: Book, d: UserDrawing) => commit(b, b.items.map((x) => (x.id === d.id ? d : x)));
export const removeFrom = (b: Book, id: string) => (b.items.some((x) => x.id === id) ? commit(b, b.items.filter((x) => x.id !== id)) : b);
export const clearBook = (b: Book) => (b.items.length ? commit(b, []) : b);
export const undo = (b: Book): Book => (b.past.length ? { items: b.past[b.past.length - 1]!, past: b.past.slice(0, -1), future: [b.items, ...b.future] } : b);
export const redo = (b: Book): Book => (b.future.length ? { items: b.future[0]!, past: [...b.past, b.items], future: b.future.slice(1) } : b);

const isPt = (q: unknown): q is Pt => !!q && typeof q === 'object' && Number.isFinite((q as Pt).t) && Number.isFinite((q as Pt).p);
/** Reads saved drawings, dropping anything malformed. */
export function parseDrawings(raw: unknown): UserDrawing[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((d): UserDrawing[] => {
    if (!d || typeof d !== 'object') return []; const x = d as UserDrawing; const def = TOOLS.find((t) => t.id === x.tool && t.anchors > 0); if (!def || !Array.isArray(x.pts) || !x.pts.every(isPt)) return [];
    const need = x.tool === 'long' || x.tool === 'short' ? 3 : def.anchors; if (x.pts.length < (need > 3 && need < MAX_PTS ? need : Math.min(need, 2))) return []; if (x.pts.length < 1) return [];
    const st = x.style ?? DEFAULT_STYLE; return [{ id: String(x.id ?? newId()), tool: x.tool, pts: x.pts.slice(0, need > 3 ? need : 3).map((q) => ({ t: q.t, p: q.p })), style: { color: typeof st.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(st.color) ? st.color : DEFAULT_STYLE.color, width: ([1, 2, 3, 4] as const).includes(st.width) ? st.width : 2, dash: (['solid', 'dashed', 'dotted'] as const).includes(st.dash) ? st.dash : 'solid' }, ...(typeof x.text === 'string' ? { text: x.text.slice(0, 200) } : {}), ...(x.locked ? { locked: true } : {}), ...(x.hidden ? { hidden: true } : {}) }];
  });
}

/** The drawing as the chart memory and the AI understand it (the engine's own drawing types), where one exists. */
export function toEngine(d: UserDrawing, tf: string): Record<string, unknown> | null {
  const [a, b] = d.pts, id = `me-${d.id}`, label = d.text ?? '';
  switch (d.tool) {
    case 'trend': case 'ray': case 'extended': case 'arrow': return { type: 'trend', id, timeframe: tf, t1: a!.t, p1: a!.p, t2: b!.t, p2: b!.p, extend: d.tool !== 'trend' && d.tool !== 'arrow', label };
    case 'fib': return { type: 'fib', id, timeframe: tf, t1: a!.t, p1: a!.p, t2: b!.t, p2: b!.p, label };
    case 'hline': case 'hray': return { type: 'line', id, kind: 'support', timeframe: tf, price: a!.p, from: a!.t, to: null, label: label || 'My level' };
    case 'vline': return { type: 'vline', id, timeframe: tf, time: a!.t, label };
    case 'text': return { type: 'note', id, timeframe: tf, time: a!.t, price: a!.p, text: label || 'Note' };
    case 'rect': return { type: 'zone', id, kind: 'orderBlock', side: 'bull', timeframe: tf, from: Math.min(a!.t, b!.t), to: Math.max(a!.t, b!.t), high: Math.max(a!.p, b!.p), low: Math.min(a!.p, b!.p), label: label || 'My zone' };
    default: return null;
  }
}
