import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AreaSeries, BarSeries, BaselineSeries, CandlestickSeries, ColorType, CrosshairMode, HistogramSeries, LineStyle, LineSeries, LineType, PriceScaleMode, createChart, createSeriesMarkers, type IChartApi, type ISeriesApi, type ISeriesMarkersPluginApi, type ISeriesPrimitive, type SeriesAttachedParameter, type SeriesMarker, type Time, type UTCTimestamp } from 'lightweight-charts';
import { bucketOf, ema, TF_MS, type Candle, type Drawing, type Timeframe } from '@bwenge/engine';
import { toolOf, type ToolId } from '../lib/tools.js';
import { layoutDrawings, layoutSignal, type Conv, type Item } from '../lib/drawings.js';
import { axis, mdHm } from '../lib/tz.js';
import { countdownText, msToClose } from '../lib/countdown.js';
import { isActive, type LoggedSignal } from '@bwenge/core';
import type { DrawCtl } from '../lib/useUserDrawings.js';
import { useDrawInteraction } from './chart/useDrawInteraction.js';
import { RadialMenu, type RingTool } from './chart/RadialMenu.js';
import { ObjectBar } from './chart/ObjectBar.js';
import { onPoint, point, setMain } from '../lib/chartLink.js';
import { ShapeSeries } from './chart/ShapeSeries.js';
import { BRICKS, bricks, heikin, heikinAll, setLook, useLook, type ChartType } from '../lib/look.js';
import type { StudyCtl } from '../lib/useStudyList.js';
import { useStudySeries } from './chart/useStudySeries.js';
import { clearText } from './chart/clear.js';
import { StudyLegend } from './chart/StudyLegend.js';
import { PineTables } from './chart/PineTables.js';
import { usePineRuns } from '../lib/pine.js';

export interface SwiftPoint { time: number; value: number; dir: 1 | -1; pending: boolean }
export interface ChartProps { /** Trades open at the person's own broker, on this market. */ trades?: Array<{ id: string; side: 'long' | 'short'; lots: number; entry: number; sl: number | null; tp: number | null; /** An order that waits for its price. */ wait?: boolean }>; /** The chart's own tools, for the circle that a press opens. */ ring?: RingTool[]; /** Price decimals of this market. */ digits?: number; /** MetaTrader look: pure black, dotted grid, flat candles. */ mt5?: boolean; swift?: SwiftPoint[]; candles: Candle[]; tf: Timeframe; drawings: Drawing[]; signals: LoggedSignal[]; showEma: boolean; clean: boolean; markers: boolean; resetKey: string; /** Raw live ticks: the forming candle moves on each one without waiting for the page to re-render. */ onTick?: (cb: (c: Candle, m1?: Candle) => void) => () => void; /** The person's drawing tools (the main chart only). */ draw?: DrawCtl; /** Asks for older candles when the person nears the left edge. */ onMore?: () => void; /** The person's indicators (the main chart only). */ studies?: StudyCtl; /** Other markets drawn as lines, all starting at the left edge. */ compare?: CompareLine[]; /** Lines of the alerts that are on. */ onAlert?: (price: number) => void; alerts?: Array<{ id: string; price: number }>; /** Charts with a name share their crosshair. */ link?: string; /** Market and timeframe, to match script results. */ head?: (c: Candle | null, prev: Candle | null) => ReactNode; chartId?: string }
export interface CompareLine { id: string; color: string; candles: Candle[] }

const toTime = (ms: number) => (ms / 1000) as UTCTimestamp;

type Overlay = ISeriesApi<'Baseline'> | ISeriesApi<'Histogram'> | ISeriesApi<'Custom'> | ISeriesApi<'Bar'> | ISeriesApi<'Line'> | ISeriesApi<'Area'> | ISeriesApi<'Candlestick'>;
type Ink = { up: string; down: string }; const WHITE: Ink = { up: '#ffffff', down: '#777777' }, UP = '#ffffff', CLEAR = 'rgba(0,0,0,0)', QUIET = { priceLineVisible: false, lastValueVisible: false };
/** Every type but plain and hollow candles is its own series over the real candles, which then turn invisible: levels, drawings and the last price always sit on real prices. */
const LINES = new Set<ChartType>(['line', 'markers', 'step', 'area', 'baseline', 'columns']);
const addOverlay = (chart: IChartApi, t: ChartType, { up, down }: Ink): Overlay | null => t === 'kagi' || t === 'pnf' || t === 'volcandles' || t === 'hlcarea' ? chart.addCustomSeries(new ShapeSeries(t, up, down), QUIET) as Overlay : t === 'highlow' ? chart.addSeries(CandlestickSeries, { ...QUIET, upColor: UP, downColor: UP, wickVisible: false, borderVisible: false }) : t === 'markers' ? chart.addSeries(LineSeries, { ...QUIET, color: UP, lineWidth: 1, pointMarkersVisible: true, pointMarkersRadius: 2 }) : t === 'step' ? chart.addSeries(LineSeries, { ...QUIET, color: UP, lineWidth: 2, lineType: LineType.WithSteps }) : t === 'baseline' ? chart.addSeries(BaselineSeries, { ...QUIET, topLineColor: '#3ecf8e', topFillColor1: 'rgba(62,207,142,.24)', topFillColor2: 'rgba(62,207,142,.02)', bottomLineColor: '#ff6b6b', bottomFillColor1: 'rgba(255,107,107,.02)', bottomFillColor2: 'rgba(255,107,107,.24)', lineWidth: 2 }) : t === 'columns' ? chart.addSeries(HistogramSeries, { ...QUIET, base: 0, autoscaleInfoProvider: () => null }) : t === 'bars' ? chart.addSeries(BarSeries, { ...QUIET, upColor: up, downColor: down, thinBars: false }) : t === 'line' ? chart.addSeries(LineSeries, { ...QUIET, color: UP, lineWidth: 2 }) : t === 'area' ? chart.addSeries(AreaSeries, { ...QUIET, lineColor: UP, lineWidth: 2, topColor: 'rgba(255,255,255,.18)', bottomColor: 'rgba(255,255,255,0)' }) : t === 'heikin' ? chart.addSeries(CandlestickSeries, { ...QUIET, upColor: up, downColor: down, wickUpColor: up, wickDownColor: down, borderVisible: false }) : null;
const pointOf = (t: ChartType, c: Candle, ink = WHITE) => (LINES.has(t) ? { time: toTime(c.time), value: c.close, ...(t === 'columns' ? { color: c.close >= c.open ? ink.up : ink.down } : {}) } : t === 'highlow' ? { time: toTime(c.time), open: c.low, high: c.high, low: c.low, close: c.high } : t === 'kagi' || t === 'pnf' || t === 'volcandles' || t === 'hlcarea' ? { ...c, time: toTime(c.time) } : { time: toTime(c.time), open: c.open, high: c.high, low: c.low, close: c.close });

/** Paints the zones, levels and position boxes on the chart's own canvas, under the candles, in step with scrolling and zooming. */
class DrawingsPrimitive implements ISeriesPrimitive<Time> {
  private param?: SeriesAttachedParameter<Time>;
  props: { candles: Candle[]; tf: Timeframe; drawings: Drawing[]; signals: LoggedSignal[]; clean: boolean; /** Lines of trades at the person's broker, named on the chart. */ names: Array<{ price: number; text: string; color: string }> } = { candles: [], tf: 'M15', drawings: [], signals: [], clean: true, names: [] };
  attached(p: SeriesAttachedParameter<Time>) { this.param = p; }
  detached() { this.param = undefined; }
  updateAllViews() { /* computed at draw time */ }
  requestUpdate() { this.param?.requestUpdate(); }
  /** Zones, levels and the tint of a trade sit under the candles; only its thin lines and words are over them. */
  paneViews() { return (['bottom', 'top'] as const).map((layer) => ({ zOrder: () => layer, renderer: () => ({ draw: (target: any) => target.useMediaCoordinateSpace(({ context, mediaSize }: any) => this.paint(context as CanvasRenderingContext2D, mediaSize.width, mediaSize.height, layer)), drawBackground: () => {} }) })); }

  private paint(ctx: CanvasRenderingContext2D, width: number, height: number, layer: 'bottom' | 'top') {
    const p = this.param, { candles, tf, drawings, signals, clean, names } = this.props; if (!p || candles.length < 2) return;
    const barMs = TF_MS[tf], ts = p.chart.timeScale();
    const conv: Conv = { mode: clean ? 'clean' : 'full', lastPrice: candles[candles.length - 1]!.close, width, height, barMs, firstTime: candles[0]!.time, lastTime: candles[candles.length - 1]!.time,
      timeToX: (ms) => ts.timeToCoordinate(toTime(bucketOf(ms, barMs))), priceToY: (price) => p.series.priceToCoordinate(price) };
    const now = conv.lastTime + barMs;
    const ids = new Set(signals.map((s) => s.signal.id));
    const boxes = signals.filter((l) => !clean || isActive(l.signal)).flatMap((l) => layoutSignal(l.signal, conv, now)) /* past signals: arrows only, their boxes in the full view */, under = layer === 'bottom';
    const items: Item[] = under ? [...layoutDrawings(drawings, conv, ids), ...boxes.filter((x) => x.kind === 'rect')] : [...boxes.filter((x) => x.kind !== 'rect'), ...names.flatMap((n): Item[] => { const y = conv.priceToY(n.price); return y === null ? [] : [{ kind: 'text', x: width - 6, y: y - 4, text: n.text, color: n.color, size: 11, align: 'right' }]; })];
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, width, height); ctx.clip(); ctx.font = "10px 'Geist Variable', ui-sans-serif, sans-serif";
    for (const it of items) {
      if (it.kind === 'rect') { ctx.fillStyle = it.fill; ctx.fillRect(it.x1, it.y1, it.x2 - it.x1, it.y2 - it.y1); ctx.strokeStyle = it.stroke; ctx.lineWidth = 1; ctx.setLineDash(it.dashed ? [4, 3] : []); ctx.strokeRect(it.x1 + 0.5, it.y1 + 0.5, it.x2 - it.x1 - 1, it.y2 - it.y1 - 1); }
      else if (it.kind === 'seg') { ctx.strokeStyle = it.color; ctx.lineWidth = it.width; ctx.setLineDash(it.dashed ? [5, 4] : []); ctx.beginPath(); ctx.moveTo(it.x1, it.y1); ctx.lineTo(it.x2, it.y2); ctx.stroke(); }
      else if (it.kind === 'vline') { ctx.strokeStyle = it.color; ctx.lineWidth = 1; ctx.setLineDash(it.dashed ? [4, 4] : []); ctx.beginPath(); ctx.moveTo(it.x, 0); ctx.lineTo(it.x, height); ctx.stroke(); }
      else if (it.kind === 'line') { ctx.strokeStyle = it.color; ctx.lineWidth = it.width; ctx.setLineDash(it.dashed ? [5, 4] : []); ctx.beginPath(); ctx.moveTo(it.x1, it.y); ctx.lineTo(it.x2, it.y); ctx.stroke(); }
      else { ctx.font = `${it.size ?? 10}px 'Geist Variable', ui-sans-serif, sans-serif`; ctx.textAlign = it.align ?? 'left'; clearText(ctx, it.text, it.x, it.y, it.color); }
    }
    ctx.restore();
  }
}

const NO_DRAW: Drawing[] = [], NO_SIG: LoggedSignal[] = [];
export function Chart({ candles: real, tf, drawings: drawn, signals: called, showEma, clean, markers, resetKey: key0, swift: swift0, mt5, onTick: tick0, draw, studies, onMore, compare, alerts, trades, onAlert, link, chartId, head, ring, digits = 2 }: ChartProps) {
  const saved = useLook(), main = !!draw || !!link, type: ChartType = main ? saved.type : 'candles', brick = BRICKS.has(type), ink = useMemo<Ink>(() => (main && saved.tint ? { up: saved.up, down: saved.down } : WHITE), [main, saved.tint, saved.up, saved.down]);
  // Bricks are made from the candles, so everything that belongs to real time (signals, zones, live ticks) steps aside for them.
  const candles = useMemo<Candle[]>(() => (brick ? bricks(type, real, digits) : real), [brick, type, real, digits]), drawings = brick ? NO_DRAW : drawn, signals = brick ? NO_SIG : called, swift = brick ? undefined : swift0, onTick = brick ? undefined : tick0, resetKey = brick ? `${key0}|${type}` : key0;
  const scale = compare?.length ? 'percent' : main ? saved.scale : 'normal';
  const over = useRef<{ type: ChartType; s: Overlay | null; /** The Heikin Ashi candle before the newest one. */ haPrev: Candle | null }>({ type: 'candles', s: null, haPrev: null }), base = useRef(0), [autoFit, setAutoFit] = useState(true), more = useRef(onMore); more.current = onMore;
  const host = useRef<HTMLDivElement>(null); const latest = useRef({ candles, tf }); latest.current = { candles, tf }; const past = useRef(false); past.current = key0.endsWith('|replay'); const brickRef = useRef(brick); brickRef.current = brick; const inkRef = useRef(ink); inkRef.current = ink; const retick = useRef<(() => void) | null>(null); useEffect(() => { const f = requestAnimationFrame(() => retick.current?.()); return () => cancelAnimationFrame(f); }, [tf]);
  const tintRef = useRef<Map<number, string> | null>(null), paint = (c: Candle) => { const k = tintRef.current?.get(c.time); return { time: toTime(c.time), open: c.open, high: c.high, low: c.low, close: c.close, ...(k ? { color: k, wickColor: k } : {}) }; };
  const api = useRef<{ chart: IChartApi; series: ISeriesApi<'Candlestick'>; prim: DrawingsPrimitive; markers: ISeriesMarkersPluginApi<Time>; emas: ISeriesApi<'Line'>[]; swift: ISeriesApi<'Line'>; lastKey: string; seen: { n: number; t: number; open: number } | null; liveBar: Candle | null; /** Time of the newest bar on the candle series. */ top: number } | null>(null);

  useEffect(() => {
    const chart = createChart(host.current!, { autoSize: true, layout: { attributionLogo: false, background: { type: ColorType.Solid, color: '#000000' }, textColor: '#a3a3a3', fontFamily: "'Geist Variable', ui-sans-serif, system-ui, sans-serif" }, grid: mt5 ? { vertLines: { color: '#1d1d1d', style: LineStyle.Dotted }, horzLines: { color: '#1d1d1d', style: LineStyle.Dotted } } : { vertLines: { color: 'rgba(255,255,255,0.035)' }, horzLines: { color: 'rgba(255,255,255,0.035)' } }, crosshair: { mode: CrosshairMode.Normal }, rightPriceScale: { borderColor: 'rgba(255,255,255,0.08)', scaleMargins: { top: 0.08, bottom: 0.08 } }, timeScale: { borderColor: 'rgba(255,255,255,0.08)', timeVisible: true, secondsVisible: false, rightOffset: 10, tickMarkFormatter: (t: number, type: number) => axis(Number(t) * 1000, type < 3) }, localization: { timeFormatter: (t: number) => mdHm(Number(t) * 1000) } });
    const series = chart.addSeries(CandlestickSeries, { upColor: '#ffffff', downColor: '#777777', wickUpColor: '#ffffff', wickDownColor: '#777777', borderVisible: false, priceLineColor: '#8f8f8f' });
    const prim = new DrawingsPrimitive(); series.attachPrimitive(prim);
    const markers = createSeriesMarkers(series, []);
    const emas = [['#ffffff', 1], ['#a3a3a3', 1], ['#666666', 1]].map(([color, w]) => chart.addSeries(LineSeries, { color: color as string, lineWidth: w as 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }));
    const swift = chart.addSeries(LineSeries, { lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    api.current = { chart, series, prim, markers, emas, swift, lastKey: '', seen: null, liveBar: null, top: 0 };
    over.current = { type: 'candles', s: null, haPrev: null };
    // The candle countdown, under the last-price tag on the price scale (like TradingView): 05:00 down to 00:00 on a 5-minute chart.
    const cd = document.createElement('div'); cd.className = 'cdown'; cd.setAttribute('data-testid', 'countdown'); cd.hidden = true; host.current!.appendChild(cd);
    const tick = () => {
      const { candles: cs, tf: t } = latest.current, last = brickRef.current || past.current ? undefined : cs[cs.length - 1]; const left = last ? msToClose(last.time, t, Date.now()) : null; const y = last ? series.priceToCoordinate(last.close) : null;
      if (left === null || y === null) { cd.hidden = true; return; }
      cd.hidden = false; cd.textContent = countdownText(left); cd.style.top = `${Math.round(y) + 11}px`; cd.style.width = `${chart.priceScale('right').width()}px`; cd.className = `cdown ${last!.close >= last!.open ? 'up' : 'down'}`;
    };
    retick.current = tick; tick(); const cdTimer = setInterval(tick, 500);
    return () => { clearInterval(cdTimer); cd.remove(); api.current = null; try { chart.applyOptions({ autoSize: false }); } catch { /* already gone */ } try { chart.remove(); } catch { /* already gone */ } };
  }, []);

  // Every live tick goes straight onto the forming candle (what makes TradingView feel instant); the page's own re-render catches up a moment later.
  useEffect(() => {
    if (!onTick) return;
    return onTick((tick, m1) => {
      const c = ['M1', 'M2', 'M3'].includes(latest.current.tf) ? m1 : tick; if (!c) return; // the 1- and 3-minute charts follow the 1-minute candle
      const a = api.current, cs = latest.current.candles, last = cs[cs.length - 1]; if (!a || !last) return; const ms = TF_MS[latest.current.tf], bucket = bucketOf(c.time, ms);
      const base = a.liveBar && a.liveBar.time === bucket ? a.liveBar : bucket === last.time ? last : bucket > last.time ? null : undefined; if (base === undefined) return;
      const next: Candle = base ? { ...base, high: Math.max(base.high, c.high), low: Math.min(base.low, c.low), close: c.close } : { time: bucket, open: c.open, high: c.high, low: c.low, close: c.close };
      if (next.time < a.top) return; a.series.update(paint(next)); const o = over.current; if (o.s) o.s.update(pointOf(o.type, o.type === 'heikin' ? heikin(next, next.time === last.time ? o.haPrev : heikin(last, o.haPrev)) : next, inkRef.current) as never); a.liveBar = next; a.top = next.time;
    });
  }, [onTick]);

  useEffect(() => {
    const a = api.current; if (!a) return;
    // Another market is loading: an empty chart, never the last market's candles under the new name.
    if (candles.length === 0) { if (a.seen) { [a.series, ...a.emas, a.swift].forEach((s) => s.setData([])); over.current.s?.setData([]); a.markers.setMarkers([]); a.seen = null; a.liveBar = null; a.top = 0; a.lastKey = ''; a.prim.props = { candles, tf, drawings: [], signals: [], clean, names: [] }; a.prim.requestUpdate(); } return; }
    const bar = paint, n = candles.length, prev = a.seen && a.seen.open === candles[0]!.open ? a.seen : null;
    // A live tick or one new candle: move only the last bar(s), so the chart keeps the person's scroll and follows when they are at the right edge. Anything else: replace all.
    const withLive = (c: Candle): Candle => { const lb = a.liveBar; return lb && lb.time === c.time ? { ...c, high: Math.max(c.high, lb.high), low: Math.min(c.low, lb.low), close: lb.close } : c; };
    // put(): never move a bar older than the newest one on the chart (a live tick may already have opened the next candle; lightweight-charts throws on that).
    const put = (c: Candle) => { if (c.time < a.top) return; a.series.update(bar(c)); a.top = c.time; if (a.liveBar?.time === c.time) a.liveBar = c; /* the next tick continues from the whole candle, not from the first tick seen */ };
    if (!brick && prev && a.lastKey === resetKey && n === prev.n && candles[n - 1]!.time === prev.t) put(withLive(candles[n - 1]!));
    else if (!brick && prev && a.lastKey === resetKey && n === prev.n + 1 && n > 1 && candles[n - 2]!.time === prev.t) { put(candles[n - 2]!); put(withLive(candles[n - 1]!)); }
    else { a.series.setData(candles.map(bar)); a.liveBar = null; a.top = candles[n - 1]!.time; }
    a.seen = { n, t: candles[n - 1]!.time, open: candles[0]!.open };
    const closes = candles.map((c) => c.close);
    [21, 50, 200].forEach((p, i) => { const e = ema(closes, p); a.emas[i]!.setData(showEma && (!clean || p === 50) ? candles.flatMap((c, j) => (Number.isFinite(e[j]) ? [{ time: toTime(c.time), value: e[j]! }] : [])) : []); });
    if (a.lastKey !== resetKey) { a.lastKey = resetKey; const n = candles.length; const w = host.current!.clientWidth, show = w < 700 ? Math.max(40, Math.round(w / 6.5)) : 130; /* a phone shows fewer candles, wide enough to read */ a.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - show), to: n + (w < 700 ? 6 : 14) }); }
    const barMs = TF_MS[tf]; const ms: SeriesMarker<Time>[] = signals.map((l) => ({ time: toTime(l.signal.time - barMs), position: l.signal.direction === 'long' ? 'belowBar' : 'aboveBar', shape: l.signal.direction === 'long' ? 'arrowUp' : 'arrowDown', color: l.signal.direction === 'long' ? '#3ecf8e' : '#ff6b6b', size: 1 } as SeriesMarker<Time>)).sort((x, y) => (x.time as number) - (y.time as number));
    a.markers.setMarkers(markers ? ms : []);
    // The Swift trend line: green in an uptrend, red in a downtrend, grey while a reversal is waiting to be confirmed.
    a.swift.setData((swift ?? []).filter((p) => Number.isFinite(p.value)).map((p) => ({ time: toTime(p.time), value: p.value, color: p.pending ? '#a3a3a3' : p.dir === 1 ? '#3ecf8e' : '#ff6b6b' })));
    a.prim.props = { candles, tf, drawings, signals, clean, names: a.prim.props.names }; a.prim.requestUpdate();
  }, [candles, tf, drawings, signals, showEma, clean, markers, resetKey, swift]);

  // The chart type is drawn from the same candles, after them.
  const structure = `${type}|${ink.up}${ink.down}`;
  useEffect(() => {
    const a = api.current; if (!a) return; if (over.current.s) a.chart.removeSeries(over.current.s);
    over.current = { type, s: addOverlay(a.chart, type, ink), haPrev: null }; const plain = !over.current.s, hollow = type === 'hollow';
    a.series.applyOptions({ upColor: plain && !hollow ? ink.up : CLEAR, downColor: plain ? ink.down : CLEAR, wickUpColor: plain ? ink.up : CLEAR, wickDownColor: plain ? ink.down : CLEAR, borderVisible: hollow, borderUpColor: ink.up, borderDownColor: ink.down });
    over.current.s?.applyOptions({ priceFormat: a.series.options().priceFormat });
  }, [structure]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const a = api.current; if (!a) return; const o = over.current, live = a.liveBar, cs = live && candles.length && live.time >= candles[candles.length - 1]!.time ? [...(live.time === candles[candles.length - 1]!.time ? candles.slice(0, -1) : candles), live] : candles;
    if (o.s) { const pts = o.type === 'heikin' ? heikinAll(cs) : cs; o.s.setData(pts.map((c) => pointOf(o.type, c, ink)) as never); o.haPrev = o.type === 'heikin' ? heikinAll(candles.slice(0, -1)).at(-1) ?? null : null; }
  }, [candles, structure]);

  // Log and percent scales. Percent only relabels the axis (change since the first candle in view), so every line stays where its price is.
  useEffect(() => {
    const a = api.current; if (!a) return; a.chart.priceScale('right').applyOptions({ mode: scale === 'log' ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal });
    const label = () => a.series.applyOptions({ priceFormat: scale === 'percent' && base.current ? { type: 'custom', minMove: 1 / 10 ** digits, formatter: (p: number) => { const v = (p / base.current - 1) * 100; return `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}%`; } } : { type: 'price', precision: digits, minMove: 1 / 10 ** digits } });
    const seen = () => { const r = a.chart.timeScale().getVisibleLogicalRange(), cs = latest.current.candles; if (!r || !cs.length) return; if (r.from < 40) more.current?.(); const lead = cs[Math.max(0, Math.min(cs.length - 1, Math.ceil(r.from)))]!; if (over.current.type === 'baseline') { const inView = cs.slice(Math.max(0, Math.floor(r.from)), Math.ceil(r.to) + 1), hi = Math.max(...inView.map((c) => c.high)), lo = Math.min(...inView.map((c) => c.low)); if (hi > lo) (over.current.s as ISeriesApi<'Baseline'> | null)?.applyOptions({ baseValue: { type: 'price', price: (hi + lo) / 2 } }); } setLead((x) => (x === lead.time ? x : lead.time)); if (scale === 'percent') { const c = cs[Math.max(0, Math.min(cs.length - 1, Math.ceil(r.from)))]!; if (c.close !== base.current) { base.current = c.close; label(); } } };
    base.current = 0; seen(); label(); a.chart.timeScale().subscribeVisibleLogicalRangeChange(seen); return () => { try { a.chart.timeScale().unsubscribeVisibleLogicalRangeChange(seen); } catch { /* the chart is gone */ } };
  }, [scale, digits, resetKey, type, candles.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  // Dragging the price axis turns auto fit off, as on any trading chart; the button shows it and turns it back on.
  useEffect(() => { const el = host.current, a = api.current; if (!el || !a || !main) return; const read = () => setTimeout(() => { if (api.current) setAutoFit(a.chart.priceScale('right').options().autoScale); }, 0); el.addEventListener('pointerup', read); el.addEventListener('dblclick', read); el.addEventListener('wheel', read, { passive: true }); return () => { el.removeEventListener('pointerup', read); el.removeEventListener('dblclick', read); el.removeEventListener('wheel', read); }; }, [main]);
  const fit = (on: boolean) => { api.current?.chart.priceScale('right').applyOptions({ autoScale: on }); setAutoFit(on); };
  useEffect(() => { fit(true); }, [resetKey]); // eslint-disable-line react-hooks/exhaustive-deps


  // Other markets, as lines that start where this one starts at the left edge: the gap between them is the difference in percent.
  const [lead, setLead] = useState(0), others = useRef(new Map<string, ISeriesApi<'Line'>>());
  useEffect(() => {
    const a = api.current; if (!a) return; const want = new Set((compare ?? []).map((c) => c.id)); for (const [id, s] of others.current) if (!want.has(id)) { a.chart.removeSeries(s); others.current.delete(id); }
    const from = Math.max(0, candles.findIndex((c) => c.time >= lead)), mine = candles[from]?.close;
    for (const o of compare ?? []) {
      let s = others.current.get(o.id); if (!s) { s = a.chart.addSeries(LineSeries, { ...QUIET, color: o.color, lineWidth: 2, crosshairMarkerVisible: false, title: '' }); others.current.set(o.id, s); } s.applyOptions({ priceFormat: a.series.options().priceFormat, color: o.color });
      const at: number[] = []; let j = -1; for (const c of candles) { while (j + 1 < o.candles.length && o.candles[j + 1]!.time <= c.time) j++; at.push(j < 0 ? NaN : o.candles[j]!.close); } const base = at.slice(from).find(Number.isFinite); s.setData(!base || !mine ? [] : candles.flatMap((c, i) => (Number.isFinite(at[i]!) ? [{ time: toTime(c.time), value: (at[i]! / base) * mine }] : [])));
    }
  }, [compare, candles, lead]);
  // A thin line for every alert that is on.
  useEffect(() => { const a = api.current; if (!a || !alerts?.length) return; const ls = alerts.map((x) => a.series.createPriceLine({ price: x.price, color: '#e6b84a', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, axisLabelColor: '#e6b84a', axisLabelTextColor: '#000000', title: '' })); return () => { if (api.current) ls.forEach((l) => a.series.removePriceLine(l)); }; }, [alerts]);
  // The trades open at the person's own broker: where they got in, the stop and the target. Drawn again only when a level moves, not on every price.
  const tradeKey = (trades ?? []).map((t) => [t.id, t.side, t.lots, t.entry, t.sl, t.tp, t.wait].join(':')).join('|');
  useEffect(() => {
    const a = api.current; if (!a || !trades?.length) return; const names: Array<{ price: number; text: string; color: string }> = [];
    const line = (price: number, color: string, text: string, style: LineStyle) => { names.push({ price, text, color }); return a.series.createPriceLine({ price, color: `${color}99`, lineWidth: 1, lineStyle: style, axisLabelVisible: true, axisLabelColor: color, axisLabelTextColor: '#000000', title: '' }); };
    // A stop that sits on another waiting order's price is one level: the order's line says it.
    const onOrder = (t: { id: string; entry: number; sl: number | null; wait?: boolean }) => !!t.wait && t.sl !== null && trades.some((x) => x.id !== t.id && x.wait && Math.abs(x.entry - t.sl!) < Math.abs(t.entry - t.sl!) * 0.15);
    const ls = trades.slice(0, 12).flatMap((t) => [line(t.entry, '#ffffff', `${t.side === 'long' ? 'Buy' : 'Sell'}${t.wait ? ' stop' : ''} ${t.lots}`, t.wait ? LineStyle.LargeDashed : LineStyle.Solid), ...(t.sl && !onOrder(t) ? [line(t.sl, '#ff6b6b', 'Stop', LineStyle.Dashed)] : []), ...(t.tp ? [line(t.tp, '#3ecf8e', 'Target', LineStyle.Dashed)] : [])]);
    const show = (n: typeof names) => { a.prim.props = { ...a.prim.props, names: n }; a.prim.requestUpdate(); }; show(names);
    return () => { if (api.current) { ls.forEach((l) => a.series.removePriceLine(l)); show([]); } };
  }, [tradeKey]);
  // Charts side by side point at the same moment.
  useEffect(() => {
    const a = api.current; if (!a || !link) return; const move = (p: { sourceEvent?: unknown; time?: unknown }) => { if (p.sourceEvent) point(link, p.time === undefined ? null : Number(p.time) * 1000); }; a.chart.subscribeCrosshairMove(move as never);
    const leave = () => point(link, null); host.current!.addEventListener('pointerleave', leave); const h = host.current!;
    const off = onPoint((t, from) => { if (from === link || !api.current) return; const cs = latest.current.candles; if (t === null || !cs.length || t < cs[0]!.time) { a.chart.clearCrosshairPosition(); return; } let lo = 0, hi = cs.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (cs[m]!.time <= t) lo = m; else hi = m - 1; } a.chart.setCrosshairPosition(cs[lo]!.close, toTime(cs[lo]!.time), a.series); });
    return () => { off(); h.removeEventListener('pointerleave', leave); try { a.chart.unsubscribeCrosshairMove(move as never); } catch { /* the chart is gone */ } };
  }, [link]);
  // Go to a date, and take a picture.
  useEffect(() => {
    if (!draw) return; setMain({ first: () => latest.current.candles[0]?.time ?? null, shot: () => { try { return api.current?.chart.takeScreenshot(true) ?? null; } catch { return null; } },
      show: (from, to) => { const a = api.current, cs = latest.current.candles; if (!a || !cs.length) return; const ix = (t: number) => { const i = cs.findIndex((c) => c.time >= t); return i < 0 ? cs.length - 1 : i; }; const i = ix(from), j = to >= cs[cs.length - 1]!.time ? cs.length + 4 : ix(to); a.chart.timeScale().setVisibleLogicalRange({ from: i, to: Math.max(j, i + 5) }); } }); return () => setMain(null);
  }, [!!draw]); // eslint-disable-line react-hooks/exhaustive-deps

  const ui = useDrawInteraction(host, api, latest, draw, digits, main && saved.profile);
  const st = useStudySeries(api, host, candles, studies?.list, digits, TF_MS[tf], usePineRuns(), chartId, brick);
  // barcolor() in a script recolours the candles themselves.
  tintRef.current = st.tint; const tinted = useRef(false);
  useEffect(() => { const a = api.current; if (!a || (!st.tint && !tinted.current) || !candles.length || over.current.s) return; tinted.current = !!st.tint; const lb = a.liveBar, lastT = candles[candles.length - 1]!.time; a.series.setData(candles.map((c) => paint(lb?.time === c.time ? lb : c))); if (lb && lb.time > lastT) a.series.update(paint(lb)); a.top = Math.max(lastT, lb?.time ?? 0); }, [st.tint]); // eslint-disable-line react-hooks/exhaustive-deps
  const box = host.current ? { w: host.current.clientWidth, h: host.current.clientHeight } : { w: 600, h: 400 };
  return <div ref={host} className={`chart${draw && draw.tool !== 'cursor' ? ' drawing' : ''}`} data-testid="chart">
    {!!draw && <div className="scalebar" role="group" aria-label="Price scale">{(mt5 ? [] : [['percent', '%', 'Percent scale'], ['log', 'log', 'Log scale']] as Array<['percent' | 'log', string, string]>).map(([k, t, name]) => <button key={k} className={scale === k ? 'on' : ''} aria-pressed={scale === k} aria-label={name} title={name} onClick={() => setLook({ scale: scale === k ? 'normal' : k })}>{t}</button>)}{!(mt5 && autoFit) && <button className={autoFit ? 'on' : ''} aria-pressed={autoFit} aria-label="Fit price" title="Fit the price to the screen" onClick={() => fit(!autoFit)}>auto</button>}</div>}
    {head?.(st.hover === null || brick ? candles[candles.length - 1] ?? null : candles[st.hover] ?? null, (st.hover === null || brick ? candles[candles.length - 2] : candles[st.hover - 1]) ?? null)}
    {studies && <StudyLegend boxes={st.boxes} hover={st.hover} studies={studies} n={candles.length} />}
    {st.tables.length > 0 && <PineTables list={st.tables} />}
    {draw?.selected && !draw.hidden && <ObjectBar d={draw.selected} draw={draw} barMs={TF_MS[tf]} onAlert={onAlert} />}
    {draw && draw.tool !== 'cursor' && <div className="drawhint" role="status">{toolHint(draw.tool)}<button onClick={() => draw.setTool('cursor')}>Esc</button></div>}
    {ui.radial && <RadialMenu x={ui.radial.x} y={ui.radial.y} price={ui.radial.pt.p} digits={digits} tools={ring} bounds={box} onPick={ui.pickFromRadial} onClose={ui.closeRadial} />}
  </div>;
}

const toolHint = (t: ToolId) => { const d = toolOf(t); return `${d.name}: ${d.hint}`; };
