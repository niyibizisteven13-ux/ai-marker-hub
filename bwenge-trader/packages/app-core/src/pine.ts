import type { Drawing, Signal } from '@bwenge/engine';

const esc = (s: string) => s.replace(/["\\\n\r]/g, ' ').slice(0, 40);
const COLOR = { bull: 'color.rgb(34,197,154', bear: 'color.rgb(240,82,82', gold: 'color.rgb(230,184,74', blue: 'color.rgb(96,165,250', grey: 'color.rgb(150,160,175', purple: 'color.rgb(167,139,250' };
const col = (c: keyof typeof COLOR, a?: number) => `${COLOR[c]}${a === undefined ? '' : `, ${a}`})`;

/**
 * A TradingView Pine Script (v5) that draws what Bwenge found, natively on the person's own chart: zones as boxes, levels as lines, and each
 * active signal's entry, stop and targets. It is a snapshot (re-copy it to refresh). Times are Unix milliseconds, so it works on any timeframe.
 */
/** Ticker words that mean the right chart for each market; anything else gets a warning on the chart. */
const TICKERS: Record<string, string[]> = { XAUUSD: ['XAU', 'GOLD'], BTCUSD: ['BTC', 'XBT'] };

export function toPine(drawings: Drawing[], signals: readonly Signal[], now: number, barMs: number, symbol = 'XAUUSD', digits = 2): string {
  const num = (n: number) => n.toFixed(digits);
  const sym = esc(symbol), words = TICKERS[symbol] ?? [sym];
  const out: string[] = ['//@version=5', `indicator("Fidxtrade ${sym}", overlay=true, max_boxes_count=100, max_lines_count=200, max_labels_count=100)`, `// ${sym} levels. Snapshot ${new Date(now).toISOString().slice(0, 16)} UTC. Analysis only, not financial advice. Re-copy from Fidxtrade to refresh.`,
    `rightChart = ${words.map((w) => `not na(str.pos(str.upper(syminfo.ticker), "${w}"))`).join(' or ')}`,
    `if barstate.islast and not rightChart\n    label.new(bar_index, close, "Fidxtrade: these levels are for ${sym}, this chart is " + syminfo.ticker, style=label.style_label_down, color=color.rgb(240,82,82), textcolor=color.white)`];
  const far = now + 20 * barMs;
  let boxes = 0, lines = 0;
  for (const d of drawings) {
    if (d.type === 'zone' && boxes < 90) {
      const c = d.kind === 'demand' ? 'bull' : d.kind === 'supply' ? 'bear' : d.side === 'bull' ? 'purple' : 'gold'; boxes++;
      out.push(`box.new(${d.from}, ${num(d.high)}, ${d.to ?? far}, ${num(d.low)}, xloc=xloc.bar_time, extend=${d.to === null ? 'extend.right' : 'extend.none'}, bgcolor=${col(c, 88)}, border_color=${col(c)}, text="${esc(d.label)}", text_size=size.tiny, text_color=${col(c)})`);
    } else if (d.type === 'line' && lines < 150 && !signals.some((s) => d.id.startsWith(`${s.id}:`))) {
      const c = d.kind === 'support' ? 'bull' : d.kind === 'resistance' ? 'bear' : d.kind === 'liquidity' ? 'gold' : d.kind === 'bos' || d.kind === 'choch' ? 'blue' : 'grey'; lines++;
      out.push(`line.new(${d.from}, ${num(d.price)}, ${d.to ?? far}, ${num(d.price)}, xloc=xloc.bar_time, extend=${d.to === null ? 'extend.right' : 'extend.none'}, color=${col(c)}, style=line.style_dashed)`);
      out.push(`label.new(${d.to ?? far}, ${num(d.price)}, "${esc(d.label)}", xloc=xloc.bar_time, style=label.style_none, textcolor=${col(c)}, size=size.tiny)`);
    }
  }
  for (const s of signals.filter((x) => x.status === 'pending' || x.status === 'triggered').slice(0, 3)) {
    const risk = Math.abs(s.entryPrice - s.stopLoss), t0 = s.time, t1 = Math.max(s.expiresAt, s.time + 8 * barMs), tp1 = s.takeProfits[0]!;
    out.push(`box.new(${t0}, ${num(Math.max(s.entryPrice, tp1))}, ${t1}, ${num(Math.min(s.entryPrice, tp1))}, xloc=xloc.bar_time, bgcolor=${col('bull', 85)}, border_color=${col('bull')})`);
    out.push(`box.new(${t0}, ${num(Math.max(s.entryPrice, s.stopLoss))}, ${t1}, ${num(Math.min(s.entryPrice, s.stopLoss))}, xloc=xloc.bar_time, bgcolor=${col('bear', 85)}, border_color=${col('bear')})`);
    out.push(`line.new(${t0}, ${num(s.entryPrice)}, ${t1}, ${num(s.entryPrice)}, xloc=xloc.bar_time, color=${col('gold')}, width=2)`);
    out.push(`label.new(${t0}, ${num(s.entryPrice)}, "${s.direction === 'long' ? 'BUY' : 'SELL'} ${num(s.entryPrice)}  RR 1:${s.riskReward.toFixed(1)}", xloc=xloc.bar_time, style=${s.direction === 'long' ? 'label.style_label_up' : 'label.style_label_down'}, color=${col('gold')}, textcolor=color.black, size=size.small)`);
    out.push(`label.new(${t1}, ${num(s.stopLoss)}, "SL ${num(s.stopLoss)} (${num(risk)})", xloc=xloc.bar_time, style=label.style_label_left, color=${col('bear')}, textcolor=color.white, size=size.tiny)`);
    s.takeProfits.forEach((tp, i) => out.push(`label.new(${t1}, ${num(tp)}, "TP${i + 1} ${num(tp)} (${(Math.abs(tp - s.entryPrice) / risk).toFixed(1)}R)", xloc=xloc.bar_time, style=label.style_label_left, color=${col('bull')}, textcolor=color.white, size=size.tiny)`));
  }
  return out.join('\n') + '\n';
}
