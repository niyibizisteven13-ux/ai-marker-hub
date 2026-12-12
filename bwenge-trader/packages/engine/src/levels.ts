import type { Candle, EngineConfig } from './types.js';
import type { Swing } from './structure.js';

export interface Level { price: number; touches: number; from: number }

/** Support / resistance: swing prices that cluster within `tolerance` of each other. A level needs at least `minTouches` swings. */
export function clusterLevels(swings: Swing[], tolerance: number, minTouches = 2): Level[] {
  const sorted = [...swings].sort((a, b) => a.price - b.price); const out: Level[] = []; let g: Swing[] = [];
  const flush = () => { if (g.length >= minTouches) out.push({ price: g.reduce((a, s) => a + s.price, 0) / g.length, touches: g.length, from: Math.min(...g.map((s) => s.time)) }); g = []; };
  for (const s of sorted) { if (g.length && s.price - g[g.length - 1]!.price > tolerance) flush(); g.push(s); }
  flush(); return out;
}

export interface Range { high: number; low: number; from: number; to: number }

/** The previous completed daily candle's high and low. `d1` must contain only closed candles. */
export function previousDay(d1: Candle[]): Range | null {
  const x = d1[d1.length - 1]; return x ? { high: x.high, low: x.low, from: x.time, to: x.time + 86_400_000 } : null;
}

const WEEK = 7 * 86_400_000;
const weekStart = (t: number) => { const d = new Date(t); const day = (d.getUTCDay() + 6) % 7; return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day); };

/** High and low of the last COMPLETE week (Monday to Sunday, UTC) from daily candles. */
export function previousWeek(d1: Candle[], now: number): Range | null {
  const thisWeek = weekStart(now), prev = thisWeek - WEEK;
  const days = d1.filter((x) => x.time >= prev && x.time < thisWeek); if (!days.length) return null;
  return { high: Math.max(...days.map((x) => x.high)), low: Math.min(...days.map((x) => x.low)), from: prev, to: thisWeek };
}

export type SessionName = 'asia' | 'london' | 'newyork';
export interface SessionRange extends Range { session: SessionName; day: number; complete: boolean }

/** UTC session membership by hour. Sessions may overlap (London and New York do). */
export function sessionsAt(time: number, cfg: EngineConfig['sessions']): SessionName[] {
  const h = new Date(time).getUTCHours() + new Date(time).getUTCMinutes() / 60;
  return (Object.keys(cfg) as SessionName[]).filter((k) => h >= cfg[k].startHour && h < cfg[k].endHour);
}

/** High and low of each session for the current UTC day (so far) and the previous day, from intraday candles up to `now`. */
export function sessionRanges(c: Candle[], now: number, cfg: EngineConfig['sessions']): SessionRange[] {
  const day0 = Math.floor(now / 86_400_000) * 86_400_000; const out: SessionRange[] = [];
  for (const day of [day0 - 86_400_000, day0]) {
    for (const s of Object.keys(cfg) as SessionName[]) {
      const start = day + cfg[s].startHour * 3_600_000, end = day + cfg[s].endHour * 3_600_000;
      const inside = c.filter((x) => x.time >= start && x.time < end && x.time <= now); if (!inside.length) continue;
      out.push({ session: s, day, high: Math.max(...inside.map((x) => x.high)), low: Math.min(...inside.map((x) => x.low)), from: start, to: end, complete: now >= end });
    }
  }
  return out;
}
