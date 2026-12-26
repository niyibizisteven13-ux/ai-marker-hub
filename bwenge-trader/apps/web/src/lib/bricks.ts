/** Charts made of price alone: Renko, line break, range bars, Kagi and point and figure. Each brick keeps the time of the candle that made it (plus a second for each extra one), so drawings and indicators sit on them. */
import type { Candle } from '@bwenge/engine';

export type Brick = Candle & { /** Kagi: thick at the start? */ thick?: boolean; /** Kagi: the price where thickness changes. */ flip?: number; /** Point and figure: the box size. */ box?: number };
/** A steady brick size: the middle candle height, rounded to two figures so it does not move with every tick. */
export function brickSize(c: Candle[], digits = 2): number {
  const r = c.slice(0, -1).map((x) => x.high - x.low).filter((x) => x > 0).sort((a, b) => a - b), m = (r[r.length >> 1] ?? 0) * 1.5, min = 1 / 10 ** digits; if (!(m > min)) return min; const p = 10 ** (Math.floor(Math.log10(m)) - 1); return Math.max(min, Number((Math.round(m / p) * p).toPrecision(2)));
}
function collector() { const out: Brick[] = []; let vol = 0; return { out, vol: (v?: number) => { vol += v ?? 0; }, push(t: number, open: number, close: number, more: Partial<Brick> = {}) { const last = out[out.length - 1]?.time ?? -Infinity; out.push({ time: Math.max(t, last + 1000), open, close, high: Math.max(open, close), low: Math.min(open, close), volume: vol, ...more }); vol = 0; } }; }

/** A new brick each time the close moves one size on, two sizes to turn. */
export function renko(c: Candle[], size: number): Brick[] {
  const o = collector(); if (!c.length) return []; let top = Math.ceil(c[0]!.close / size) * size, bot = top - size;
  for (const x of c) { o.vol(x.volume); for (let k = 0; k < 50; k++) { if (x.close >= top + size) { o.push(x.time, top, top + size); bot = top; top += size; } else if (x.close <= bot - size) { o.push(x.time, bot, bot - size); top = bot; bot -= size; } else break; } } return o.out;
}
/** A new line only when the close leaves the range of the last `n` lines. */
export function lineBreak(c: Candle[], n = 3): Brick[] {
  const o = collector(); if (c.length < 2) return []; o.push(c[0]!.time, c[0]!.open, c[0]!.close === c[0]!.open ? c[0]!.high : c[0]!.close);
  for (const x of c.slice(1)) { o.vol(x.volume); const l = o.out[o.out.length - 1]!, s = o.out.slice(-n), up = l.close >= l.open, hi = up ? l.high : Math.max(...s.map((q) => q.high)), lo = up ? Math.min(...s.map((q) => q.low)) : l.low; if (x.close > hi) o.push(x.time, up ? l.close : l.open, x.close); else if (x.close < lo) o.push(x.time, up ? l.open : l.close, x.close); } return o.out;
}
/** Bars that all have the same height. The path inside each candle is taken as open, near end, far end, close. */
export function rangeBars(c: Candle[], size: number): Brick[] {
  const out: Brick[] = []; if (!c.length) return out; let b: Brick = { time: c[0]!.time, open: c[0]!.open, high: c[0]!.open, low: c[0]!.open, close: c[0]!.open, volume: 0 };
  for (const x of c) {
    const path = x.close >= x.open ? [x.open, x.low, x.high, x.close] : [x.open, x.high, x.low, x.close]; b.volume! += x.volume ?? 0;
    for (const p of path) for (let k = 0; k < 50; k++) { const up = b.low + size, dn = b.high - size; const cut = p > up ? up : p < dn ? dn : null; if (cut === null) { b.high = Math.max(b.high, p); b.low = Math.min(b.low, p); b.close = p; break; } b.high = Math.max(b.high, cut); b.low = Math.min(b.low, cut); b.close = cut; out.push(b); b = { time: Math.max(x.time, b.time + 1000), open: cut, high: cut, low: cut, close: cut, volume: 0 }; }
  }
  out.push(b); return out;
}
/** Vertical lines that turn after a move of `rev`; thick above the last shoulder, thin below the last waist. */
export function kagi(c: Candle[], rev: number): Brick[] {
  if (c.length < 2) return []; const lines: Array<{ t: number; a: number; b: number }> = []; let a = c[0]!.close, b = a, t = c[0]!.time, dir = 0;
  for (const x of c) { const p = x.close; if (!dir) { if (Math.abs(p - a) >= rev) { dir = Math.sign(p - a); b = p; } } else if ((p - b) * dir > 0) b = p; else if ((b - p) * dir >= rev) { lines.push({ t, a, b }); a = b; b = p; t = x.time; dir = -dir; } }
  if (b !== a) lines.push({ t, a, b }); const o = collector(); let thick = (lines[0]?.b ?? 0) > (lines[0]?.a ?? 0);
  lines.forEach((l, i) => { const prev = lines[i - 2], was = thick; let flip: number | undefined; if (prev) { if (!thick && l.b > l.a && l.b > prev.b) { thick = true; flip = prev.b; } else if (thick && l.b < l.a && l.b < prev.b) { thick = false; flip = prev.b; } } o.push(l.t, l.a, l.b, { thick: was, ...(flip !== undefined ? { flip } : {}) }); }); return o.out;
}
/** Columns of X (up) and O (down); three boxes to turn. */
export function pointFigure(c: Candle[], box: number, rev = 3): Brick[] {
  if (!c.length) return []; const o = collector(); let dir = 0, lo = Math.floor(c[0]!.close / box) * box, hi = lo, t = c[0]!.time; const put = () => { if (hi > lo) o.push(t, dir > 0 ? lo : hi, dir > 0 ? hi : lo, { box }); };
  for (const x of c) { const up = Math.floor(x.high / box) * box, dn = Math.ceil(x.low / box) * box; if (dir >= 0 && up > hi) { hi = up; dir = 1; } else if (dir <= 0 && dn < lo) { lo = dn; dir = -1; } else if (dir > 0 && dn <= hi - rev * box) { put(); hi -= box; lo = dn; dir = -1; t = x.time; } else if (dir < 0 && up >= lo + rev * box) { put(); lo += box; hi = up; dir = 1; t = x.time; } }
  put(); return o.out;
}
