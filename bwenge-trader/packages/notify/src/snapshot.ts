import type { Candle, Drawing, Signal } from '@bwenge/engine';

/**
 * A picture of the setup as SVG: the last candles, the supply and demand zones, and the signal as green reward and red risk boxes with
 * entry, stop and target lines. Pure text in, text out, so it can be tested and turned into a PNG for email and push.
 */
export function renderSnapshotSvg(opts: { candles: Candle[]; signal: Signal; drawings?: Drawing[]; width?: number; height?: number; bars?: number }): string {
  const W = opts.width ?? 960, H = opts.height ?? 540, pad = { l: 12, r: 78, t: 40, b: 26 }; const s = opts.signal, f = (n: number) => n.toFixed(s.digits ?? 2);
  const sigIx = opts.candles.findIndex((c) => c.time >= s.time - 1);
  const slice = opts.candles.slice(-(opts.bars ?? 90)); if (!slice.length) return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#0b0e13"/></svg>`;
  const prices = [...slice.flatMap((c) => [c.high, c.low]), s.entryPrice, s.stopLoss, ...s.takeProfits];
  let lo = Math.min(...prices), hi = Math.max(...prices); const m = (hi - lo) * 0.06; lo -= m; hi += m;
  const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b, n = slice.length, step = pw / (n + 14), cw = Math.max(2, step * 0.62);
  const y = (p: number) => pad.t + ((hi - p) / (hi - lo)) * ph, x = (i: number) => pad.l + step * (i + 0.5);
  const firstTime = slice[0]!.time, barMs = slice.length > 1 ? slice[1]!.time - slice[0]!.time : 900_000;
  const xt = (t: number) => pad.l + step * (Math.max(0, (t - firstTime) / barMs) + 0.5);
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="sans-serif">`, `<rect width="${W}" height="${H}" fill="#0b0e13"/>`];
  for (let i = 0; i <= 4; i++) { const p = lo + ((hi - lo) * i) / 4, yy = y(p); out.push(`<line x1="${pad.l}" x2="${W - pad.r}" y1="${yy.toFixed(1)}" y2="${yy.toFixed(1)}" stroke="#ffffff" stroke-opacity="0.06"/><text x="${W - pad.r + 6}" y="${(yy + 4).toFixed(1)}" fill="#8b95a5" font-size="12">${f(p)}</text>`); }
  for (const d of opts.drawings ?? []) if (d.type === 'zone' && (d.kind === 'demand' || d.kind === 'supply') && d.high >= lo && d.low <= hi) { const c = d.kind === 'demand' ? '34,197,154' : '240,82,82'; const x1 = Math.max(pad.l, xt(d.from)); out.push(`<rect x="${x1.toFixed(1)}" y="${y(Math.min(d.high, hi)).toFixed(1)}" width="${(W - pad.r - x1).toFixed(1)}" height="${Math.max(1, y(Math.max(d.low, lo)) - y(Math.min(d.high, hi))).toFixed(1)}" fill="rgba(${c},0.12)" stroke="rgba(${c},0.5)"/>`); }
  slice.forEach((c, i) => { const up = c.close >= c.open, col = up ? '#22c59a' : '#f05252', top = y(Math.max(c.open, c.close)), bot = y(Math.min(c.open, c.close)); out.push(`<line x1="${x(i).toFixed(1)}" x2="${x(i).toFixed(1)}" y1="${y(c.high).toFixed(1)}" y2="${y(c.low).toFixed(1)}" stroke="${col}"/><rect x="${(x(i) - cw / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${cw.toFixed(1)}" height="${Math.max(1, bot - top).toFixed(1)}" fill="${col}"/>`); });
  const x0 = sigIx >= 0 ? Math.max(pad.l, xt(s.time)) : x(n - 1) + step, x1 = W - pad.r, yE = y(s.entryPrice), yS = y(s.stopLoss), yT = y(s.takeProfits[0]!);
  out.push(`<rect x="${x0.toFixed(1)}" y="${Math.min(yE, yT).toFixed(1)}" width="${(x1 - x0).toFixed(1)}" height="${Math.abs(yT - yE).toFixed(1)}" fill="rgba(34,197,154,0.16)" stroke="rgba(34,197,154,0.6)"/>`);
  out.push(`<rect x="${x0.toFixed(1)}" y="${Math.min(yE, yS).toFixed(1)}" width="${(x1 - x0).toFixed(1)}" height="${Math.abs(yS - yE).toFixed(1)}" fill="rgba(240,82,82,0.16)" stroke="rgba(240,82,82,0.6)"/>`);
  const line = (yy: number, col: string, label: string, dash = '') => out.push(`<line x1="${x0.toFixed(1)}" x2="${x1}" y1="${yy.toFixed(1)}" y2="${yy.toFixed(1)}" stroke="${col}" stroke-width="1.5"${dash ? ` stroke-dasharray="${dash}"` : ''}/><text x="${W - pad.r + 6}" y="${(yy + 4).toFixed(1)}" fill="${col}" font-size="12" font-weight="bold">${label}</text>`);
  line(yE, '#e6b84a', f(s.entryPrice)); line(yS, '#f05252', f(s.stopLoss)); s.takeProfits.forEach((tp, i) => line(y(tp), '#22c59a', f(tp), i ? '5 4' : ''));
  out.push(`<text x="${pad.l}" y="26" fill="${s.direction === 'long' ? '#22c59a' : '#f05252'}" font-size="20" font-weight="bold">${s.direction === 'long' ? 'BUY' : 'SELL'} ${s.symbol} ${f(s.entryPrice)}</text><text x="${W - pad.r}" y="26" fill="#8b95a5" font-size="13" text-anchor="end">${s.timeframe} · RR 1:${s.riskReward.toFixed(1)} · ${s.confidence}%</text>`);
  out.push(`<text x="${pad.l}" y="${H - 8}" fill="#5f6978" font-size="11">AI analysis, not financial advice · trading can lose money</text></svg>`);
  return out.join('');
}
