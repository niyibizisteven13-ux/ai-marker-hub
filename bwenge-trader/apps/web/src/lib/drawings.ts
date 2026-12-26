import { bucketOf, type Drawing, type Signal, type ZoneKind } from '@bwenge/engine';
import { isActive } from '@bwenge/core';

export interface Conv { /** 'clean' draws only what matters for the trade; 'full' draws everything the engine found. */ mode?: 'clean' | 'full'; lastPrice?: number; timeToX(ms: number): number | null; priceToY(p: number): number | null; width: number; height: number; firstTime: number; lastTime: number; barMs: number }
export type Item =
  | { kind: 'rect'; x1: number; y1: number; x2: number; y2: number; fill: string; stroke: string; dashed?: boolean }
  | { kind: 'line'; x1: number; x2: number; y: number; color: string; dashed?: boolean; width: number }
  | { kind: 'seg'; x1: number; y1: number; x2: number; y2: number; color: string; dashed?: boolean; width: number }
  | { kind: 'vline'; x: number; color: string; dashed?: boolean }
  | { kind: 'text'; x: number; y: number; text: string; color: string; align?: 'left' | 'right'; size?: number; bg?: string };

export const COLORS = { bull: '62,207,142', bear: '255,107,107', gold: '255,255,255', blue: '200,200,200', grey: '150,150,150', ai: '255,255,255' };
const rgba = (c: string, a: number) => `rgba(${c},${a})`;
const ZONE_COLOR: Record<ZoneKind, { bull: string; bear: string }> = { demand: { bull: '215,215,215', bear: '215,215,215' }, supply: { bull: '140,140,140', bear: '140,140,140' }, orderBlock: { bull: '190,190,190', bear: '120,120,120' }, fvg: { bull: '165,165,165', bear: '165,165,165' } };

function xRange(from: number, to: number | null, c: Conv): [number, number] | null {
  const a = from <= c.firstTime ? 0 : c.timeToX(from);
  const b = to === null ? c.width : to >= c.lastTime + c.barMs ? c.width : c.timeToX(to);
  if (a === null || b === null) return null; return b > a ? [a, b] : null;
}

/** Where a moment is on the screen, even when it is off the loaded candles: measured from the newest candle at the chart's own pixels-per-candle. */
function xAt(t: number, c: Conv): number | null {
  const direct = c.timeToX(bucketOf(t, c.barMs)); if (direct !== null) return direct;
  const a = c.timeToX(bucketOf(c.lastTime, c.barMs)), b = c.timeToX(bucketOf(c.firstTime, c.barMs)); const bars = (c.lastTime - c.firstTime) / c.barMs; if (a === null || b === null || bars <= 0) return null;
  return a - ((c.lastTime - t) / c.barMs) * ((a - b) / bars);
}
const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
/** Trend lines, Fibonacci, vertical markers and notes (what the AI or the person drew). */
function layoutShape(d: Drawing, c: Conv, out: Item[]) {
  const col = COLORS.ai;
  if (d.type === 'trend') {
    const x1 = xAt(d.t1, c), x2 = xAt(d.t2, c), y1 = c.priceToY(d.p1), y2 = c.priceToY(d.p2); if (x1 === null || x2 === null || y1 === null || y2 === null) return;
    let ex = x2, ey = y2; if (d.extend && x2 !== x1) { ex = c.width; ey = y2 + ((y2 - y1) / (x2 - x1)) * (ex - x2); }
    out.push({ kind: 'seg', x1, y1, x2: ex, y2: ey, color: rgba(col, 0.95), width: 2 }); if (d.label) out.push({ kind: 'text', x: Math.min(Math.max(x2, 40), c.width - 4), y: y2 - 6, text: d.label, color: rgba(col, 0.95), align: 'right', size: 10 });
  } else if (d.type === 'fib') {
    const x1 = xAt(Math.min(d.t1, d.t2), c); if (x1 === null) return; const from = Math.max(0, x1);
    for (const r of FIB) { const price = d.p2 + (d.p1 - d.p2) * r, y = c.priceToY(price); if (y === null) continue; const key = r === 0.618 || r === 0.5; out.push({ kind: 'line', x1: from, x2: c.width, y, color: rgba(key ? COLORS.gold : col, key ? 0.9 : 0.55), dashed: !key, width: key ? 1.5 : 1 }); out.push({ kind: 'text', x: c.width - 4, y: y - 3, text: `${d.label ? `${d.label} ` : ''}${(r * 100).toFixed(1)}%  ${price.toFixed(2)}`, color: rgba(key ? COLORS.gold : col, 0.95), align: 'right', size: 10 }); }
  } else if (d.type === 'vline') {
    const x = xAt(d.time, c); if (x === null || x < 0 || x > c.width) return; out.push({ kind: 'vline', x, color: rgba(col, 0.7), dashed: true }); if (d.label) out.push({ kind: 'text', x: x + 4, y: 14, text: d.label, color: rgba(col, 0.95), size: 10 });
  } else if (d.type === 'note') {
    const x = xAt(d.time, c), y = c.priceToY(d.price); if (x === null || y === null) return; out.push({ kind: 'text', x: Math.min(x, c.width - 6), y, text: d.text, color: '#fff', size: 11, bg: rgba(col, 0.85) });
  }
}

const LIMITS: Partial<Record<string, number>> = { orderBlock: 3, fvg: 3, support: 3, resistance: 3, liquidity: 3 };
/** The clean view: the few zones and levels nearest to price, no clutter. 0 hides a kind completely. */
const CLEAN_LIMITS: Record<string, number> = { demand: 2, supply: 2, orderBlock: 1, fvg: 0, support: 0, resistance: 0, liquidity: 1, prevDay: 2, prevWeek: 1, session: 0, bos: 1, choch: 1, entry: 0, stop: 0, target: 0, invalidation: 0 };

/**
 * Turns the engine's zone, line and label drawings into things a canvas can paint, using the chart's own coordinate functions.
 * The engine reports everything it sees; this keeps the chart readable: only the few nearest levels of each noisy kind are drawn and a
 * label is skipped when it would sit on top of one already placed.
 */
export function layoutDrawings(drawings: Drawing[], c: Conv, signalIds: Set<string>): Item[] {
  const out: Item[] = []; const placed: Array<[number, number, number, number]> = []; const kept: Record<string, number> = {};
  const ref = c.lastPrice ?? 0; const dist = (d: Drawing) => (d.type === 'zone' ? Math.abs((d.high + d.low) / 2 - ref) : d.type === 'line' ? Math.abs(d.price - ref) : 0);
  const fits = (x: number, y: number, text: string, size: number, right: boolean) => { const w = text.length * size * 0.56 + 6, x1 = right ? x - w : x, box: [number, number, number, number] = [x1, y - size, x1 + w, y + 3]; if (placed.some((p) => box[0] < p[2] && box[2] > p[0] && box[1] < p[3] && box[3] > p[1])) return false; placed.push(box); return true; };
  const ordered = [...drawings].sort((a, b) => (ref ? dist(a) - dist(b) : 0));
  const clean = c.mode === 'clean';
  const structure = clean ? [] : ordered.filter((d) => d.type === 'label').slice(0, 8);
  for (const d of ordered) {
    if (d.type === 'trend' || d.type === 'fib' || d.type === 'vline' || d.type === 'note') { layoutShape(d, c, out); continue; }
    if ([...signalIds].some((id) => d.id.startsWith(`${id}:`))) continue; // signal lines are drawn as position boxes
    const isAi = d.id.startsWith('ai-'); // what an AI agent drew: always shown, in violet, outside the engine's limits
    const kindKey = d.type === 'zone' ? d.kind : d.type === 'line' ? d.kind : '';
    const limit = isAi || d.id.startsWith('ta-') ? undefined : clean ? CLEAN_LIMITS[kindKey] : LIMITS[kindKey]; if (limit !== undefined) { kept[kindKey] = (kept[kindKey] ?? 0) + 1; if (kept[kindKey]! > limit) continue; }
    if (d.type === 'zone') {
      const r = xRange(d.from, d.to, c), y1 = c.priceToY(d.high), y2 = c.priceToY(d.low); if (!r || y1 === null || y2 === null) continue;
      const col = isAi ? COLORS.ai : ZONE_COLOR[d.kind][d.side]; const strong = d.kind === 'demand' || d.kind === 'supply'; const top = Math.min(y1, y2);
      out.push({ kind: 'rect', x1: r[0], y1: top, x2: r[1], y2: Math.max(y1, y2), fill: rgba(col, isAi ? 0.16 : strong ? 0.13 : 0.09), stroke: rgba(col, isAi ? 0.8 : strong ? 0.55 : 0.4), dashed: !strong && !isAi });
      // The name sits at the right end, after the newest candle, so it never prints over the prices; without room there (a phone), the box speaks for itself.
      const tall = Math.abs(y1 - y2), lx = Math.min(r[1], c.width) - 5, ly = tall >= 13 ? top + tall / 2 + 4 : top - 3; const newest = c.timeToX(c.lastTime), room = newest === null || lx - d.label.length * 5.6 > newest + 4 || r[1] < newest; if ((room || isAi) && fits(lx, ly, d.label, 10, true)) out.push({ kind: 'text', x: lx, y: ly, text: d.label, color: rgba(col, 0.95), align: 'right', size: 10 });
    } else if (d.type === 'line') {
      const r = xRange(d.from, d.to, c), y = c.priceToY(d.price); if (!r || y === null) continue;
      const col = isAi ? COLORS.ai : d.kind === 'support' ? COLORS.bull : d.kind === 'resistance' ? COLORS.bear : d.kind === 'liquidity' ? COLORS.gold : d.kind === 'bos' || d.kind === 'choch' ? COLORS.blue : COLORS.grey;
      out.push({ kind: 'line', x1: r[0], x2: r[1], y, color: rgba(col, isAi ? 0.95 : d.swept ? 0.3 : 0.65), dashed: d.kind !== 'bos' && d.kind !== 'choch', width: isAi ? 2 : 1 });
      const lx = Math.min(r[1] - 4, c.width - 4); if (fits(lx, y - 3, d.label, 10, true)) out.push({ kind: 'text', x: lx, y: y - 3, text: d.label, color: rgba(col, 0.95), align: 'right', size: 10 });
    }
  }
  for (const d of structure) if (d.type === 'label') {
    const x = c.timeToX(d.time), y = c.priceToY(d.price); if (x === null || y === null) continue;
    const bull = d.text === 'HH' || d.text === 'HL', high = d.text === 'HH' || d.text === 'LH';
    out.push({ kind: 'text', x, y: high ? y - 6 : y + 14, text: d.text, color: rgba(bull ? COLORS.bull : COLORS.bear, 0.95), align: 'right', size: 10 });
  }
  return out;
}

/**
 * A signal as the familiar long / short position box: the reward area (entry to take profit) tinted green, the risk area (entry to
 * stop) tinted red, labelled with the reward-to-risk. Finished signals are drawn faintly.
 */
export function layoutSignal(s: Signal, c: Conv, now: number): Item[] {
  const live = isActive(s), a = live ? 1 : 0.4; const x1 = s.time <= c.firstTime ? 0 : c.timeToX(s.time); if (x1 === null) return [];
  const end = live ? s.expiresAt : Math.min(s.expiresAt, now); const x2raw = end >= c.lastTime + c.barMs ? c.width : c.timeToX(end); const x2 = Math.max((x2raw ?? c.width), x1 + 40);
  const yE = c.priceToY(s.entryPrice), yS = c.priceToY(s.stopLoss), yT = c.priceToY(s.takeProfits[0]!); if (yE === null || yS === null || yT === null) return [];
  const out: Item[] = [];
  out.push({ kind: 'rect', x1, x2, y1: Math.min(yE, yT), y2: Math.max(yE, yT), fill: rgba(COLORS.bull, 0.16 * a), stroke: rgba(COLORS.bull, 0.5 * a) });
  out.push({ kind: 'rect', x1, x2, y1: Math.min(yE, yS), y2: Math.max(yE, yS), fill: rgba(COLORS.bear, 0.16 * a), stroke: rgba(COLORS.bear, 0.5 * a) });
  out.push({ kind: 'line', x1, x2, y: yE, color: rgba(COLORS.gold, a), width: 2 });
  const risk = Math.abs(s.entryPrice - s.stopLoss), PILL = 'rgba(0,0,0,.8)', right = Math.min(x2, c.width) - 6;
  // Labels sit at the right end of the box (in the empty space after the newest candle) as small pills, so stacked signals and candles never print over each other.
  s.takeProfits.forEach((tp, i) => { const y = c.priceToY(tp); if (i > 0 && y !== null) out.push({ kind: 'line', x1, x2, y, color: rgba(COLORS.bull, 0.6 * a), dashed: true, width: 1 }); });
  if (!live) return out; // finished signals stay on the chart as quiet boxes, without text
  const compact = c.width < 520; // on a phone: the entry, the stop and the first target only
  out.push({ kind: 'text', x: right, y: yE - 5, text: s.tags.includes('bot') ? `BOT ${s.direction === 'long' ? 'BUY' : 'SELL'} ${s.entryPrice.toFixed(s.digits ?? 2)} · RR ${s.riskReward.toFixed(1)}` : s.tags.includes('ai') ? `AI ${s.direction === 'long' ? 'BUY' : 'SELL'} ${s.entryPrice.toFixed(s.digits ?? 2)} · RR ${s.riskReward.toFixed(1)}` : `${s.direction === 'long' ? 'BUY' : 'SELL'} ${s.entryPrice.toFixed(s.digits ?? 2)} · RR ${s.riskReward.toFixed(1)} · ${s.confidence}%`, color: rgba(COLORS.gold, a), size: 11, align: 'right', bg: PILL });
  out.push({ kind: 'text', x: right, y: yS + (yS > yE ? 14 : -5), text: `SL ${s.stopLoss.toFixed(s.digits ?? 2)}`, color: rgba(COLORS.bear, Math.max(a, 0.7)), size: 10, align: 'right', bg: PILL });
  s.takeProfits.forEach((tp, i) => { const y = c.priceToY(tp); if (y === null) return; if (compact && i > 0) return; out.push({ kind: 'text', x: right, y: y + (tp > s.entryPrice ? -5 : 14), text: `TP${i + 1} ${tp.toFixed(s.digits ?? 2)} (${(Math.abs(tp - s.entryPrice) / risk).toFixed(1)}R)`, color: rgba(COLORS.bull, Math.max(a, 0.7)), size: 10, align: 'right', bg: PILL }); });
  return out;
}
