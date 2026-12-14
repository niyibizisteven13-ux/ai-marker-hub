import { describe, expect, it } from 'vitest';
import { nearestTimeframe, parseCsv, parseTime } from '../src/csv.js';

const T = Date.UTC(2024, 0, 2, 0, 0);
describe('parseTime', () => {
  it('reads ISO, MT5, Dukascopy and epoch formats as UTC', () => {
    expect(parseTime('2024-01-02T00:00:00Z')).toBe(T); expect(parseTime('2024-01-02 00:00:00')).toBe(T); expect(parseTime('2024.01.02', '00:00:00')).toBe(T);
    expect(parseTime('02.01.2024 00:00:00.000')).toBe(T); expect(parseTime(String(T / 1000))).toBe(T); expect(parseTime(String(T))).toBe(T);
    expect(parseTime('2024-01-02T02:00:00+02:00')).toBe(T); expect(parseTime('nonsense')).toBeNaN();
  });
});
describe('parseCsv', () => {
  it('reads a plain header file', () => {
    const r = parseCsv('time,open,high,low,close,volume\n2024-01-02 00:00:00,2060,2061,2059,2060.5,10\n2024-01-02 00:05:00,2060.5,2062,2060,2061,12\n2024-01-02 00:10:00,2061,2063,2060.5,2062,9');
    expect(r.candles).toHaveLength(3); expect(r.candles[0]).toEqual({ time: T, open: 2060, high: 2061, low: 2059, close: 2060.5, volume: 10 });
    expect(r.report).toMatchObject({ kept: 3, timeframe: 'M5', skippedUnreadable: 0 });
  });
  it('reads a MetaTrader 5 export (tab separated, split date and time, angle-bracket header)', () => {
    const r = parseCsv('<DATE>\t<TIME>\t<OPEN>\t<HIGH>\t<LOW>\t<CLOSE>\t<TICKVOL>\t<VOL>\t<SPREAD>\n2024.01.02\t00:00:00\t2060\t2061\t2059\t2060.5\t100\t0\t25\n2024.01.02\t00:15:00\t2060.5\t2062\t2060\t2061\t90\t0\t25\n2024.01.02\t00:30:00\t2061\t2063\t2061\t2062\t80\t0\t25\n');
    expect(r.candles.map((c) => c.time)).toEqual([T, T + 900_000, T + 1_800_000]); expect(r.candles[1]!.close).toBe(2061); expect(r.candles[0]!.volume).toBe(100); expect(r.report.timeframe).toBe('M15');
  });
  it('reads Dukascopy style files', () => {
    const r = parseCsv('Gmt time,Open,High,Low,Close,Volume\n02.01.2024 00:00:00.000,2060,2061,2059,2060.5,1.5\n02.01.2024 01:00:00.000,2060.5,2062,2060,2061,2.5\n02.01.2024 02:00:00.000,2061,2063,2061,2062,3.5');
    expect(r.candles[1]!.time).toBe(T + 3_600_000); expect(r.report.timeframe).toBe('H1');
  });
  it('reads header-less MT4 files and semicolon files', () => {
    expect(parseCsv('2024.01.02,00:00,2060,2061,2059,2060.5,10\n2024.01.02,00:15,2060.5,2062,2060,2061,10').candles).toHaveLength(2);
    expect(parseCsv('time;open;high;low;close\n2024-01-02 00:00:00;2060,5;2061;2059;2060\n').candles[0]!.open).toBe(2060.5);
  });
  it('applies a clock offset so broker time becomes UTC', () => {
    const r = parseCsv('time,open,high,low,close\n2024-01-02 02:00:00,1,2,1,2', { utcOffsetMinutes: 120 }); expect(r.candles[0]!.time).toBe(T);
  });
  it('sorts, removes duplicates, skips unreadable rows and repairs impossible candles, and says so', () => {
    const r = parseCsv(['time,open,high,low,close', '2024-01-02 00:10:00,10,11,9,10', '2024-01-02 00:00:00,10,11,9,10', '2024-01-02 00:00:00,10,11,9,10.5', 'garbage,1,2,3,4', '2024-01-02 00:05:00,10,9,9.5,12', '2024-01-02 00:15:00,0,1,0,1'].join('\n'));
    expect(r.candles.map((c) => c.time)).toEqual([T, T + 300_000, T + 600_000]);
    expect(r.report).toMatchObject({ rows: 6, kept: 3, skippedUnreadable: 2, skippedDuplicate: 1, reordered: true, repairedOhlc: 1 });
    expect(r.candles[1]).toMatchObject({ high: 12, low: 9.5 }); // high and low widened to contain open and close
  });
  it('does not call a normal weekend a gap, but flags a real hole', () => {
    const h = (iso: string) => `${iso},1,2,1,2`; const rows = ['time,open,high,low,close', h('2024-01-05 20:00:00'), h('2024-01-05 21:00:00'), h('2024-01-07 23:00:00'), h('2024-01-08 00:00:00'), h('2024-01-08 01:00:00'), h('2024-01-08 02:00:00'), h('2024-01-08 12:00:00'), h('2024-01-08 13:00:00')];
    expect(parseCsv(rows.join('\n')).report.unexpectedGaps).toBe(1);
  });
  it('empty input is empty, not an error', () => { expect(parseCsv('').candles).toEqual([]); expect(parseCsv('time,open,high,low,close\n').candles).toEqual([]); });
  it('nearestTimeframe maps spacing to a timeframe', () => { expect(nearestTimeframe(300_000)).toBe('M5'); expect(nearestTimeframe(3_600_000)).toBe('H1'); expect(nearestTimeframe(600_000)).toBe('M10'); expect(nearestTimeframe(1_800_000)).toBe('M30'); expect(nearestTimeframe(420_000)).toBeNull(); });
});

import { toCsv } from '../src/csv.js';
describe('toCsv', () => {
  it('writes candles that parseCsv reads back exactly', () => {
    const c = [{ time: Date.UTC(2024, 0, 2), open: 2060, high: 2061.5, low: 2059.25, close: 2060.5, volume: 10 }, { time: Date.UTC(2024, 0, 2, 0, 5), open: 2060.5, high: 2062, low: 2060, close: 2061, volume: 12 }];
    const back = parseCsv(toCsv(c)); expect(back.candles).toEqual(c); expect(back.report.skippedUnreadable).toBe(0);
    expect(toCsv([{ time: 0, open: 1, high: 2, low: 1, close: 2 }]).split('\n')[0]).toBe('time,open,high,low,close');
  });
});
