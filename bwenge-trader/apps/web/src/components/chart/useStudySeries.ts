import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { HistogramSeries, LineSeries, LineStyle, LineType, type IChartApi, type ISeriesApi, type Time, type UTCTimestamp } from 'lightweight-charts';
import type { Candle } from '@bwenge/engine';
import { compute, paneOf, type Output, type Study } from '../../lib/studies.js';

export interface PaneBox { pane: number; top: number; height: number; rows: Array<{ s: Study; out: Output }> }
const toTime = (ms: number) => (ms / 1000) as UTCTimestamp;

/**
 * Puts the indicators on the chart: overlays on the price pane, every other study in its own pane below (resizable by dragging the
 * separator). Series are rebuilt only when the list or a setting changes; new candles just refresh their data.
 * Returns where each pane is, for the legends, and the candle under the crosshair, for their values.
 */
export function useStudySeries(api: RefObject<{ chart: IChartApi } | null>, host: RefObject<HTMLDivElement | null>, candles: Candle[], studies: Study[] | undefined, digits = 2, barMs = 60_000) {
  const made = useRef<{ key: string; series: Array<{ uid: string; key: string; s: ISeriesApi<'Line'> | ISeriesApi<'Histogram'> }> }>({ key: '', series: [] });
  const [boxes, setBoxes] = useState<PaneBox[]>([]), [hover, setHover] = useState<number | null>(null);
  const visible = useMemo(() => (studies ?? []).filter((s) => !s.hidden), [studies]);
  const outputs = useMemo(() => visible.map((s) => ({ s, out: compute(s, candles, digits) })), [visible, candles, digits]);
  const structure = JSON.stringify(outputs.map(({ s, out }) => [s.uid, s.id, s.params, s.colors, s.own, out.digits, out.levels, out.plots.map((p) => `${p.key}${p.kind}${p.color}`)]));

  // Rebuild the series when the list or a setting changes.
  useEffect(() => {
    const chart = api.current?.chart; if (!chart || made.current.key === structure) return;
    for (const x of made.current.series) chart.removeSeries(x.s);
    while (chart.panes().length > 1) chart.removePane(chart.panes().length - 1);
    const series: typeof made.current.series = []; let pane = 1;
    for (const { s, out } of outputs) {
      const own = paneOf(s), idx = own ? pane++ : 0; let first: ISeriesApi<'Line'> | ISeriesApi<'Histogram'> | null = null;
      for (const p of out.plots) {
        const common = { color: p.color, priceLineVisible: false, lastValueVisible: true, priceFormat: { type: 'price' as const, precision: out.digits, minMove: 1 / 10 ** out.digits }, title: '' };
        const se = p.kind === 'hist' ? chart.addSeries(HistogramSeries, { ...common, base: 0 }, idx) : chart.addSeries(LineSeries, { ...common, lineWidth: own ? 2 : 1, crosshairMarkerVisible: false, ...(p.kind === 'dots' ? { lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 2, lastValueVisible: false } : {}), ...(p.gaps ? { lineType: LineType.WithSteps, lastValueVisible: false } : {}) }, idx);
        series.push({ uid: s.uid, key: p.key, s: se }); first ??= se;
      }
      if (first) for (const lv of out.levels) first.createPriceLine({ price: lv, color: 'rgba(148,163,184,0.45)', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: '' });
      if (own && !out.plots.length) { const ph = chart.addSeries(LineSeries, { visible: false }, idx); series.push({ uid: s.uid, key: '_', s: ph }); } // an empty pane keeps its place (with its note)
    }
    // The price pane keeps most of the height; a pane with nothing to draw (volume on a feed without volume) shrinks to a strip for its note.
    const panes = chart.panes(), subs = outputs.filter(({ s }) => paneOf(s));
    panes[0]?.setStretchFactor(Math.max(3, subs.length * 1.2)); subs.forEach(({ out }, i) => panes[i + 1]?.setStretchFactor(out.plots.length ? 1 : 0.12));
    made.current = { key: structure, series };
  }, [structure]); // eslint-disable-line react-hooks/exhaustive-deps

  // Data on every change of candles or settings.
  useEffect(() => {
    const byKey = new Map(made.current.series.map((x) => [`${x.uid}:${x.key}`, x.s]));
    for (const { s, out } of outputs) for (const p of out.plots) {
      const se = byKey.get(`${s.uid}:${p.key}`); if (!se) continue;
      const v = p.values, n = Math.max(candles.length, v.length), at = (i: number) => (i < candles.length ? candles[i]!.time : candles[candles.length - 1]!.time + (i - candles.length + 1) * barMs), pts: Array<{ time: Time; value?: number; color?: string }> = [];
      if (candles.length) for (let i = 0; i < n; i++) { const x = v[i]; if (x !== null && x !== undefined) pts.push({ time: toTime(at(i)), value: x, ...(p.barColors ? { color: p.barColors[i] } : {}) }); else if (p.gaps) { const near = v[i + 1] ?? pts[pts.length - 1]?.value; pts.push(near === undefined ? { time: toTime(at(i)) } : { time: toTime(at(i)), value: near, color: 'rgba(0,0,0,0)' }); } else if (p.kind === 'dots') pts.push({ time: toTime(at(i)) }); }
      (se as ISeriesApi<'Line'>).setData(pts as never);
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

  return { boxes, hover };
}
