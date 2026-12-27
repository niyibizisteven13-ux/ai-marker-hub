import type { Candle, Drawing, Signal } from '@bwenge/engine';

/** What a trade needs to be drawn: any signal, a paper order or an AI plan. */
export type Setup = Pick<Signal, 'symbol' | 'direction' | 'entryPrice' | 'stopLoss' | 'takeProfits' | 'riskReward' | 'time' | 'timeframe'> & { digits?: number; confidence?: number };
const xml = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/**
 * A picture of the setup as SVG: the last candles, the supply and demand zones, and the signal as green reward and red risk boxes with
 * entry, stop and target lines. Pure text in, text out, so it can be tested and turned into a PNG for email and push.
 */
export function renderSnapshotSvg(opts: { candles: Candle[]; signal?: Setup; /** Without a trade: what the picture shows, and the level it is about. */ market?: { title: string; note?: string; digits: number; level?: number }; drawings?: Drawing[]; width?: number; height?: number; bars?: number }): string {
  const W = opts.width ?? 960, H = opts.height ?? 540, pad = { l: 12, r: 78, t: 40, b: 26 }; const s = opts.signal, mk = opts.market, f = (n: number) => n.toFixed(s ? s.digits ?? 2 : mk?.digits ?? 2);
  const slice = opts.candles.slice(-(opts.bars ?? 90)); if (!slice.length) return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#000000"/></svg>`;
  const prices = [...slice.flatMap((c) => [c.high, c.low]), ...(s ? [s.entryPrice, s.stopLoss, ...s.takeProfits] : mk?.level !== undefined ? [mk.level] : [])];
  const sigIx = s ? slice.findIndex((c) => c.time >= s.time - 1) : -1;
  let lo = Math.min(...prices), hi = Math.max(...prices); const m = (hi - lo) * 0.06; lo -= m; hi += m;
  const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b, n = slice.length, step = pw / (n + 14), cw = Math.max(2, step * 0.62);
  const y = (p: number) => pad.t + ((hi - p) / (hi - lo)) * ph, x = (i: number) => pad.l + step * (i + 0.5);
  const firstTime = slice[0]!.time, barMs = slice.length > 1 ? slice[1]!.time - slice[0]!.time : 900_000;
  const xt = (t: number) => pad.l + step * (Math.max(0, (t - firstTime) / barMs) + 0.5);
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="sans-serif">`, `<rect width="${W}" height="${H}" fill="#000000"/>`];
  // The labels on the right: levels first, moved apart where they would touch, and a grid price only where there is room.
  const last = slice[n - 1]!.close, marks: Array<{ p: number; col: string; dash?: string; full?: boolean }> = s ? [{ p: s.entryPrice, col: '#e6b84a' }, { p: s.stopLoss, col: '#ff6b6b' }, ...s.takeProfits.map((p, i) => ({ p, col: '#3ecf8e', ...(i ? { dash: '5 4' } : {}) }))] : [...(mk?.level !== undefined ? [{ p: mk.level, col: '#e6b84a', full: true }] : []), { p: last, col: '#ffffff', dash: '2 4', full: true }];
  const spots = marks.map((k) => ({ ...k, at: y(k.p) })).sort((a, b) => a.at - b.at); for (let i = 1; i < spots.length; i++) if (spots[i]!.at - spots[i - 1]!.at < 14) spots[i]!.at = spots[i - 1]!.at + 14;
  for (let i = 0; i <= 4; i++) { const p = lo + ((hi - lo) * i) / 4, yy = y(p); out.push(`<line x1="${pad.l}" x2="${W - pad.r}" y1="${yy.toFixed(1)}" y2="${yy.toFixed(1)}" stroke="#ffffff" stroke-opacity="0.06"/>${spots.some((k) => Math.abs(k.at - yy) < 15) ? '' : `<text x="${W - pad.r + 6}" y="${(yy + 4).toFixed(1)}" fill="#8b95a5" font-size="12">${f(p)}</text>`}`); }
  for (const d of opts.drawings ?? []) if (d.type === 'zone' && (d.kind === 'demand' || d.kind === 'supply') && d.high >= lo && d.low <= hi) { const c = d.kind === 'demand' ? '62,207,142' : '255,107,107'; const x1 = Math.max(pad.l, xt(d.from)); out.push(`<rect x="${x1.toFixed(1)}" y="${y(Math.min(d.high, hi)).toFixed(1)}" width="${(W - pad.r - x1).toFixed(1)}" height="${Math.max(1, y(Math.max(d.low, lo)) - y(Math.min(d.high, hi))).toFixed(1)}" fill="rgba(${c},0.12)" stroke="rgba(${c},0.5)"/>`); }
  slice.forEach((c, i) => { const up = c.close >= c.open, col = up ? '#3ecf8e' : '#ff6b6b', top = y(Math.max(c.open, c.close)), bot = y(Math.min(c.open, c.close)); out.push(`<line x1="${x(i).toFixed(1)}" x2="${x(i).toFixed(1)}" y1="${y(c.high).toFixed(1)}" y2="${y(c.low).toFixed(1)}" stroke="${col}"/><rect x="${(x(i) - cw / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${cw.toFixed(1)}" height="${Math.max(1, bot - top).toFixed(1)}" fill="${col}"/>`); });
  const x0 = !s ? pad.l : sigIx >= 0 ? Math.max(pad.l, xt(s.time)) : slice[0]!.time > s.time ? pad.l : x(n - 1) + step, x1 = W - pad.r;
  if (s) for (const [to, c] of [[s.takeProfits[0]!, '62,207,142'], [s.stopLoss, '255,107,107']] as const) { const a = y(s.entryPrice), b = y(to); out.push(`<rect x="${x0.toFixed(1)}" y="${Math.min(a, b).toFixed(1)}" width="${(x1 - x0).toFixed(1)}" height="${Math.abs(b - a).toFixed(1)}" fill="rgba(${c},0.16)" stroke="rgba(${c},0.6)"/>`); }
  for (const k of spots) { const yy = y(k.p).toFixed(1); out.push(`<line x1="${x0.toFixed(1)}" x2="${x1}" y1="${yy}" y2="${yy}" stroke="${k.col}" stroke-width="${k.full && k.dash ? 1 : 1.5}"${k.dash ? ` stroke-dasharray="${k.dash}"` : ''}/><text x="${W - pad.r + 6}" y="${(k.at + 4).toFixed(1)}" fill="${k.col}" font-size="12" font-weight="bold">${f(k.p)}</text>`); }
  const head = s ? `${s.direction === 'long' ? 'BUY' : 'SELL'} ${s.symbol} ${f(s.entryPrice)}` : mk?.title ?? '', side = s ? `${s.timeframe} · RR 1:${s.riskReward.toFixed(1)}${s.confidence ? ` · ${s.confidence}%` : ''}` : mk?.note ?? '';
  out.push(`<text x="${pad.l}" y="26" fill="${!s ? '#ffffff' : s.direction === 'long' ? '#3ecf8e' : '#ff6b6b'}" font-size="20" font-weight="bold">${xml(head)}</text><text x="${W - pad.r}" y="26" fill="#8b95a5" font-size="13" text-anchor="end">${xml(side)}</text>`);
  out.push(`<text x="${pad.l}" y="${H - 8}" fill="#5f6978" font-size="11">AI analysis, not financial advice · trading can lose money</text></svg>`);
  return out.join('');
}
