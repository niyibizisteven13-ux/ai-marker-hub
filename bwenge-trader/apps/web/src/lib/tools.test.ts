import { describe, expect, it } from 'vitest';
import { DEFAULT_STYLE, addTo, clearBook, degenerate, emptyBook, follow, handles, hits, logicalToTime, moveHandle, parseDrawings, pick, pickHandle, place, positionStats, redo, removeFrom, render, shift, snap, start, timeToLogical, toEngine, undo, type View } from './tools.js';

const M = 900_000, T0 = Date.UTC(2026, 11, 7);
// 10 candles on Friday, a weekend gap, 10 more on Monday.
const times = [...Array.from({ length: 10 }, (_, i) => T0 + i * M), ...Array.from({ length: 10 }, (_, i) => T0 + 3 * 86_400_000 + i * M)];
/** A plain view: 10 px per minute of time from T0, 1 px per price unit (y grows downwards from 3000). */
const view: View = { toX: (t) => (t - T0) / 60_000, toY: (p) => 3000 - p, width: 800, height: 600, barMs: M, digits: 2 };

describe('time on the chart', () => {
  it('maps times to candle positions and back, through weekend gaps and beyond the last candle', () => {
    expect(timeToLogical(times, M, times[3]!)).toBe(3);
    expect(timeToLogical(times, M, times[3]! + M / 2)).toBeCloseTo(3.5);
    expect(timeToLogical(times, M, times[9]! + M / 2)).toBeCloseTo(9.5); // half a candle into the gap
    expect(timeToLogical(times, M, times[9]! + 86_400_000)).toBe(10); // deep in the weekend: on the Monday candle
    expect(timeToLogical(times, M, times[19]! + 5 * M)).toBe(24); // the future, at the timeframe's pace
    expect(timeToLogical(times, M, times[0]! - 2 * M)).toBe(-2);
    for (const l of [-3, 0, 2.5, 9.25, 12, 19, 30]) expect(timeToLogical(times, M, logicalToTime(times, M, l))).toBeCloseTo(l);
  });
});

describe('drawing tools', () => {
  it('places a two-point tool click by click, and ignores a click that did not drag', () => {
    let d = start('trend', { t: T0, p: 2400 }, DEFAULT_STYLE, 5, M); expect(d.pts).toHaveLength(2);
    d = follow(d, { t: T0 + 10 * 60_000, p: 2410 }); expect(d.pts[1]).toEqual({ t: T0 + 600_000, p: 2410 });
    const r = place(d, { t: T0 + 20 * 60_000, p: 2420 }); expect(r.done).toBe(true); expect(r.d.pts[1]!.p).toBe(2420);
    expect(degenerate(start('trend', { t: T0, p: 2400 }, DEFAULT_STYLE, 5, M), view)).toBe(true); expect(degenerate(r.d, view)).toBe(false);
  });
  it('a channel needs three clicks', () => {
    let d = start('channel', { t: T0, p: 2400 }, DEFAULT_STYLE, 5, M); let r = place(d, { t: T0 + 600_000, p: 2410 }); expect(r.done).toBe(false); expect(r.d.pts).toHaveLength(3);
    d = r.d; r = place(d, { t: T0 + 300_000, p: 2390 }); expect(r.done).toBe(true);
    const segs = render(r.d, view).filter((q) => q.k === 'seg'); expect(segs).toHaveLength(3); // the line, its parallel and the middle
  });
  it('a long position starts 1:2 and stays a valid long while its handles are dragged', () => {
    const d = start('long', { t: T0, p: 2400 }, DEFAULT_STYLE, 5, M); expect(positionStats(d)).toMatchObject({ entry: 2400, stop: 2395, target: 2410, rr: 2, valid: true });
    const s = start('short', { t: T0, p: 2400 }, DEFAULT_STYLE, 5, M); expect(positionStats(s)).toMatchObject({ stop: 2405, target: 2390, rr: 2 });
    let m = moveHandle(d, 1, { t: T0, p: 2405 }); expect(m.pts[1]!.p).toBe(2400); // a stop above a long's entry is held at the entry
    m = moveHandle(d, 2, { t: T0, p: 2430 }); expect(positionStats(m).rr).toBe(6);
    m = moveHandle(d, 3, { t: T0 + 40 * M, p: 0 }); expect(m.pts[1]!.t).toBe(T0 + 40 * M); expect(m.pts[2]!.t).toBe(T0 + 40 * M);
    const labels = render(d, view).filter((q) => q.k === 'text').map((q) => (q as { text: string }).text).join(' | '); expect(labels).toContain('R:R 2.00'); expect(labels).toContain('Target 2410.00');
  });
  it('a Fibonacci retracement draws its levels with prices; the extension projects past the swing', () => {
    const f = { ...start('fib', { t: T0, p: 2400 }, DEFAULT_STYLE, 5, M), pts: [{ t: T0, p: 2400 }, { t: T0 + 600_000, p: 2500 }] };
    const texts = render(f, view).filter((q) => q.k === 'text').map((q) => (q as { text: string }).text); expect(texts).toContain('0.618 (2438.20)'); expect(texts).toContain('1 (2400.00)');
    const e = { ...f, tool: 'fibext' as const }; expect(render(e, view).filter((q) => q.k === 'text').map((q) => (q as { text: string }).text)).toContain('1.618 (2561.80)');
  });
  it('hit-tests lines, shapes and handles, newest first', () => {
    const line = { ...start('trend', { t: T0, p: 2400 }, DEFAULT_STYLE, 5, M), pts: [{ t: T0, p: 2400 }, { t: T0 + 6_000_000, p: 2400 }] }; // y=600, x 0..100
    const box = { ...start('rect', { t: T0, p: 2400 }, DEFAULT_STYLE, 5, M), pts: [{ t: T0 + 1_200_000, p: 2410 }, { t: T0 + 3_000_000, p: 2390 }] }; // x 20..50, y 590..610
    expect(hits(line, view, 50, 603)).toBe(true); expect(hits(line, view, 50, 620)).toBe(false); expect(hits(box, view, 30, 600)).toBe(true);
    expect(pick([line, box], view, 30, 600)?.id).toBe(box.id); expect(pick([line, box], view, 300, 300)).toBeNull();
    expect(pickHandle(line, view, 99, 601)).toBe(1); expect(handles(line, view)).toHaveLength(2);
  });
  it('moves a whole drawing, and the magnet snaps to the candle\'s open, high, low or close', () => {
    const d = shift(start('hline', { t: T0, p: 2400 }, DEFAULT_STYLE, 5, M), M, 2.5); expect(d.pts[0]).toEqual({ t: T0 + M, p: 2402.5 });
    const c = { open: 2400, high: 2410, low: 2395, close: 2405 };
    expect(snap({ t: T0, p: 2409 }, c, view.toY, view.toY(2409)!)).toEqual({ t: T0, p: 2410 }); expect(snap({ t: T0, p: 2450 }, c, view.toY, view.toY(2450)!).p).toBe(2450);
  });
  it('undo and redo every change, and saved drawings are read safely', () => {
    const a = start('hline', { t: T0, p: 2400 }, DEFAULT_STYLE, 5, M), b = start('vline', { t: T0, p: 2400 }, DEFAULT_STYLE, 5, M);
    let k = addTo(addTo(emptyBook(), a), b); k = removeFrom(k, a.id); expect(k.items.map((x) => x.id)).toEqual([b.id]);
    k = undo(k); expect(k.items).toHaveLength(2); k = undo(undo(k)); expect(k.items).toHaveLength(0); k = redo(k); expect(k.items).toHaveLength(1); k = clearBook(k); expect(k.items).toHaveLength(0); expect(undo(k).items).toHaveLength(1);
    const back = parseDrawings(JSON.parse(JSON.stringify([a, { tool: 'nope', pts: [] }, { ...b, style: { color: 'red;x', width: 9 } }, { tool: 'trend', pts: [{ t: 1, p: 'x' }] }])));
    expect(back.map((x) => x.tool)).toEqual(['hline', 'vline']); expect(back[1]!.style).toEqual({ color: DEFAULT_STYLE.color, width: 2, dash: 'solid' });
  });
  it('turns drawings into the chart memory\'s own drawing types', () => {
    expect(toEngine(start('hline', { t: T0, p: 2400 }, DEFAULT_STYLE, 5, M), 'M15')).toMatchObject({ type: 'line', price: 2400 });
    expect(toEngine({ ...start('fib', { t: T0, p: 2400 }, DEFAULT_STYLE, 5, M), pts: [{ t: T0, p: 2400 }, { t: T0 + M, p: 2500 }] }, 'M15')).toMatchObject({ type: 'fib', p1: 2400, p2: 2500 });
    expect(toEngine(start('long', { t: T0, p: 2400 }, DEFAULT_STYLE, 5, M), 'M15')).toBeNull();
  });
});
