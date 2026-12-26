import type { Signal } from '@bwenge/engine';

/** A plain-language account of a signal, written from its own fixed fields (the engine's numbers, nothing invented). Phase 5 adds an AI rewrite on top. */
export function explainSignal(s: Signal, biasTf = 'H1'): string {
  const money = (n: number) => n.toFixed(s.digits ?? 2);
  if (s.tags.includes('swift')) {
    const long = s.direction === 'long', risk = Math.abs(s.entryPrice - s.stopLoss);
    return [`The Swift trend line just turned ${long ? 'up' : 'down'} and the turn was confirmed when the candle closed, so the strategy ${long ? 'buys' : 'sells'}.`, s.reasons[1] ? `${s.reasons[1]}.` : '', `The idea: ${long ? 'buy' : 'sell'} at ${s.entryPrice.toFixed(2)} with the stop at ${s.stopLoss.toFixed(2)} (${risk.toFixed(2)} away), first target ${s.takeProfits[0]!.toFixed(2)} for ${s.riskReward.toFixed(1)} times the risk, then ${s.takeProfits[1]!.toFixed(2)}.`, 'A trend-following signal like this can be wrong in a sideways market. Confidence counts agreeing timeframes, not a chance of winning. Losses can happen.'].filter(Boolean).join(' ');
  }
  const long = s.direction === 'long', risk = Math.abs(s.entryPrice - s.stopLoss), tp1 = s.takeProfits[0]!;
  const zone = s.tags.includes('demand') ? 'a demand zone' : s.tags.includes('supply') ? 'a supply zone' : s.tags.includes('orderBlock') ? 'an order block' : 'a fair value gap';
  const fresh = s.tags.includes('fresh') ? 'untouched ' : s.tags.includes('tested') ? 'previously tested ' : '';
  const pat = ['pin_bar', 'engulfing', 'morning_star', 'evening_star'].find((p) => s.tags.includes(p))?.replace('_', ' ') ?? 'reversal candle';
  const extras = [s.tags.includes('sweep') ? 'it grabbed liquidity just before' : '', s.tags.includes('choch') || s.tags.includes('bos') ? 'structure has broken in the same direction' : '', s.tags.includes('h4_agrees') ? 'the H4 trend agrees' : ''].filter(Boolean);
  return [
    `The ${biasTf} trend is ${long ? 'up' : 'down'}, so Fidxtrade only looks for ${long ? 'buys' : 'sells'}.`,
    `Price pulled back into ${fresh}${zone} and printed a ${long ? 'bullish' : 'bearish'} ${pat}, a sign that ${long ? 'buyers' : 'sellers'} defended the area.${extras.length ? ` In its favour: ${extras.join(', ')}.` : ''}`,
    `The idea: ${long ? 'buy' : 'sell'} at ${money(s.entryPrice)} with the stop at ${money(s.stopLoss)} (${money(risk)} away, just beyond the zone) aiming for ${money(tp1)}, which pays ${s.riskReward.toFixed(1)} times the risk.`,
    `It is cancelled if price closes ${long ? 'below' : 'above'} ${money(s.invalidationLevel)}, and it expires if not triggered by ${new Date(s.expiresAt).toISOString().slice(11, 16)} UTC.`,
    'Confidence is a points score of how many signs agree, not a chance of winning. Losses can happen.',
  ].join(' ');
}
