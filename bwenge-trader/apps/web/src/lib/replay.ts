export type Bar = [t: number, o: number, h: number, l: number, c: number];
export interface ReplayTrade { in: number; out: number; dir: 1 | -1; entry: number; exit: number; stop: number; target: number; r: number; eq: number; outcome: string; swift: boolean }
export interface Placed extends ReplayTrade { inPos: number; outPos: number }
export interface Cand { time: number; open: number; high: number; low: number; close: number }

const toCand = (b: Bar): Cand => ({ time: b[0], open: b[1], high: b[2], low: b[3], close: b[4] });
export const fullCandle = toCand;

/**
 * A candle part-way through forming. Price walks open → first extreme → second extreme → close (down candles visit the high first, up candles the low),
 * so the body and wicks grow like a real candle. f = 0 is just opened, f = 1 is closed.
 */
export function formingCandle(b: Bar, f: number): Cand {
  const [t, o, h, l, c] = b, k = Math.min(1, Math.max(0, f)), path = c >= o ? [o, l, h, c] : [o, h, l, c], seg = k * 3, i = Math.min(2, Math.floor(seg)), x = seg - i;
  const price = path[i]! + (path[i + 1]! - path[i]!) * x; let hi = o, lo = o; for (let j = 1; j <= i; j++) { hi = Math.max(hi, path[j]!); lo = Math.min(lo, path[j]!); }
  hi = Math.max(hi, price); lo = Math.min(lo, price); return { time: t, open: o, high: k >= 1 ? h : hi, low: k >= 1 ? l : lo, close: k >= 1 ? c : price };
}

/** Where each trade sits on the candle axis: it opens at the start of its entry candle and closes halfway through its exit candle. */
export function place(trades: ReplayTrade[], bars: Bar[]): Placed[] {
  const idx = (t: number) => { let lo = 0, hi = bars.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (bars[m]![0] < t) lo = m + 1; else hi = m; } return lo; };
  return trades.filter((x) => x.out >= bars[0]![0] && x.in <= bars[bars.length - 1]![0]).map((x) => ({ ...x, inPos: idx(x.in), outPos: idx(x.out) + 0.5 })).sort((a, b) => a.inPos - b.inPos);
}
export interface Snapshot { closed: Placed[]; open: Placed | null; wins: number; sumR: number; equity: number | null; floatingR: number | null }
/** Everything that has happened by candle position `pos`, including the floating result of the trade that is open right now. */
export function snapshot(placed: Placed[], pos: number, price: number, start: number): Snapshot {
  let n = 0; while (n < placed.length && placed[n]!.outPos <= pos) n++;
  const closed = placed.slice(0, n), next = placed[n], open = next && next.inPos <= pos ? next : null;
  let wins = 0, sumR = 0; for (const t of closed) { if (t.r > 0) wins++; sumR += t.r; }
  const risk = open ? Math.abs(open.entry - open.stop) : 0;
  return { closed, open, wins, sumR, equity: n ? closed[n - 1]!.eq : start, floatingR: open && risk > 0 ? ((price - open.entry) * open.dir) / risk : null };
}

/** The account over the whole test as a line 40 high: one step for each closed trade. */
export function track(placed: Placed[], from: number, to: number, start: number): { pts: Array<{ pos: number; y: number }>; base: number } {
  const v = [start, ...placed.map((t) => t.eq)], lo = Math.min(...v), hi = Math.max(...v), y = (n: number) => 30 - ((n - lo) / (hi - lo || 1)) * 26;
  return { pts: [{ pos: from, y: y(start) }, ...placed.map((t) => ({ pos: Math.min(to, Math.max(from, t.outPos)), y: y(t.eq) }))], base: y(start) };
}
