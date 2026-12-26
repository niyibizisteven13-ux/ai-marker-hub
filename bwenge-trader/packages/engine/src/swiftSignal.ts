import type { Candle, EngineConfig, NewsEvent, Signal, Timeframe } from './types.js';
import { TF_MS } from './types.js';
import { swiftSetup, swiftState, swiftStructure, swiftTrend } from './swift.js';
import { sessionsAt } from './levels.js';
import { newsBlock, spreadProblem } from './filters.js';
import { freezeSignal, hashId } from './signalState.js';

const MTF: Timeframe[] = ['M5', 'M15', 'H1', 'H4'];

/**
 * The Swift strategy's signal for the LAST closed candle, if the trend flipped on it. Entry is that candle's close; the stop and the two
 * targets follow the indicator (band and/or ATR stop, 1.5R and 3R). Confidence counts how many of the M5, M15, H1 and H4 trends agree, plus a
 * recent break of structure in the same direction. The same session, news and spread filters as the other strategy apply.
 */
export function swiftSignal(c: Candle[], sets: Partial<Record<Timeframe, Candle[]>>, cfg: EngineConfig, news: NewsEvent[], spread: number | undefined): { signal: Signal | null; line: Array<{ time: number; value: number; dir: 1 | -1; pending: boolean }>; why: string } {
  const sc = cfg.swiftConfig, bars = swiftTrend(c, sc), last = c.length - 1, b = bars[last];
  const line = bars.flatMap((x, i) => (x && i >= c.length - 300 ? [{ time: c[i]!.time, value: x.line, dir: x.dir, pending: x.pending }] : []));
  if (!b) return { signal: null, line, why: 'Swift: not enough candles yet' };
  if (b.flip === 0) return { signal: null, line, why: `Swift: no new trend flip (trend is ${b.dir === 1 ? 'bullish' : 'bearish'}${b.pending ? ', a reversal is pending' : ''})` };
  const setup = swiftSetup(c, bars, last, sc, 10 ** -(cfg.digits ?? 2)); if (!setup) return { signal: null, line, why: 'Swift: no valid stop yet' };
  const long = setup.direction === 'long', closeTime = c[last]!.time + TF_MS[cfg.entryTimeframe], dirNum = long ? 1 : -1;
  const sess = sessionsAt(closeTime, cfg.sessions); if (cfg.allowedSessions.length && !sess.some((s) => cfg.allowedSessions.includes(s))) return { signal: null, line, why: 'Swift: flip outside the allowed sessions' };
  const ev = newsBlock(closeTime, news, cfg.news.windowBeforeMin, cfg.news.windowAfterMin); if (ev) return { signal: null, line, why: `Swift: flip inside the news window of ${ev.title}` };
  const sp = spreadProblem(spread, setup.risk, cfg.risk.maxSpreadPrice, cfg.risk.maxSpreadRiskFraction, cfg.digits); if (sp) return { signal: null, line, why: `Swift: ${sp}` };

  // How many timeframes agree (the chart's own timeframe uses the bars just computed).
  const agree: string[] = [], against: string[] = []; let checked = 0;
  for (const tf of MTF) { const state = tf === cfg.entryTimeframe ? b.dir : swiftState(sets[tf] ?? [], sc); if (!state) continue; checked++; const d = Math.sign(state); if (Math.abs(state) === 1 && d === dirNum) agree.push(tf); else if (d === -dirNum) against.push(tf); }
  const brk = [...swiftStructure(c, sc.pivotLen)].reverse().find((x) => x.direction === (long ? 'up' : 'down') && last - x.breakIndex <= 20);
  let pts = 45 + 10 * agree.length + (brk ? (brk.kind === 'CHoCH' ? 10 : 8) : 0) - (against.includes('H4') ? 12 : 0) - (against.includes('H1') ? 6 : 0);
  const confidence = Math.max(0, Math.min(100, Math.round(pts)));
  if (confidence < cfg.risk.minConfidence) return { signal: null, line, why: `Swift: flip found but confidence ${confidence} is below ${cfg.risk.minConfidence} (${agree.length} of ${checked} timeframes agree)` };

  const reasons = [`Swift trend turned ${long ? 'bullish' : 'bearish'} and was confirmed on the candle close`, `${agree.length} of ${checked} timeframes agree (${agree.join(', ') || 'none'})${against.length ? `; against: ${against.join(', ')}` : ''}`];
  if (brk) reasons.push(`${brk.kind} ${long ? 'up' : 'down'} within the last 20 candles`);
  const f2 = (n: number) => n.toFixed(cfg.digits ?? 2);
  reasons.push(`Stop ${f2(setup.stop)} beyond ${sc.stopMode === 'band_atr' ? 'the trend band and ATR' : 'ATR'}; targets ${f2(setup.tp1)} (${sc.tp1RR}R) and ${f2(setup.tp2)}`);
  const tags = ['swift', 'swift_flip', `swift_mtf_${agree.length}`, ...(brk ? [brk.kind.toLowerCase()] : []), ...sess.map((s) => `session_${s}`)];
  const round = (n: number) => Number(n.toFixed(cfg.digits ?? 2)), rr = Math.abs(setup.tp1 - setup.entry) / setup.risk;
  const base = { ...(cfg.digits !== undefined ? { digits: cfg.digits } : {}), symbol: cfg.symbol, timeframe: cfg.entryTimeframe, time: closeTime, direction: setup.direction, entryPrice: round(setup.entry), stopLoss: round(setup.stop), takeProfits: [round(setup.tp1), round(setup.tp2)], riskReward: Math.round(rr * 100) / 100, confidence, reasons, tags, invalidationLevel: round(setup.stop), expiresAt: closeTime + cfg.risk.validBars * TF_MS[cfg.entryTimeframe], status: 'pending' as const };
  return { signal: freezeSignal({ id: `${cfg.symbol}-${cfg.entryTimeframe}-${closeTime}-${setup.direction}-swift-${hashId(`${base.entryPrice}|${base.stopLoss}`)}`, ...base }), line, why: '' };
}
