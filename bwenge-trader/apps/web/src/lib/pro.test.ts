import { describe, expect, it } from 'vitest';
import type { Candle, PineInput } from '@bwenge/engine';
import { DEFAULT_STYLE, handles, hits, parseDrawings, render, toolOf, TOOLS, type DrawTool, type UserDrawing, type View } from './tools.js';
import { profile } from './toolsMore.js';
import { brickSize, kagi, lineBreak, pointFigure, rangeBars, renko } from './bricks.js';
import { EXAMPLES, NEW_INDICATOR, NEW_STRATEGY } from './pineExamples.js';
import { runJob } from './pine.worker.js';
import { marketOf } from './pine.js';
import { titleOf } from './dock.js';
import { fromPine } from './studies.js';
import { thin } from '../components/pine/Tester.js';
import { joinLevels } from './book.js';
import { layDesk, readWorkspaces, takeDesk } from './workspaces.js';
import { scriptAlerts } from '../components/pro/Alerts.js';
import { fit } from '../components/pine/ScriptSettings.js';
import { parseGrid } from './grid.js';
import { trade } from './useReplay.js';
import { closedBy, join, pageAt, startAt } from './tape.js';
import { btTf } from './useBacktest.js';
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
  const job = (code: string, inputs?: Record<string, string | number | boolean>) => runJob({ id: 1, code, candles: cs, opts: { barMs: M, symbol: 'XAUUSD', mintick: 0.01, ...(inputs ? { inputs } : {}) }, data: {} });
  it.each([...EXAMPLES, { name: 'New indicator', code: NEW_INDICATOR }, { name: 'New strategy', code: NEW_STRATEGY }].map((e) => [e.name, e.code]))('the script "%s" runs', (name, code) => { const r = job(code); expect(r.error).toBeUndefined(); expect(r.out!.plots.length + r.out!.lines.length).toBeGreaterThan(0); expect(titleOf(code).length).toBeGreaterThan(3); if (name.startsWith('Trend') || name === 'New strategy') { expect(r.out!.report!.all.trades).toBeGreaterThan(0); expect(r.out!.report!.fees).toBeGreaterThan(0); expect(r.out!.report!.equity).toHaveLength(300); } });
  it('says which line is wrong and never throws', () => { expect(job('//@version=6\nindicator("A")\nplot(b)').error).toMatchObject({ line: 3 }); expect(job('').out ?? job('').error).toBeTruthy(); });
  it('puts its lines under the right candles when older ones were loaded since', () => { const r = runJob({ id: 1, code: NEW_INDICATOR, candles: cs.slice(100), opts: { barMs: M }, data: {} }), o = fromPine({ out: r.out!, candles: cs.slice(100) }, cs, 2, false); expect(o.plots[0]!.values).toHaveLength(300); expect(o.plots[0]!.values[50]).toBeNull(); expect(o.plots[0]!.values[299]).toBeCloseTo(r.out!.plots[0]!.values[199]!); expect(fromPine({ error: { line: 3, text: 'no' }, candles: cs }, cs, 2, false)).toMatchObject({ bad: true, note: 'Line 3: no' }); });
  it('knows the market a script names', () => { expect(marketOf('BINANCE:ETHUSDT', 'XAUUSD')).toBe('ETHUSD'); expect(marketOf('', 'XAUUSD')).toBe('XAUUSD'); expect(marketOf('FOO:BAR', 'XAUUSD')).toBeNull(); });
  it('settings stay inside what the script allows', () => { const i = { key: 'a', title: 'A', type: 'int', def: 20, value: 20, min: 1, max: 50 } as PineInput; expect(fit(i, '0')).toBe(1); expect(fit(i, '900')).toBe(50); expect(fit(i, '7.9')).toBe(7); expect(fit(i, '')).toBe(20); const code = NEW_INDICATOR, key = job(code).out!.inputs[0]!.key; expect(job(code, { [key]: 5 }).out!.plots[0]!.values[299]).not.toBe(job(code).out!.plots[0]!.values[299]); });
  it('a long equity line keeps its highest and lowest', () => { const v = Array.from({ length: 5000 }, (_, i) => Math.sin(i / 40)); v[2345] = 9; v[3456] = -9; const k = thin(v, 400); expect(k.length).toBeLessThan(420); expect(k).toContain(2345); expect(k).toContain(3456); expect(k[0]).toBe(0); expect(k.at(-1)).toBe(4999); expect([...k].sort((a, b) => a - b)).toEqual(k); });
});
describe('the desk', () => {
  it('keeps a workspace and puts it back, without touching money settings', () => {
    const m = new Map([['bwenge.symbol.v1', 'BTCUSD'], ['bwenge.settings.v1', '{"accountSize":5000,"entryTf":"H1"}'], ['bwenge.stars.v1', '[]']]), st = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    const w = readWorkspaces([{ name: 'A', tf: 'H4', keys: { ...takeDesk(st), 'bwenge.settings.v1': '{}', evil: 'x' } }, { name: '' }, 5]); expect(w).toHaveLength(1); expect(Object.keys(w[0]!.keys)).toEqual(['bwenge.symbol.v1']);
    m.set('bwenge.symbol.v1', 'XAUUSD'); m.set('bwenge.look.v1', '{}'); layDesk(w[0]!, st); expect(m.get('bwenge.symbol.v1')).toBe('BTCUSD'); expect(m.has('bwenge.look.v1')).toBe(false); expect(JSON.parse(m.get('bwenge.settings.v1')!)).toEqual({ accountSize: 5000, entryTf: 'H4' }); expect(m.has('bwenge.stars.v1')).toBe(true);
  });
  it('joins order book prices without making them look better', () => { expect(joinLevels([[100.4, 1], [100.1, 2], [99.9, 3]], 1, false)).toEqual([[100, 3], [99, 3]]); expect(joinLevels([[100.1, 1], [100.9, 2], [101, 1]], 1, true)).toEqual([[101, 4]]); expect(joinLevels([[1.07071, 5]], 0.0001, true)).toEqual([[1.0708, 5]]); expect(joinLevels([[5, 1]], 0, true)).toEqual([[5, 1]]); });
  it('offers the alerts of scripts on the chart', () => { const l = scriptAlerts([{ uid: 'a', id: 'script', code: 'x', name: 'S' }, { uid: 'b', id: 'rsi' }] as never, new Map([['a', { out: { alerts: [{ title: 'Up' }, { title: 'Up' }], report: {} } }]])); expect(l.map((x) => x.title)).toEqual(['Strategy orders', 'Up']); });
});
describe('the rest', () => {
  it('reads any saved layout', () => { expect(parseGrid('{bad').id).toBe('1'); expect(parseGrid('{"id":"4","active":9,"panes":[{"symbol":"NOPE","tf":"H1"},{"symbol":"BTCUSD","tf":"D1"}]}')).toMatchObject({ id: '4', active: 0 }); expect(parseGrid('{"id":"4","panes":[{"symbol":"BTCUSD","tf":"D1"}]}').panes[0]).toEqual({ symbol: 'BTCUSD', tf: 'D1' }); expect(parseGrid('{"id":"constructor"}').panes).toHaveLength(8); });
  it('counts practice trades', () => { let p = trade({ side: 0, at: 0, done: [] }, 1, 100); p = trade(p, -1, 110); expect(p.done[0]).toBeCloseTo(10); p = trade(p, 0, 99); expect(p.done[1]).toBeCloseTo(10); expect(p.side).toBe(0); });
  it('exports candles and reads saved lists', () => { expect(csv(cs.slice(0, 1)).split('\n')).toHaveLength(2); expect(readLists([{ name: 'A', ids: ['BTCUSD', 'NOPE'] }, 5])).toEqual([{ name: 'A', ids: ['BTCUSD'] }]); expect(readTemplates('x')).toEqual([]); });
  it('goes to a far date with candles large enough to get there', () => { const now = Date.UTC(2026, 11, 20); expect(around(now - 3_600_000 * 5, 'M5', now).tf).toBe('M5'); expect(around(Date.UTC(2024, 0, 1), 'M5', now).tf).toBe('D1'); });
  it('sorts with missing values last and colours by size', () => { const r = (id: string, change: number | null) => ({ id, change, price: 1, tech: null }) as never; expect(sortRows([r('BTCUSD', null), r('XAUUSD', 1), r('ETHUSD', 3)], 'change', true).map((x) => x.id)).toEqual(['ETHUSD', 'XAUUSD', 'BTCUSD']); expect(heat(null, 3)).toBe('#111'); expect(heat(3, 3)).not.toBe(heat(1, 3)); });
});

describe('one replay moment for every chart', () => {
  const H = 3_600_000, bar = (time: number) => ({ time, open: 1, high: 1, low: 1, close: 1 });
  it('counts only candles that had closed, so a bigger candle never gives away what came next', () => {
    const h1 = Array.from({ length: 24 }, (_, i) => bar(i * H)), h4 = Array.from({ length: 6 }, (_, i) => bar(i * 4 * H)), at = 10 * H;
    expect(closedBy(h1, at, H)).toBe(10); expect(closedBy(h4, at, 4 * H)).toBe(2); expect(closedBy(h4, 12 * H, 4 * H)).toBe(3); expect(closedBy([], at, H)).toBe(0); expect(closedBy(h1, -1, H)).toBe(0);
  });
  it('asks for a page that reaches past the moment, never past now, and keeps it while replay walks on', () => {
    const now = 100_000 * H, at = 50_000 * H, p = pageAt(at, H, now); expect(p).toBeGreaterThan(at + 299 * H); expect(p).toBeLessThanOrEqual(at + 600 * H); expect(pageAt(at + 5 * H, H, now)).toBe(p); expect(pageAt(now - H, H, now + 5)).toBe(now); expect(p % H).toBe(0);
  });
  it('starts on bigger candles when the small ones do not go back that far, and says where a young market begins', async () => {
    const now = Date.UTC(2026, 11, 26), DAY = 24 * H, first: Record<string, number> = { M15: now - 50 * DAY, H1: now - 200 * DAY, H4: Date.UTC(2025, 11, 22), D1: Date.UTC(2025, 11, 22) }, size: Record<string, number> = { M15: H / 4, H1: H, H4: 4 * H, D1: DAY }, real = globalThis.fetch;
    globalThis.fetch = (async (u: string) => { const q = new URL(u, 'http://x').searchParams, tf = q.get('tf')!, ms = size[tf]!, to = Number(q.get('before')), c: ReturnType<typeof bar>[] = []; for (let t = to - ms; t >= first[tf]! && c.length < 1000; t -= ms) c.unshift(bar(t)); return { ok: true, json: async () => ({ candles: c }) }; }) as never;
    try {
      const jan = Date.UTC(2026, 0, 1), r = await startAt('XAUUSD', 'M15', jan, now); expect(r).toMatchObject({ tf: 'H4', at: jan }); expect(await startAt('XAUUSD', 'M15', now - 10 * DAY, now)).toMatchObject({ tf: 'M15' });
      const old = await startAt('XAUUSD', 'H4', Date.UTC(2021, 0, 1), now); expect(old!.at).toBeGreaterThan(first.D1!);
    } finally { globalThis.fetch = real; }
  });
  it('joins pages without a double or a gap', () => { expect(join([bar(0), bar(H)], [bar(H), bar(2 * H)]).map((c) => c.time)).toEqual([0, H, 2 * H]); const a = [bar(0)]; expect(join(a, [bar(0)])).toBe(a); });
  it('tests on the candles of the chart', () => { expect((['M1', 'M5', 'M30', 'H1', 'H2', 'H4', 'D1'] as const).map(btTf)).toEqual(['M5', 'M5', 'M15', 'H1', 'H1', 'H4', 'H4']); });
});
