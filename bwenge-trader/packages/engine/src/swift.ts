import type { Candle } from './types.js';
import { atr as atrOf, ema } from './indicators.js';

/** Settings of the Swift Trend strategy (defaults match the Pine indicator "Swift Trend & Structure Suite": same names, same values). */
export interface SwiftConfig { bodyLen: number; bandMult: number; tolMult: number; pivotLen: number; atrLen: number; slAtrMult: number; tp1RR: number; tp2RR: number; stopMode: 'band_atr' | 'atr' }
export const DEFAULT_SWIFT: SwiftConfig = { bodyLen: 50, bandMult: 2.2, tolMult: 1.2, pivotLen: 7, atrLen: 14, slAtrMult: 1.5, tp1RR: 1.5, tp2RR: 3, stopMode: 'band_atr' };

export interface SwiftBar {
  /** 1 bullish, -1 bearish. */ dir: 1 | -1; /** True while a reversal is waiting for the tolerance buffer to be cleared. */ pending: boolean;
  /** The trailing line: the lower band in an uptrend, the upper band in a downtrend. */ line: number; upper: number; lower: number;
  /** 1 or -1 on the bar where the trend flipped (confirmed on this candle's close), else 0. */ flip: 0 | 1 | -1;
}

/**
 * Swift trend, bar by bar. The bands sit around the candle-body midpoint at a multiple of the AVERAGE body size, which ignores wicks. In an uptrend
 * the lower band only ratchets up (a trailing stop); a close below it starts a PENDING reversal, which is confirmed only when price also clears a
 * tolerance buffer, and cancelled if price recovers above the band. State at bar i uses candles up to i only, so there is no lookahead.
 * Returns one entry per candle; entries before enough data exists are null.
 */
export function swiftTrend(c: Candle[], cfg: SwiftConfig = DEFAULT_SWIFT): Array<SwiftBar | null> {
  const bodies = c.map((x) => Math.abs(x.close - x.open)), avg = ema(bodies, cfg.bodyLen);
  const out: Array<SwiftBar | null> = new Array(c.length).fill(null);
  let upper = NaN, lower = NaN, dir: 1 | -1 = 1, pending = false, pend = NaN, started = false;
  for (let i = 0; i < c.length; i++) {
    const b = avg[i]!; if (!Number.isFinite(b)) continue; const x = c[i]!, mid = (x.open + x.close) / 2, ru = mid + b * cfg.bandMult, rl = mid - b * cfg.bandMult;
    if (!started) { upper = ru; lower = rl; dir = x.close >= x.open ? 1 : -1; started = true; }
    if (dir === 1) { lower = Math.max(rl, Number.isFinite(lower) ? lower : rl); upper = ru; } else { upper = Math.min(ru, Number.isFinite(upper) ? upper : ru); lower = rl; }
    let flip: 0 | 1 | -1 = 0;
    if (dir === 1) {
      if (!pending) { if (x.close < lower) { if (cfg.tolMult <= 0) flip = -1; else { pending = true; pend = lower - b * cfg.tolMult; } } }
      else if (x.close > lower) { pending = false; pend = NaN; }
      else if (x.close < pend) { flip = -1; pending = false; pend = NaN; }
    } else {
      if (!pending) { if (x.close > upper) { if (cfg.tolMult <= 0) flip = 1; else { pending = true; pend = upper + b * cfg.tolMult; } } }
      else if (x.close < upper) { pending = false; pend = NaN; }
      else if (x.close > pend) { flip = 1; pending = false; pend = NaN; }
    }
    if (flip === 1) { dir = 1; lower = rl; } else if (flip === -1) { dir = -1; upper = ru; }
    out[i] = { dir, pending, line: dir === 1 ? lower : upper, upper, lower, flip };
  }
  return out;
}

export interface SwiftBreak { kind: 'BOS' | 'CHoCH'; direction: 'up' | 'down'; level: number; pivotIndex: number; breakIndex: number }

/** Break of structure and change of character from swing pivots of length `pivotLen`, as the indicator does: a close beyond the last unbroken swing. */
export function swiftStructure(c: Candle[], pivotLen = DEFAULT_SWIFT.pivotLen): SwiftBreak[] {
  const out: SwiftBreak[] = []; let lastPH = NaN, lastPL = NaN, phIx = -1, plIx = -1, phBroken = false, plBroken = false, dir = 0;
  for (let i = 2 * pivotLen; i < c.length; i++) {
    const p = i - pivotLen; let isH = true, isL = true;
    for (let k = 1; k <= pivotLen; k++) { if (!(c[p]!.high > c[p - k]!.high) || !(c[p]!.high >= c[p + k]!.high)) isH = false; if (!(c[p]!.low < c[p - k]!.low) || !(c[p]!.low <= c[p + k]!.low)) isL = false; }
    if (isH) { lastPH = c[p]!.high; phIx = p; phBroken = false; } if (isL) { lastPL = c[p]!.low; plIx = p; plBroken = false; }
    const close = c[i]!.close;
    if (Number.isFinite(lastPH) && !phBroken && close > lastPH) { phBroken = true; out.push({ kind: dir === -1 ? 'CHoCH' : 'BOS', direction: 'up', level: lastPH, pivotIndex: phIx, breakIndex: i }); dir = 1; }
    if (Number.isFinite(lastPL) && !plBroken && close < lastPL) { plBroken = true; out.push({ kind: dir === 1 ? 'CHoCH' : 'BOS', direction: 'down', level: lastPL, pivotIndex: plIx, breakIndex: i }); dir = -1; }
  }
  return out;
}

export interface SwiftSetup { direction: 'long' | 'short'; entry: number; stop: number; tp1: number; tp2: number; risk: number }

/** The trade the indicator would open on the bar where the trend flipped: entry at the close, stop beyond the band and/or an ATR multiple, targets at fixed reward-to-risk. */
export function swiftSetup(c: Candle[], bars: Array<SwiftBar | null>, i: number, cfg: SwiftConfig = DEFAULT_SWIFT, tick = 0.01): SwiftSetup | null {
  const b = bars[i]; if (!b || b.flip === 0) return null; const a = atrOf(c, cfg.atrLen)[i]; if (!Number.isFinite(a)) return null;
  const long = b.flip === 1, d = long ? 1 : -1, r2 = (n: number) => Math.round(n / tick) * tick; const entry = r2(c[i]!.close);
  const atrRisk = Math.max(a! * cfg.slAtrMult, tick); let raw = long ? entry - atrRisk : entry + atrRisk;
  if (cfg.stopMode === 'band_atr') raw = long ? Math.min(raw, b.lower) : Math.max(raw, b.upper);
  let stop = r2(raw); stop = long ? Math.min(stop, entry - tick) : Math.max(stop, entry + tick);
  const risk = Math.abs(entry - stop); let tp1 = r2(entry + d * risk * cfg.tp1RR); tp1 = long ? Math.max(tp1, entry + tick) : Math.min(tp1, entry - tick);
  let tp2 = r2(entry + d * risk * Math.max(cfg.tp2RR, cfg.tp1RR + 0.5)); tp2 = long ? Math.max(tp2, tp1 + tick) : Math.min(tp2, tp1 - tick);
  return { direction: long ? 'long' : 'short', entry, stop, tp1, tp2, risk };
}

/** Trend state of a timeframe: 1 / -1, doubled (2 / -2) while a reversal is pending, 0 with too little data. */
export function swiftState(c: Candle[], cfg: SwiftConfig = DEFAULT_SWIFT): number {
  const bars = swiftTrend(c, cfg); const b = bars[bars.length - 1]; return b ? b.dir * (b.pending ? 2 : 1) : 0;
}
