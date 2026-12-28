import { describe, expect, it } from 'vitest';
import { mergeDrawings, parseDrawCommand } from './drawcmd.js';

const P = 48000, run = (t: string) => parseDrawCommand(t, P) as any;
describe('instant drawing commands', () => {
  it('a line at a price, with thousands commas, a name, or several at once', () => {
    expect(run('draw a line at 48,500')).toMatchObject({ kind: 'add', marks: [{ kind: 'level', price: 48500, label: '' }], reply: 'Drew a line at 48,500.00.' }); expect(run('Draw support at 47000.5')).toMatchObject({ marks: [{ kind: 'level', price: 47000.5, label: 'Support' }] });
    expect(run('please draw resistance line at 49000')).toMatchObject({ marks: [{ price: 49000, label: 'Resistance' }] }); expect(run('mark lines at 47000, 48000 and 49000').marks.map((m: any) => m.price)).toEqual([47000, 48000, 49000]); expect(run('set stop loss at 47200').marks[0]).toMatchObject({ label: 'Stop' }); expect(run('line at 48100')).toMatchObject({ kind: 'add' });
  });
  it('a zone, a trend line and a Fibonacci with their two prices', () => {
    expect(run('draw a zone from 47,500 to 47,800')).toMatchObject({ marks: [{ kind: 'zone', low: 47500, high: 47800 }] }); expect(run('draw a demand zone between 47800 and 47500').marks[0]).toMatchObject({ low: 47500, high: 47800 });
    expect(run('draw a trend line from 47000 to 48000 over 50 bars').marks[0]).toMatchObject({ kind: 'trend', fromBars: 50, fromPrice: 47000, toBars: 2, toPrice: 48000, extend: true }); expect(run('draw trendline from 47000 to 48000').marks[0]).toMatchObject({ fromBars: 40 });
    expect(run('draw fibonacci from 46000 to 48500').marks[0]).toMatchObject({ kind: 'fib', fromPrice: 46000, toPrice: 48500 });
  });
  it('clears with a plain command, and only a plain one', () => {
    for (const t of ['clear', 'clear all drawings', 'remove all lines', 'delete everything', 'wipe the chart', 'Clear my drawings!']) expect(run(t)).toMatchObject({ kind: 'clear' });
    for (const t of ['remove the risk from my plan', 'clear skies today?', 'delete the last trade']) expect(run(t)).toBeNull();
  });
  it('refuses a price far from the market or a flat zone/fib, instead of drawing nonsense', () => {
    expect(run('draw a line at 90,000')).toMatchObject({ kind: 'refuse' }); expect(run('draw a line at 90,000').reply).toContain('far from the current price (48,000.00)'); expect(run('draw a zone from 100 to 200')).toMatchObject({ kind: 'refuse' }); expect(run('draw a zone from 47500 to 47500')).toMatchObject({ kind: 'refuse' }); expect(run('draw fib from 47000 to 47001')).toMatchObject({ kind: 'refuse' });
  });
  it('leaves questions and analysis requests to the agent, and does nothing without a price', () => {
    for (const t of ['is 48000 a good line to buy at?', 'what do you think of the support at 47000', 'analyse the market', 'where is resistance?', 'draw zones', 'show me the entry', '']) expect(run(t)).toBeNull(); expect(parseDrawCommand('draw a line at 48000', null)).toBeNull();
  });
  it('merges new drawings into the old ones without doubles, newest last, capped', () => {
    const l = (price: number, id = `ai-${price}`) => ({ type: 'line', id, kind: 'support', timeframe: 'M15', price, from: 0, to: null, label: '' }) as never;
    expect(mergeDrawings([l(1), l(2)], [l(2, 'new'), l(3)]).map((d: any) => d.price)).toEqual([1, 2, 3]); expect(mergeDrawings(Array.from({ length: 40 }, (_, i) => l(i + 1)), [l(99)])).toHaveLength(40); expect(mergeDrawings(Array.from({ length: 40 }, (_, i) => l(i + 1)), [l(99)]).at(-1)).toMatchObject({ price: 99 });
  });
  it('never takes a number out of an address or a word for a price', () => {
    for (const t of ['can you set entry and put an alert at my email joe13@example.com', 'set entry 13abc', 'put a line at joe47000@example.com', 'set an alert at 48500', 'set entry and email me']) expect([t, run(t)]).toEqual([t, null]);
    expect(run('draw a line at 48,500')).toMatchObject({ kind: 'add' });
  });
});
