import type { IconName } from './icons.js';

export interface TagView { icon: IconName; text: string; tip: string }
/** The ingredients of a signal as icon plus one short word. Unknown tags are simply not shown. */
const MAP: Record<string, TagView> = {
  demand: { icon: 'layers', text: 'Demand', tip: 'Tapped a demand zone' }, supply: { icon: 'layers', text: 'Supply', tip: 'Tapped a supply zone' },
  orderBlock: { icon: 'layers', text: 'OB', tip: 'Tapped an order block' }, fvg: { icon: 'gap', text: 'FVG', tip: 'Tapped a fair value gap' },
  fresh: { icon: 'bolt', text: 'Fresh', tip: 'Zone never tested before' }, tested: { icon: 'bolt', text: 'Tested', tip: 'Zone tested before' },
  pin_bar: { icon: 'candle', text: 'Pin', tip: 'Pin bar confirmation' }, engulfing: { icon: 'candle', text: 'Engulf', tip: 'Engulfing candle confirmation' }, morning_star: { icon: 'candle', text: 'Star', tip: 'Morning star confirmation' }, evening_star: { icon: 'candle', text: 'Star', tip: 'Evening star confirmation' },
  sweep: { icon: 'drop', text: 'Sweep', tip: 'Liquidity was swept just before' }, bos: { icon: 'wave', text: 'BOS', tip: 'Break of structure in the same direction' }, choch: { icon: 'wave', text: 'CHoCH', tip: 'Change of character in the same direction' },
  h4_agrees: { icon: 'chart', text: 'H4', tip: 'H4 trend agrees' }, d1_agrees: { icon: 'chart', text: 'D1', tip: 'D1 trend agrees' }, ema_stack: { icon: 'wave', text: 'EMA', tip: 'EMA 21/50 stack agrees' },
  swift: { icon: 'wave', text: 'Swift', tip: 'Swift trend strategy: the trend line turned and was confirmed on the close' },
  overlap: { icon: 'layers', text: '2×', tip: 'Several zones overlap here' }, ldn_ny_overlap: { icon: 'globe', text: 'LDN·NY', tip: 'London and New York overlap' },
};
export const tagViews = (tags: readonly string[]): TagView[] => { const seen = new Set<string>(); const out: TagView[] = []; for (const t of tags) { const m = /^swift_mtf_(\d)$/.exec(t); const v = m ? { icon: 'chart' as IconName, text: `MTF ${m[1]}`, tip: `${m[1]} of the 4 timeframes (M5, M15, H1, H4) agree` } : MAP[t]; if (v && !seen.has(v.text + v.icon)) { seen.add(v.text + v.icon); out.push(v); } } return out; };
