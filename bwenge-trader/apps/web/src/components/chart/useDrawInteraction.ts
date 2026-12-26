import { useEffect, useRef, useState, type RefObject } from 'react';
import type { IChartApi, ISeriesApi } from 'lightweight-charts';
import { TF_MS, type Candle, type Timeframe } from '@bwenge/engine';
import { degenerate, endOpen, extend, follow, isFree, isOpen, slim, wantsText, logicalToTime, moveHandle, pick, pickHandle, place, shift, snap, start, timeToLogical, TOOLS, toolOf, type DrawTool, type Pt, type UserDrawing, type View } from '../../lib/tools.js';
import type { DrawCtl } from '../../lib/useUserDrawings.js';
import { DrawLayer } from './DrawLayer.js';

type Mode =
  | { k: 'idle' }
  | { k: 'placing'; d: UserDrawing; downX: number; downY: number; downAt: number }
  | { k: 'handle'; d: UserDrawing; i: number; moved: boolean }
  | { k: 'body'; d: UserDrawing; from: Pt; moved: boolean }
  | { k: 'press'; x: number; y: number; at: number; touch: boolean };
export interface Radial { x: number; y: number; pt: Pt }

/**
 * Everything the pointer and keyboard do with the person's drawings on one chart:
 * - a tool chosen: click (or press and drag) to place its points; Esc cancels
 * - the cursor: click a drawing to select it, drag it or its handles to edit it; empty space still scrolls the chart
 * - long-press or right-click (a tap on a phone) opens the circle of tools at that point
 * - Delete removes the selection; Ctrl+Z / Ctrl+Y undo and redo; Alt+letter picks a tool
 */
export function useDrawInteraction(host: RefObject<HTMLDivElement | null>, api: RefObject<{ chart: IChartApi; series: ISeriesApi<'Candlestick'> } | null>, latest: RefObject<{ candles: Candle[]; tf: Timeframe }>, draw: DrawCtl | undefined, digits = 2, profile = false) {
  const prof = useRef(profile); prof.current = profile;
  const dec = useRef(digits); dec.current = digits;
  const [radial, setRadial] = useState<Radial | null>(null);
  const drawRef = useRef(draw); drawRef.current = draw;
  const mode = useRef<Mode>({ k: 'idle' });
  const layer = useRef<DrawLayer | null>(null);

  /** The pane's coordinate system right now (null before the chart has data). */
  const view = (): View | null => {
    const a = api.current, h = host.current, l = latest.current; if (!a || !h || !l || l.candles.length < 2) return null;
    const ts = a.chart.timeScale(), times = l.candles.map((c) => c.time), barMs = TF_MS[l.tf];
    return { toX: (t) => ts.logicalToCoordinate(timeToLogical(times, barMs, t) as never), toY: (p) => a.series.priceToCoordinate(p), width: ts.width(), height: a.chart.paneSize(0).height || h.clientHeight - ts.height(), barMs, digits: dec.current, bars: l.candles };
  };
  const toPt = (x: number, y: number, magnet = drawRef.current?.magnet ?? false): Pt | null => {
    const a = api.current, l = latest.current; if (!a || !l || !l.candles.length) return null;
    const lg = a.chart.timeScale().coordinateToLogical(x), p = a.series.coordinateToPrice(y); if (lg === null || p === null) return null;
    const pt = { t: logicalToTime(l.candles.map((c) => c.time), TF_MS[l.tf], lg), p };
    return magnet ? snap(pt, l.candles[Math.round(lg)], (q) => a.series.priceToCoordinate(q), y) : pt;
  };
  const refresh = () => {
    const d = drawRef.current, L = layer.current; if (!L || !d) return; const m = mode.current;
    const edited = m.k === 'handle' || m.k === 'body' ? m.d : null;
    L.state = { items: edited ? d.items.map((x) => (x.id === edited.id ? edited : x)) : d.items, draft: m.k === 'placing' ? m.d : null, selectedId: d.selected?.id ?? null, hidden: d.hidden, profile: prof.current }; L.requestUpdate();
  };
  /** A new position's stop distance: 6% of the visible price range, so it is easy to grab at any zoom. */
  const stepNow = (v: View | null) => { const s = api.current?.series; if (!v || !s) return 1; return Math.abs((s.coordinateToPrice(0) ?? 0) - (s.coordinateToPrice(v.height) ?? 0)) * 0.06 || 1; };
  const scrollable = (on: boolean) => api.current?.chart.applyOptions({ handleScroll: on, handleScale: on });

  // The layer is attached once the chart exists, and only when this chart has drawing tools.
  useEffect(() => {
    const a = api.current; if (!a || !draw) return; const L = new DrawLayer(view); a.series.attachPrimitive(L); layer.current = L; refresh();
    return () => { a.series.detachPrimitive(L); layer.current = null; };
  }, [!!draw]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { refresh(); if (draw) { if (draw.tool === 'cursor' && mode.current.k === 'placing') mode.current = { k: 'idle' }; scrollable(draw.tool === 'cursor'); if (host.current) host.current.style.cursor = draw.tool === 'cursor' ? '' : 'crosshair'; } }); // every render: cheap

  useEffect(() => {
    const h = host.current; if (!h || !draw) return;
    const local = (e: { clientX: number; clientY: number }) => { const r = h.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const inPane = (x: number, y: number) => { const v = view(); return !!v && x >= 0 && y >= 0 && x <= v.width && y <= v.height; };
    /** Presses on the chart's own menus and bars are theirs, not the chart's. */
    const onOverlay = (e: Event) => !!(e.target as HTMLElement | null)?.closest?.('.radial-scrim, .objbar, .drawhint, .studylg');
    let timer: ReturnType<typeof setTimeout> | null = null; const stopTimer = () => { if (timer) clearTimeout(timer); timer = null; };
    const openRadial = (x: number, y: number) => { const pt = toPt(x, y, false); if (pt) { mode.current = { k: 'idle' }; setRadial({ x, y, pt }); } };
    const finish = (d: UserDrawing) => { mode.current = { k: 'idle' }; const v = view(); if (v && degenerate(d, v)) { refresh(); return; } if (d.tool === 'callout') { const t = window.prompt('Text', ''); if (!t) { refresh(); return; } d = { ...d, text: t.slice(0, 200) }; } drawRef.current?.add(d); };
    const step = () => stepNow(view());

    const down = (e: PointerEvent) => {
      const dc = drawRef.current; if (!dc || e.button === 2 || onOverlay(e)) return; const { x, y } = local(e); if (!inPane(x, y)) return; const v = view(); if (!v) return;
      if (dc.tool !== 'cursor') {
        e.preventDefault(); e.stopPropagation(); const pt = toPt(x, y); if (!pt) return; const m = mode.current;
        if (m.k === 'placing') { const r = place(m.d, pt); if (isOpen(m.d.tool) && Math.hypot(x - m.downX, y - m.downY) < 6 && Date.now() - m.downAt < 450) { const o = endOpen(m.d); if (o) finish(o); return; } if (r.done) finish(r.d); else { mode.current = { ...m, d: r.d, downX: x, downY: y, downAt: Date.now() }; refresh(); } return; }
        const d = start(dc.tool as DrawTool, pt, dc.style, step(), v.barMs);
        if (toolOf(d.tool).anchors <= 1) { if (wantsText(d.tool)) { const t = window.prompt('Text', ''); if (!t) return; d.text = t.slice(0, 200); } finish(d); return; }
        mode.current = { k: 'placing', d, downX: x, downY: y, downAt: Date.now() }; refresh(); return;
      }
      const sel = dc.selected && !dc.hidden ? dc.selected : null, hi = sel && !sel.locked ? pickHandle(sel, v, x, y) : null;
      if (sel && hi !== null) { e.preventDefault(); e.stopPropagation(); scrollable(false); mode.current = { k: 'handle', d: sel, i: hi, moved: false }; return; }
      const hit = dc.hidden ? null : pick(dc.items, v, x, y);
      if (hit) { e.preventDefault(); e.stopPropagation(); dc.select(hit.id); if (!hit.locked) { scrollable(false); const pt = toPt(x, y, false); if (pt) mode.current = { k: 'body', d: hit, from: pt, moved: false }; } return; }
      if (dc.selected) dc.select(null);
      mode.current = { k: 'press', x, y, at: Date.now(), touch: e.pointerType === 'touch' }; stopTimer(); timer = setTimeout(() => { if (mode.current.k === 'press') openRadial(x, y); }, 480);
    };
    const move = (e: PointerEvent) => {
      const m = mode.current; if (m.k === 'idle') return; const { x, y } = local(e);
      if (m.k === 'press') { if (Math.hypot(x - m.x, y - m.y) > 6) { stopTimer(); mode.current = { k: 'idle' }; } return; }
      const pt = toPt(x, y); if (!pt) return;
      if (m.k === 'placing') { const raw = isFree(m.d.tool) ? toPt(x, y, false) : pt; if (raw) mode.current = { ...m, d: isFree(m.d.tool) ? extend(m.d, raw) : follow(m.d, raw) }; }
      else if (m.k === 'handle') mode.current = { ...m, d: moveHandle(drawRef.current?.items.find((q) => q.id === m.d.id) ?? m.d, m.i, pt), moved: true };
      else if (m.k === 'body') { const raw = toPt(x, y, false); if (!raw) return; const orig = drawRef.current?.items.find((q) => q.id === m.d.id) ?? m.d; mode.current = { ...m, d: shift(orig, raw.t - m.from.t, raw.p - m.from.p), moved: true }; }
      refresh();
    };
    const up = (e: PointerEvent) => {
      const m = mode.current; stopTimer();
      if (m.k === 'press') { mode.current = { k: 'idle' }; if (m.touch && Date.now() - m.at < 300) openRadial(m.x, m.y); return; }
      if (m.k === 'placing' && isFree(m.d.tool)) { mode.current = { k: 'idle' }; if (m.d.pts.length > 3) finish(slim(m.d)); else refresh(); return; }
      if (m.k === 'placing') { const { x, y } = local(e); if (toolOf(m.d.tool).anchors === 2 && Math.hypot(x - m.downX, y - m.downY) > 8 && m.d.pts.length === 2) { const pt = toPt(x, y); if (pt) finish(place(m.d, pt).d); } return; }
      if (m.k === 'handle' || m.k === 'body') { mode.current = { k: 'idle' }; scrollable(drawRef.current?.tool === 'cursor'); if (m.moved) drawRef.current?.update(m.d); refresh(); }
    };
    const context = (e: MouseEvent) => { if (onOverlay(e)) return; const { x, y } = local(e); if (!inPane(x, y)) return; e.preventDefault(); stopTimer(); const v = view(), hit = v && drawRef.current && !drawRef.current.hidden ? pick(drawRef.current.items, v, x, y) : null; if (hit) drawRef.current!.select(hit.id); else openRadial(x, y); };
    const key = (e: KeyboardEvent) => {
      const dc = drawRef.current; if (!dc) return; const tag = (e.target as HTMLElement | null)?.tagName; if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement | null)?.isContentEditable) return;
      if (e.key === 'Escape') { if (mode.current.k === 'placing') { mode.current = { k: 'idle' }; refresh(); } if (dc.tool !== 'cursor') dc.setTool('cursor'); else if (dc.selected) dc.select(null); return; }
      if (e.key === 'Enter' && mode.current.k === 'placing' && isOpen(mode.current.d.tool)) { const o = endOpen(mode.current.d); if (o) { e.preventDefault(); finish(o); } return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && dc.selected && !dc.selected.locked) { e.preventDefault(); dc.remove(dc.selected.id); return; }
      if ((e.ctrlKey || e.metaKey) && !e.altKey) { const k = e.key.toLowerCase(); if (k === 'z' && !e.shiftKey) { e.preventDefault(); dc.undo(); } else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); dc.redo(); } return; }
      if (e.altKey && !e.ctrlKey && !e.metaKey) { const t = TOOLS.find((q) => q.key && q.key === e.code.replace('Key', '').toLowerCase()); if (t) { e.preventDefault(); dc.setTool(t.id); } }
    };
    h.addEventListener('pointerdown', down, true); window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up); h.addEventListener('contextmenu', context); window.addEventListener('keydown', key);
    return () => { stopTimer(); h.removeEventListener('pointerdown', down, true); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); h.removeEventListener('contextmenu', context); window.removeEventListener('keydown', key); };
  }, [!!draw]); // eslint-disable-line react-hooks/exhaustive-deps

  /** A tool picked on the circle starts at the pressed point. */
  const pickFromRadial = (t: DrawTool) => {
    const r = radial, dc = drawRef.current, v = view(); setRadial(null); if (!r || !dc || !v) return;
    const d = start(t, r.pt, dc.style, stepNow(v), v.barMs);
    if (toolOf(t).anchors <= 1) { if (wantsText(t)) { const s = window.prompt('Text', ''); if (!s) return; d.text = s.slice(0, 200); } dc.add(d); return; }
    dc.setTool(t); mode.current = { k: 'placing', d, downX: r.x, downY: r.y, downAt: Date.now() }; refresh();
  };
  return { radial, closeRadial: () => setRadial(null), pickFromRadial, view };
}
