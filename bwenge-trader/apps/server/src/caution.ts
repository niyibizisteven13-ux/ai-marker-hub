/** How careful the bot should be right now. News makes every detail matter more: bigger events nearby, hot headlines, a leaning news tape, a volatility spike. Pure, so it is testable and the same rules apply to both brains. */
import type { RadarView } from './radar.js';

export interface Caution {
  level: 'normal' | 'careful' | 'severe';
  reasons: string[];
  /** Multiplies the position size (risk per trade). */
  sizeMult: number;
  /** Added to the model's required edge over its usual rate. */
  extraEdge: number;
  /** Multiplies the ATR stop distance (news whips price, so stops need room; the lot size shrinks to keep the same money at risk). */
  stopMult: number;
  /** Multiplies how many candles a trade may stay open (news-driven moves reverse). */
  barsMult: number;
  /** The way the news leans for this market, if it clearly does. A trade against it is skipped. */
  lean: 'up' | 'down' | null;
}
export const NORMAL: Caution = { level: 'normal', reasons: [], sizeMult: 1, extraEdge: 0, stopMult: 1, barsMult: 1, lean: null };

export interface CautionInput { radar?: RadarView | null; /** Minutes to the next high-impact US event (negative = just happened), or null. */ eventMin: number | null; eventTitle?: string; /** Latest ATR divided by the average of the recent ATRs (1 = normal). */ atrRatio?: number; symbol: 'XAUUSD' | 'BTCUSD'; /** Fresh news of a kind that was measured to move this market. It can only add care, never take any away. */ learned?: { label: string; size: number; way: 'up' | 'down' | null; n: number } | null }

export function cautionOf(i: CautionInput): Caution {
  const reasons: string[] = []; let score = 0, lean: Caution['lean'] = null;
  const m = i.eventMin;
  if (m !== null && m >= -60 && m <= 240) { const w = m <= 30 && m >= -15 ? 3 : m <= 120 && m >= -30 ? 2 : 1; score += w; reasons.push(`${i.eventTitle ?? 'A big US event'} ${m >= 0 ? `in ${m < 90 ? `${Math.round(m)} min` : `${Math.round(m / 60)} h`}` : 'was just released'}`); }
  const r = i.radar;
  if (r) {
    if (r.heat === 'hot') { score += 3; reasons.push('world news is hot'); } else if (r.heat === 'active') { score += 2; reasons.push('world news is active'); }
    if (r.tilt === 'up' || r.tilt === 'down') { if (r.heat !== 'calm') { lean = r.tilt; reasons.push(`the news leans ${r.tilt}`); } }
  }
  if (i.atrRatio && i.atrRatio >= 1.8) { score += 2; reasons.push(`volatility is ${i.atrRatio.toFixed(1)}x normal`); } else if (i.atrRatio && i.atrRatio >= 1.35) { score += 1; reasons.push(`volatility is ${i.atrRatio.toFixed(1)}x normal`); }
  const k = i.learned; if (k) { score += k.way || k.size >= 2 ? 2 : 1; reasons.push(`news of this kind (${k.label}) moved it ${k.size} times the usual in ${k.n} cases`); if (k.way && !lean) lean = k.way; }
  if (score >= 5) return { level: 'severe', reasons, sizeMult: 0, extraEdge: 0, stopMult: 1, barsMult: 1, lean };
  if (score >= 2) return { level: 'careful', reasons, sizeMult: score >= 3.5 ? 0.4 : 0.6, extraEdge: score >= 3.5 ? 0.06 : 0.03, stopMult: 1.25, barsMult: 0.6, lean };
  return { ...NORMAL, reasons, lean: null };
}
export const cautionText = (c: Caution) => c.level === 'normal' ? '' : c.level === 'severe' ? `Standing aside: ${c.reasons.join(', ')}.` : `Extra careful (${c.reasons.join(', ')}): ${Math.round(c.sizeMult * 100)}% size, stop ${c.stopMult}x wider, shorter hold, needs ${Math.round(c.extraEdge * 100)} points more edge${c.lean ? `, and it will not trade against the ${c.lean}ward news` : ''}.`;
