import { describe, expect, it } from 'vitest';
import type { Candle } from '@bwenge/engine';
import { DEFAULT_STYLE, handles, hits, parseDrawings, render, toolOf, TOOLS, type DrawTool, type UserDrawing, type View } from './tools.js';
import { profile } from './toolsMore.js';
import { brickSize, kagi, lineBreak, pointFigure, rangeBars, renko } from './bricks.js';
import { EXAMPLE, runScript, ScriptError } from './script.js';
import { parseGrid } from './grid.js';
import { trade } from './useReplay.js';
import { csv, readLists, readTemplates } from './kept.js';
import { around } from '../components/pro/Bars.js';
import { heat, sortRows } from '../components/pro/Screener.js';

const M = 900_000, T0 = Date.UTC(2026, 11, 7), cs: Candle[] = Array.from({ length: 300 }, (_, i) => { const o = 2400 + Math.sin(i / 9) * 20 + i * 0.05, c = 2400 + Math.sin((i + 1) / 9) * 20 + (i + 1) * 0.05; return { time: T0 + i * M, open: o, high: Math.max(o, c) + 1, low: Math.min(o, c) - 1, close: c, volume: 5 + (i % 7) }; });
const view = { toX: (t: number) => (t - T0) / M * 4, toY: (p: number) => (2450 - p) * 6, width: 1200, height: 600, barMs: M, digits: 2, bars: cs } as unknown as View;

describe('every drawing tool', () => {
  const tools = TOOLS.filter((t) => t.id !== 'cursor');
  it('has its own name', () => expect(new Set(tools.map((t) => t.name)).size).toBe(tools.length));
  it.each(tools.map((t) => [t.id as DrawTool]))('%s draws finite shapes, can be picked, moved and stored', (tool) => {
    const n = tool === 'long' || tool === 'short' ? 3 : Math.max(toolOf(tool).anchors, 1), free = tool === 'brush' || tool === 'highlighter', z = [2405, 2422, 2410, 2430, 2404, 2418, 2399], d: UserDrawing = { id: 'x', tool, pts: Array.from({ length: Math.max(n, tool === 'path' || tool === 'polygon' || tool === 'brush' || tool === 'highlighter' ? 4 : n) }, (_, i) => ({ t: T0 + (40 + i * 25) * M, p: z[i % 7]! })), style: DEFAULT_STYLE, text: 'a' };
    const ps = render(d, view, true); expect(ps.length).toBeGreaterThan(0); expect(JSON.stringify(ps, (_, v) => (typeof v === 'number' && !Number.isFinite(v) ? 'BAD' : v))).not.toContain('BAD');
    const h = handles(d, view); expect(h.length > 0).toBe(!free); let hit = false; for (let x = 0; x < 1200 && !hit; x += 4) for (let y = 0; y < 600 && !hit; y += 4) hit = hits(d, view, x, y); expect(hit).toBe(true);
    expect(parseDrawings(JSON.parse(JSON.stringify([d])))).toEqual([d]); expect(render({ ...d, pts: d.pts.map((q) => ({ ...q, p: 2405 })) }, view).length).toBeGreaterThanOrEqual(0);
  });
  it('volume by price adds up to all the volume', () => { const p = profile(cs, 24)!; expect([...p.up, ...p.down].reduce((a, b) => a + b, 0)).toBeCloseTo(cs.reduce((a, c) => a + c.volume!, 0), 3); });
});
describe('charts without time', () => {
  it('renko bricks are all the same size and only turn after two', () => { const b = renko(cs, 5); expect(b.length).toBeGreaterThan(5); for (const x of b) expect(Math.abs(x.close - x.open)).toBeCloseTo(5); for (let i = 1; i < b.length; i++) { const u = b[i]!.close > b[i]!.open, was = b[i - 1]!.close > b[i - 1]!.open; expect(b[i]!.open).toBeCloseTo(u === was ? b[i - 1]!.close : b[i - 1]!.open); } });
  it('range bars never grow past their range, and every kind keeps time in order', () => { const s = brickSize(cs); expect(s).toBeGreaterThan(0); for (const r of rangeBars(cs, 5)) expect(r.high - r.low).toBeLessThanOrEqual(5.0001); for (const b of [renko(cs, 5), lineBreak(cs), rangeBars(cs, 5), kagi(cs, 5), pointFigure(cs, 2)]) { expect(b.length).toBeGreaterThan(2); for (let i = 1; i < b.length; i++) expect(b[i]!.time).toBeGreaterThan(b[i - 1]!.time); } });
});
describe('scripts', () => {
  const line = (code: string) => { try { runScript(code, cs); return null; } catch (e) { return e instanceof ScriptError ? e.line : -1; } };
  it('runs the example, with its trades', () => { const o = runScript(EXAMPLE, cs); expect(o.plots.length).toBeGreaterThanOrEqual(2); expect(o.test!.trades).toBeGreaterThan(2); expect(o.plots[0]!.values).toHaveLength(300); });
  it('does the arithmetic', () => { const o = runScript('x = (close - close[1]) * 2\nplot(x > 0 ? 1 : -1)\nplot(sma(close, 2))', cs); expect(o.plots[0]!.values[50]).toBe(cs[50]!.close > cs[49]!.close ? 1 : -1); expect(o.plots[1]!.values[50]).toBeCloseTo((cs[50]!.close + cs[49]!.close) / 2); });
  it('says which line is wrong, and reaches nothing outside', () => { expect(line('a = 1\nplot(b)')).toBe(2); expect(line('plot(close')).toBe(1); for (const bad of ['constructor', 'window.alert(1)', 'plot(constructor)', 'plot(__proto__)', 'fetch("x")', 'plot(toString(1))', 'plot(sma(close, close))']) expect(line(bad), bad).toBeGreaterThan(0); });
  it('stops a script that asks for too much', () => { const t = performance.now(); line(Array.from({ length: 400 }, (_, i) => `a${i} = sma(close, 500)`).join('\n')); line(`plot(${'('.repeat(5000)}1`); expect(performance.now() - t).toBeLessThan(3000); });
});
describe('the rest', () => {
  it('reads any saved layout', () => { expect(parseGrid('{bad').id).toBe('1'); expect(parseGrid('{"id":"4","active":9,"panes":[{"symbol":"NOPE","tf":"H1"},{"symbol":"BTCUSD","tf":"D1"}]}')).toMatchObject({ id: '4', active: 0 }); expect(parseGrid('{"id":"4","panes":[{"symbol":"BTCUSD","tf":"D1"}]}').panes[0]).toEqual({ symbol: 'BTCUSD', tf: 'D1' }); expect(parseGrid('{"id":"constructor"}').panes).toHaveLength(8); });
  it('counts practice trades', () => { let p = trade({ side: 0, at: 0, done: [] }, 1, 100); p = trade(p, -1, 110); expect(p.done[0]).toBeCloseTo(10); p = trade(p, 0, 99); expect(p.done[1]).toBeCloseTo(10); expect(p.side).toBe(0); });
  it('exports candles and reads saved lists', () => { expect(csv(cs.slice(0, 1)).split('\n')).toHaveLength(2); expect(readLists([{ name: 'A', ids: ['BTCUSD', 'NOPE'] }, 5])).toEqual([{ name: 'A', ids: ['BTCUSD'] }]); expect(readTemplates('x')).toEqual([]); });
  it('goes to a far date with candles large enough to get there', () => { const now = Date.UTC(2026, 11, 20); expect(around(now - 3_600_000 * 5, 'M5', now).tf).toBe('M5'); expect(around(Date.UTC(2024, 0, 1), 'M5', now).tf).toBe('D1'); });
  it('sorts with missing values last and colours by size', () => { const r = (id: string, change: number | null) => ({ id, change, price: 1, tech: null }) as never; expect(sortRows([r('BTCUSD', null), r('XAUUSD', 1), r('ETHUSD', 3)], 'change', true).map((x) => x.id)).toEqual(['ETHUSD', 'XAUUSD', 'BTCUSD']); expect(heat(null, 3)).toBe('#111'); expect(heat(3, 3)).not.toBe(heat(1, 3)); });
});
