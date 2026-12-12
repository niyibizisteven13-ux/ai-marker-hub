import type { Candle, Timeframe } from '@bwenge/engine';
import { TF_MS } from '@bwenge/engine';

export interface CsvOptions {
  /** The file's clock minus UTC, in minutes (for example a broker on UTC+2 exports 120). Default 0 = already UTC. */
  utcOffsetMinutes?: number;
}
export interface CsvReport {
  rows: number; kept: number; skippedUnreadable: number; skippedDuplicate: number; reordered: boolean; repairedOhlc: number;
  /** The candle spacing found in the file, in ms, and the nearest timeframe. */
  stepMs: number | null; timeframe: Timeframe | null; first: number | null; last: number | null;
  /** Gaps longer than 4 steps that are not an ordinary weekend (market closed Friday evening to Sunday evening). */
  unexpectedGaps: number;
}
export interface CsvResult { candles: Candle[]; report: CsvReport }

const num = (s: string | undefined) => { if (s === undefined) return NaN; const t = s.trim().replace(/^"|"$/g, ''); return t === '' ? NaN : Number(t.replace(',', '.')); };

/** Parses one time stamp (or a date + time pair) in any of the usual formats as UTC milliseconds, or NaN. */
export function parseTime(date: string, time?: string): number {
  const d = date.trim().replace(/^"|"$/g, ''), t = (time ?? '').trim().replace(/^"|"$/g, '');
  if (/^\d{9,13}(\.\d+)?$/.test(d) && !t) { const n = Number(d); return n > 1e11 ? Math.round(n) : Math.round(n * 1000); }
  let m = /^(\d{4})[.\-/](\d{2})[.\-/](\d{2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/.exec(t ? `${d} ${t}` : d);
  if (!m) m = null;
  if (m) {
    const ms = m[7] ? Number(m[7].padEnd(3, '0').slice(0, 3)) : 0; let v = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0), ms);
    const z = m[8]; if (z && z !== 'Z') { const sign = z[0] === '-' ? -1 : 1, hh = +z.slice(1, 3), mm = +z.slice(-2); v -= sign * (hh * 60 + mm) * 60_000; }
    return v;
  }
  const dm = /^(\d{2})[.\-/](\d{2})[.\-/](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?)?$/.exec(t ? `${d} ${t}` : d); // dd.mm.yyyy
  if (dm) return Date.UTC(+dm[3]!, +dm[2]! - 1, +dm[1]!, +(dm[4] ?? 0), +(dm[5] ?? 0), +(dm[6] ?? 0), dm[7] ? Number(dm[7].padEnd(3, '0').slice(0, 3)) : 0);
  return NaN;
}

function splitLine(line: string, delim: string): string[] { return delim === ',' ? line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/) : line.split(delim); }
const detectDelimiter = (line: string) => { const c: Array<[string, number]> = [['\t', line.split('\t').length], [';', line.split(';').length], [',', line.split(',').length]]; return c.sort((a, b) => b[1] - a[1])[0]![0]; };

/** The timeframe whose length is nearest to the typical candle spacing. */
export function nearestTimeframe(stepMs: number): Timeframe | null {
  let best: Timeframe | null = null, diff = Infinity;
  for (const tf of Object.keys(TF_MS) as Timeframe[]) { const d = Math.abs(TF_MS[tf] - stepMs); if (d < diff) { diff = d; best = tf; } }
  return best && diff <= TF_MS[best] * 0.2 ? best : null;
}

/**
 * Reads candles from CSV text. Understands comma, semicolon and tab files; headers such as `time,open,high,low,close,volume`,
 * MetaTrader 5 exports (`<DATE> <TIME> <OPEN> …`, `2024.01.02`), Dukascopy (`Gmt time`, `02.01.2024 00:00:00.000`), ISO times and
 * Unix seconds or milliseconds, and header-less six-column files. Rows are sorted, duplicates dropped, and impossible candles
 * (non-positive or non-numeric prices) skipped. A candle whose high or low contradicts its open and close is repaired and counted.
 * Nothing is silently invented: the report says how many rows were skipped or repaired.
 */
export function parseCsv(text: string, opts: CsvOptions = {}): CsvResult {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim() !== '');
  const empty: CsvReport = { rows: 0, kept: 0, skippedUnreadable: 0, skippedDuplicate: 0, reordered: false, repairedOhlc: 0, stepMs: null, timeframe: null, first: null, last: null, unexpectedGaps: 0 };
  if (!lines.length) return { candles: [], report: empty };
  const delim = detectDelimiter(lines[0]!);
  const first = splitLine(lines[0]!, delim).map((h) => h.trim().replace(/^"|"$/g, '').replace(/[<>]/g, '').toLowerCase());
  const hasHeader = first.some((h) => /^(open|high|low|close|date|time|gmt time|timestamp|datetime|local time)$/.test(h));
  const col = (names: string[], fallback: number) => { const i = first.findIndex((h) => names.includes(h)); return hasHeader ? i : fallback; };
  const iDate = col(['gmt time', 'datetime', 'timestamp', 'time', 'date', 'local time', 'utc'], 0);
  // MT5/MT4 split date and time into two columns; detect it (a "date" column and a separate "time" column).
  const splitDateTime = hasHeader ? first.includes('date') && first.includes('time') : /^\d{4}[.\-/]\d{2}[.\-/]\d{2}$/.test((splitLine(lines[0]!, delim)[0] ?? '').trim()) && /^\d{1,2}:\d{2}/.test((splitLine(lines[0]!, delim)[1] ?? '').trim());
  const iTime = splitDateTime ? (hasHeader ? first.indexOf('time') : 1) : -1; const dateCol = splitDateTime && hasHeader ? first.indexOf('date') : iDate;
  const shift = splitDateTime ? Math.max(iTime, dateCol) + 1 : dateCol + 1;
  const iO = col(['open', 'o'], shift), iH = col(['high', 'h'], shift + 1), iL = col(['low', 'l'], shift + 2), iC = col(['close', 'c'], shift + 3);
  const iV = hasHeader ? first.findIndex((h) => ['volume', 'tickvol', 'tick_volume', 'vol', 'tick volume'].includes(h)) : -1;
  const offset = (opts.utcOffsetMinutes ?? 0) * 60_000;
  const rep: CsvReport = { ...empty }; let out: Candle[] = [];
  for (const line of lines.slice(hasHeader ? 1 : 0)) {
    rep.rows++; const p = splitLine(line, delim);
    const t = parseTime(p[dateCol] ?? '', splitDateTime ? p[iTime] : undefined) - offset;
    let o = num(p[iO]), h = num(p[iH]), l = num(p[iL]), c = num(p[iC]);
    if (!Number.isFinite(t) || ![o, h, l, c].every((v) => Number.isFinite(v) && v > 0)) { rep.skippedUnreadable++; continue; }
    const hi = Math.max(o, c), lo = Math.min(o, c); if (h < hi || l > lo) { rep.repairedOhlc++; h = Math.max(h, hi); l = Math.min(l, lo); }
    const v = iV >= 0 ? num(p[iV]) : NaN; const cd: Candle = { time: t, open: o, high: h, low: l, close: c }; if (Number.isFinite(v)) cd.volume = v;
    out.push(cd);
  }
  for (let i = 1; i < out.length; i++) if (out[i]!.time < out[i - 1]!.time) { rep.reordered = true; break; }
  if (rep.reordered) out.sort((a, b) => a.time - b.time);
  const dedup: Candle[] = []; for (const c of out) { const last = dedup[dedup.length - 1]; if (last && last.time === c.time) { rep.skippedDuplicate++; dedup[dedup.length - 1] = c; } else dedup.push(c); }
  out = dedup; rep.kept = out.length;
  if (out.length > 2) {
    const diffs = out.slice(1).map((c, i) => c.time - out[i]!.time).sort((a, b) => a - b); const step = diffs[Math.floor(diffs.length / 2)]!;
    rep.stepMs = step; rep.timeframe = nearestTimeframe(step); rep.first = out[0]!.time; rep.last = out[out.length - 1]!.time;
    for (let i = 1; i < out.length; i++) { const gap = out[i]!.time - out[i - 1]!.time; if (gap > 4 * step && !isWeekendGap(out[i - 1]!.time, out[i]!.time) && gap < 5 * 86_400_000) rep.unexpectedGaps++; }
  }
  return { candles: out, report: rep };
}

/** A normal weekend closure: the gap spans Saturday (UTC) and is under about 3 days. */
function isWeekendGap(a: number, b: number): boolean {
  if (b - a > 3.2 * 86_400_000) return false;
  for (let t = Math.floor(a / 86_400_000) * 86_400_000; t < b; t += 86_400_000) if (new Date(t).getUTCDay() === 6) return true;
  return false;
}

/** Candles as CSV text (`time` in ISO UTC), readable again by `parseCsv`. */
export function toCsv(candles: Candle[]): string {
  const hasVol = candles.some((c) => c.volume !== undefined);
  return `time,open,high,low,close${hasVol ? ',volume' : ''}\n${candles.map((c) => `${new Date(c.time).toISOString().replace('.000Z', 'Z')},${c.open},${c.high},${c.low},${c.close}${hasVol ? `,${c.volume ?? ''}` : ''}`).join('\n')}\n`;
}
