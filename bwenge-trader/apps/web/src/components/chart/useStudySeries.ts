import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { AreaSeries, CandlestickSeries, HistogramSeries, LineSeries, LineStyle, LineType, type IChartApi, type ISeriesApi, type Time, type UTCTimestamp } from 'lightweight-charts';
import type { Candle } from '@bwenge/engine';
import { compute, fromPine, paneOf, type Output, type Study } from '../../lib/studies.js';
import type { PineRun } from '../../lib/pine.js';
import { PineLayer } from './PineLayer.js';

export interface PaneBox { pane: number; top: number; height: number; rows: Array<{ s: Study; out: Output }> }
type Any = ISeriesApi<'Line'> | ISeriesApi<'Histogram'> | ISeriesApi<'Area'> | ISeriesApi<'Candlestick'>; const DASH = { solid: LineStyle.Solid, dashed: LineStyle.Dashed, dotted: LineStyle.Dotted };
const toTime = (ms: number) => (ms / 1000) as UTCTimestamp;

const lw = (n: number) => Math.min(4, Math.max(1, Math.round(n))) as 1 | 2 | 3 | 4;
/** The same colour, thinner. Colours arrive as #rrggbb, #rrggbbaa or rgba(). */
const fade = (c: string, a: number) => { const m = /^#([0-9a-f]{6})/i.exec(c), r = /rgba?\((\d+)\D+(\d+)\D+(\d+)/.exec(c), [x, y, z] = m ? [0, 2, 4].map((i) => parseInt(m[1]!.slice(i, i + 2), 16)) : r ? [r[1], r[2], r[3]] : [255, 255, 255]; return `rgba(${x},${y},${z},${a})`; };
/**
 * Puts the indicators on the chart: overlays on the price pane, every other study in its own pane below (resizable by dragging the
 * separator). Series are rebuilt only when the list or a setting changes; new candles just refresh their data.
 * Returns where each pane is, for the legends, and the candle under the crosshair, for their values.
 */
export function useStudySeries(api: RefObject<{ chart: IChartApi; series: ISeriesApi<'Candlestick'> } | null>, host: RefObject<HTMLDivElement | null>, candles: Candle[], studies: Study[] | undefined, digits = 2, barMs = 60_000, runs?: ReadonlyMap<string, PineRun>, /** Which chart this is: results for another market or timeframe are not shown. */ chart0 = '', /** Bricks have no real time, so scripts step aside. */ off = false) {
  const made = useRef<{ key: string; series: Array<{ uid: string; key: string; s: Any }>; layers: Array<{ uid: string; l: PineLayer; on: Any }> }>({ key: '', series: [], layers: [] });
  const [boxes, setBoxes] = useState<PaneBox[]>([]), [hover, setHover] = useState<number | null>(null);
  const visible = useMemo(() => (studies ?? []).filter((s) => !s.hidden), [studies]);
  const outputs = useMemo(() => visible.map((s) => { if (s.code === undefined) return { s, out: compute(s, candles, digits) }; const r = runs?.get(s.uid); return { s, out: off ? { plots: [], levels: [], digits, note: 'Not on this chart type' } : fromPine(r?.key === chart0 ? r : undefined, candles, digits, s.own === true) }; }), [visible, candles, digits, runs, chart0, off]);
  const structure = JSON.stringify(outputs.map(({ s, out }) => [s.uid, s.id, s.params, s.colors, s.own, out.digits, out.levels, out.plots.map((p) => `${p.key}${p.kind}${p.color}${p.width}${p.step}${p.base}`), out.lines, !!out.pine, out.pine?.out.candles.length]));

  // Rebuild the series when the list or a setting changes.
  useEffect(() => {
    const chart = api.current?.chart; if (!chart || made.current.key === structure) return;
    for (const x of made.current.layers) try { x.on.detachPrimitive(x.l); } catch { /* its series is gone */ }
    for (const x of made.current.series) chart.removeSeries(x.s);
    while (chart.panes().length > 1) chart.removePane(chart.panes().length - 1);
    const series: typeof made.current.series = [], layers: typeof made.current.layers = []; let pane = 1;
    for (const { s, out } of outputs) {
      const own = paneOf(s), idx = own ? pane++ : 0; let first: Any | null = null;
      for (const p of out.plots) {
        const common = { color: p.color, priceLineVisible: false, lastValueVisible: true, priceFormat: { type: 'price' as const, precision: out.digits, minMove: 1 / 10 ** out.digits }, title: '' };
        const se = p.kind === 'hist' ? chart.addSeries(HistogramSeries, { ...common, base: p.base ?? 0 }, idx) : p.kind === 'area' ? chart.addSeries(AreaSeries, { ...common, lineColor: p.color, topColor: fade(p.color, 0.28), bottomColor: fade(p.color, 0.02), lineWidth: lw(p.width ?? 1), crosshairMarkerVisible: false }, idx) : chart.addSeries(LineSeries, { ...common, lineWidth: p.width ? lw(p.width) : own ? 2 : 1, crosshairMarkerVisible: false, ...(p.step ? { lineType: LineType.WithSteps } : {}), ...(p.kind === 'dots' ? { lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 2, lastValueVisible: false } : {}), ...(p.gaps && !out.pine ? { lineType: LineType.WithSteps, lastValueVisible: false } : {}) }, idx);
        series.push({ uid: s.uid, key: p.key, s: se }); first ??= se;
      }
      if (first) for (const lv of out.levels) first.createPriceLine({ price: lv, color: 'rgba(148,163,184,0.45)', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: '' });
      out.pine?.out.candles.forEach((k, i) => { const se = chart.addSeries(CandlestickSeries, { priceLineVisible: false, lastValueVisible: false, borderVisible: false }, idx); series.push({ uid: s.uid, key: `c${i}`, s: se }); first ??= se; });
      if (own && !first) { first = chart.addSeries(LineSeries, { ...{ priceLineVisible: false, lastValueVisible: false }, color: 'rgba(0,0,0,0)' }, idx); series.push({ uid: s.uid, key: '_', s: first }); }
      const on: Any | null = own ? first : api.current!.series; for (const lv of out.lines ?? []) (first ?? on)?.createPriceLine({ price: lv.price, color: lv.color, lineWidth: lw(lv.width), lineStyle: DASH[lv.style], axisLabelVisible: false, title: '' });
      if (out.pine && on) { const l = new PineLayer(); on.attachPrimitive(l); layers.push({ uid: s.uid, l, on }); }
    }
    // The price pane keeps most of the height; a pane with nothing to draw (volume on a feed without volume) shrinks to a strip for its note.
    const panes = chart.panes(), subs = outputs.filter(({ s }) => paneOf(s));
    panes[0]?.setStretchFactor(Math.max(3, subs.length * 1.2)); subs.forEach(({ out }, i) => panes[i + 1]?.setStretchFactor(out.plots.length || out.pine ? 1 : 0.12));
    made.current = { key: structure, series, layers };
  }, [structure]); // eslint-disable-line react-hooks/exhaustive-deps

  // Data on every change of candles or settings.
  useEffect(() => {
    const byKey = new Map(made.current.series.map((x) => [`${x.uid}:${x.key}`, x.s]));
    for (const { s, out } of outputs) for (const p of out.plots) {
      const se = byKey.get(`${s.uid}:${p.key}`); if (!se) continue;
      const v = p.values, n = Math.max(candles.length, v.length), at = (i: number) => (i < candles.length ? candles[i]!.time : candles[candles.length - 1]!.time + (i - candles.length + 1) * barMs), pts: Array<{ time: Time; value?: number; color?: string }> = [];
      if (candles.length) for (let i = 0; i < n; i++) { const x = v[i]; if (x !== null && x !== undefined) pts.push({ time: toTime(at(i)), value: x, ...(p.barColors?.[i] ? (p.kind === 'area' ? { lineColor: p.barColors[i] } : { color: p.barColors[i] }) : {}) }); else if (p.gaps && !out.pine) { const near = v[i + 1] ?? pts[pts.length - 1]?.value; pts.push(near === undefined ? { time: toTime(at(i)) } : { time: toTime(at(i)), value: near, color: 'rgba(0,0,0,0)' }); } else if (p.kind === 'dots' || p.gaps) pts.push({ time: toTime(at(i)) }); }
      (se as ISeriesApi<'Line'>).setData(pts as never);
    }
    for (const { s, out } of outputs) if (out.pine) {
      const { out: o, candles: rc } = out.pine; o.candles.forEach((k, i) => (byKey.get(`${s.uid}:c${i}`) as ISeriesApi<'Candlestick'> | undefined)?.setData(k.bars.flatMap((b, j) => (b && rc[j] ? [{ time: toTime(rc[j]!.time), open: b[0], high: b[1], low: b[2], close: b[3], ...(b[4] ? { color: b[4], wickColor: b[4] } : {}) }] : []))));
      made.current.layers.find((x) => x.uid === s.uid)?.l.set(o, rc, barMs, !paneOf(s));
    }
    measure();
  }, [outputs, structure]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Where each pane sits, for the legends (re-measured when the chart is resized or a separator is dragged). */
  const measure = () => {
    const chart = api.current?.chart; if (!chart) return; let top = 0, pane = 1; const panes = chart.panes(), out: PaneBox[] = [];
    const rows0 = outputs.filter(({ s }) => !paneOf(s)); out.push({ pane: 0, top: 0, height: panes[0]?.getHeight() ?? 0, rows: rows0 }); top = (panes[0]?.getHeight() ?? 0) + 1;
    for (const r of outputs.filter(({ s }) => paneOf(s))) { const h = panes[pane]?.getHeight() ?? 0; out.push({ pane, top, height: h, rows: [r] }); top += h + 1; pane++; }
    setBoxes((b) => (JSON.stringify(b.map((x) => [x.top, x.height, x.rows.length])) === JSON.stringify(out.map((x) => [x.top, x.height, x.rows.length])) && b.every((x, i) => x.rows.every((r, j) => r.out === out[i]!.rows[j]!.out)) ? b : out));
  };
  useEffect(() => {
    const chart = api.current?.chart, h = host.current; if (!chart || !h) return;
    const ro = new ResizeObserver(() => requestAnimationFrame(measure)); ro.observe(h);
    let raf = 0; const move = (p: { logical?: number }) => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { setHover(p.logical === undefined ? null : Math.round(p.logical)); measure(); }); };
    chart.subscribeCrosshairMove(move as never); const up = () => requestAnimationFrame(measure); h.addEventListener('pointerup', up);
    return () => { ro.disconnect(); chart.unsubscribeCrosshairMove(move as never); h.removeEventListener('pointerup', up); cancelAnimationFrame(raf); };
  }, [outputs]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Candle colours a script asked for (barcolor), by time. The last script on the list wins. */
  const tint = useMemo(() => { const m = new Map<number, string>(); for (const { out } of outputs) out.pine?.out.bars?.forEach((c, i) => { const k = out.pine!.candles[i]; if (c && k) m.set(k.time, c); }); return m.size ? m : null; }, [outputs]);
  const tables = useMemo(() => outputs.flatMap(({ s, out }) => (out.pine?.out.tables ?? []).map((t, i) => ({ key: `${s.uid}${i}`, t, own: paneOf(s) }))), [outputs]);
  return { boxes, hover, tint, tables };
}
