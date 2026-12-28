import { specOf } from '@bwenge/data';
import type { Signal } from '@bwenge/engine';
import type { Outlook } from './predict.js';
import type { PaperOrder } from './paper.js';
import { DEFAULT_BREAKOUT, type BreakoutConfig } from './breakout.js';
import type { Mode } from './pending.js';
import { CHAMPION, pickSide, type Variant } from './shadow.js';

/**
 * The AI bot: trades a demo account on its own, with four "brains" kept apart so their results can be compared honestly.
 *  - model:  the logistic-regression model trained on every possible entry of the last year; it trades only when that model, tested on newer
 *            data it never saw, is better than guessing AND sees an edge now. It uses exactly the rules the model learned
 *            (enter at the close, stop 1.5 ATR, target 1.5R, out after 48 bars).
 *  - engine: follows the rules engine's own signals (its entry, stop and target).
 *  - ifa:    the IFA brain (ifaBrain.ts), a network of about five million numbers that reads the candles themselves and the twenty chart patterns. Until
 *            it has beaten guessing on newer candles it only practises: paper money, a quarter of the size.
 *  - trend:  follows the big moves of the coins over weeks (trend.ts). It keeps a paper book of its own, because it holds many small parts instead of
 *            single trades. It never trades real money, whichever way in the bot uses.
 * Every trade of the first three still passes the same limits: market open, fresh data, no big news, one trade per brain per market, a daily loss stop, and the
 * trade memory's warning when trades like it have mostly lost.
 * There are two ways in. `market` is the one above, on paper money only. `stops` waits outside a quiet range with a buy stop and a sell stop
 * (breakout.ts decides, pending.ts carries it out), on paper money or, when the owner chose and confirmed it, at their own broker.
 */
export type Brain = 'model' | 'engine' | 'ifa' | 'trend';
export interface BotConfig { on: boolean; riskPercent: number; dailyLossR: number; brains: Record<Brain, boolean>; entry: 'market' | 'stops'; mode: Mode; stops: BreakoutConfig }
export const DEFAULT_BOT: BotConfig = { on: true, riskPercent: 1, dailyLossR: 3, brains: { model: true, engine: true, ifa: true, trend: true }, entry: 'market', mode: 'paper', stops: { ...DEFAULT_BREAKOUT, pace: 'slow' } };
/** The rules the move book (the model's training data) used, so the model's numbers mean what they say. */
export const MODEL_RULES = { stopAtr: 1.5, rr: 1.5, maxBars: 48 } as const;
/** How much of the usual size the IFA brain practises with, and how far above its usual rate a chance has to be. */
export const PRACTICE = { size: 0.25, edge: 0.05 } as const;

export interface MarketView {
  symbol: string; price: number; /** ATR(14) of the M15 candles, as in training. */ atr: number; open: boolean; /** A reason not to trade on this data (stale, delayed, missing). */ dataProblem?: string;
  newsBlock?: string | null; /** How careful to be because of news and volatility. */ caution?: Caution; outlook: Outlook | null; /** Why the model cannot be used yet, when there is no outlook. */ modelNote?: string; /** What the IFA brain makes of this candle, or why it cannot say. */ ifa?: { outlook: Outlook; sees: string[] } | string; engineSignal?: Signal;
}
import { cautionText, NORMAL, type Caution } from './caution.js';
export type Decision =
  | { brain: 'model' | 'ifa'; direction: 'long' | 'short'; entry: number; stop: number; target: number; rr: number; maxBars: number; /** Size multiplier from the learned rulebook (1 = normal). */ mult: number; why: string }
  | { brain: 'engine'; signal: Signal; mult: number; why: string }
  | { brain: Brain | 'all'; skip: string };

const r2 = (n: number, d = 2) => { const f = 10 ** d; return Math.round(n * f) / f; };
const pct = (x: number) => `${Math.round(x * 100)}%`;

/** What holds for both ways in: a reason not to trade this market at all now, or null. */
export function gate(v: Pick<MarketView, 'symbol' | 'open' | 'dataProblem' | 'newsBlock'>, cfg: BotConfig, todayR: number): string | null {
  if (!cfg.on) return 'The bot is switched off.'; if (!v.open) return `${specOf(v.symbol).name} is closed.`; if (v.dataProblem) return v.dataProblem;
  if (todayR <= -cfg.dailyLossR) return `Daily loss stop: ${r2(todayR)}R today (limit -${cfg.dailyLossR}R). Trading again tomorrow (UTC).`; return v.newsBlock ?? null;
}
/** What the bot would do on this market right now. Pure: the caller executes the trades and logs the skips. */
/** What the learning loop adds: the champion variant whose rules the real demo account trades, and the rulebook's size multiplier for a trade. */
export interface Learned { champion: Variant; sizeMult: (direction: 'long' | 'short') => number }
export function decide(v: MarketView, cfg: BotConfig, mine: PaperOrder[], todayR: number, warn: (direction: 'long' | 'short', why: string) => string | null, learned: Learned = { champion: CHAMPION, sizeMult: () => 1 }): Decision[] {
  const no = gate(v, cfg, todayR); if (no) return [{ brain: 'all', skip: no }];
  const cau = v.caution ?? NORMAL; if (cau.level === 'severe') return [{ brain: 'all', skip: cautionText(cau) }];
  const against = (dir: 'long' | 'short') => (cau.lean && ((cau.lean === 'up') !== (dir === 'long')) ? `News caution: the news leans ${cau.lean}, so the bot will not trade ${dir === 'long' ? 'long' : 'short'} against it (${cau.reasons.join(', ')}).` : null);
  const live = (b: Brain) => mine.some((o) => (o.status === 'pending' || o.status === 'open') && o.tag === b);
  const out: Decision[] = [];

  if (cfg.brains.model) {
    const o = v.outlook;
    if (live('model')) out.push({ brain: 'model', skip: 'Already in a model trade on this market.' });
    else if (!o) out.push({ brain: 'model', skip: v.modelNote ?? 'The model is not trained yet.' });
    else {
      const ch0 = learned.champion, ch = cau.level === 'normal' ? ch0 : { ...ch0, minEdge: ch0.minEdge + cau.extraEdge, stopAtr: +(ch0.stopAtr * cau.stopMult).toFixed(2), maxBars: Math.max(8, Math.round(ch0.maxBars * cau.barsMult)) }, dir = pickSide(o, ch);
      if (!dir) {
        const q = o.quality.buy.verdict === 'useful' || o.quality.sell.verdict === 'useful' ? 'no edge right now' : 'the model is not better than guessing on newer data, so it does not trade';
        out.push({ brain: 'model', skip: ch.requireUseful ? `Model: ${q} (buy ${pct(o.buy.chance)} vs typical ${pct(o.buy.base)}, sell ${pct(o.sell.chance)} vs typical ${pct(o.sell.base)}).` : `Model: no side is ${pct(ch.minEdge)} or more above its usual rate (buy ${pct(o.buy.chance)} vs ${pct(o.buy.base)}, sell ${pct(o.sell.chance)} vs ${pct(o.sell.base)}).` });
      } else if (!(v.atr > 0) || !(v.price > 0)) out.push({ brain: 'model', skip: 'No ATR or price to size the stop.' });
      else {
        const side = dir === 'long' ? o.buy : o.sell, d = dir === 'long' ? 1 : -1, risk = v.atr * ch.stopAtr, entry = r2(v.price), stop = r2(v.price - d * risk), target = r2(v.price + d * risk * ch.rr);
        const q = dir === 'long' ? o.quality.buy : o.quality.sell, why = `Model: ${dir === 'long' ? 'buy' : 'sell'} chance ${pct(side.chance)} vs typical ${pct(side.base)}, expected ${side.expectedR}R; tested on newer data: ${q.text}${ch.id === 'champion' && (ch.stopAtr !== MODEL_RULES.stopAtr || ch.rr !== MODEL_RULES.rr || ch.maxBars !== MODEL_RULES.maxBars) ? ` Trading the learned champion rules: ${ch.stopAtr} ATR stop, ${ch.rr}R target.` : ''}`;
        const w = against(dir) ?? warn(dir, why); if (w) out.push({ brain: 'model', skip: w }); else out.push({ brain: 'model', direction: dir, entry, stop, target, rr: ch.rr, maxBars: ch.maxBars, mult: +(learned.sizeMult(dir) * cau.sizeMult).toFixed(3), why: cau.level === 'normal' ? why : `${why} ${cautionText(cau)}` });
      }
    }
  }
  if (cfg.brains.ifa && v.ifa) {
    const say = (skip: string) => { out.push({ brain: 'ifa', skip }); };
    if (typeof v.ifa === 'string') say(v.ifa); else if (live('ifa')) say('Already in a trade of its own on this market.'); else if (!(v.atr > 0) || !(v.price > 0)) say('No ATR or price to size the stop.');
    else {
      const o = v.ifa.outlook, sure = o.lean !== 'none', eb = o.buy.chance - o.buy.base, es = o.sell.chance - o.sell.base, dir = sure ? (o.lean === 'buy' ? 'long' as const : 'short' as const) : Math.max(eb, es) >= PRACTICE.edge + cau.extraEdge ? (eb >= es ? 'long' as const : 'short' as const) : null, seen = v.ifa.sees.length ? ` It sees: ${v.ifa.sees.join(', ')}.` : '';
      if (!dir) say(`No edge: buy ${pct(o.buy.chance)} vs usual ${pct(o.buy.base)}, sell ${pct(o.sell.chance)} vs usual ${pct(o.sell.base)}.${seen}`);
      else {
        const d = dir === 'long' ? 1 : -1, side = dir === 'long' ? o.buy : o.sell, risk = v.atr * MODEL_RULES.stopAtr * cau.stopMult, entry = r2(v.price, 5), stop = r2(v.price - d * risk, 5), target = r2(v.price + d * risk * MODEL_RULES.rr, 5), why = `IFA brain: ${dir === 'long' ? 'buy' : 'sell'} chance ${pct(side.chance)} vs usual ${pct(side.base)}.${seen}${sure ? '' : ' Practice, a quarter of the size: it has not beaten guessing on newer candles yet.'}`, w = against(dir) ?? warn(dir, why);
        if (w) say(w); else out.push({ brain: 'ifa', direction: dir, entry, stop, target, rr: MODEL_RULES.rr, maxBars: MODEL_RULES.maxBars, mult: +(cau.sizeMult * (sure ? 1 : PRACTICE.size)).toFixed(3), why });
      }
    }
  }
  if (cfg.brains.engine) {
    const s = v.engineSignal;
    if (live('engine')) out.push({ brain: 'engine', skip: 'Already in an engine trade on this market.' });
    else if (!s) out.push({ brain: 'engine', skip: 'The engine has no active signal.' });
    else if (mine.some((o) => o.signal.id === botSignalId(s))) out.push({ brain: 'engine', skip: 'Already took this engine signal.' });
    else { const why = `Engine signal: ${s.reasons.slice(0, 2).join('; ') || 'rules met'}`, w = against(s.direction) ?? warn(s.direction, why); out.push(w ? { brain: 'engine', skip: w } : { brain: 'engine', signal: { ...s, id: botSignalId(s), tags: [...s.tags.filter((t) => t !== 'ai'), 'bot'] }, mult: cau.sizeMult, why: cau.level === 'normal' ? why : `${why} ${cautionText(cau)}` }); }
  }
  return out;
}
/** The bot's copy of an engine signal (its own id, so it never collides with a person following the same signal). */
export const botSignalId = (s: Signal) => (s.id.startsWith('bot-') ? s.id : `bot-${s.id}`);

/** A plain verdict on whether the bot is making money, that never overstates a small sample. */
export function verdictOf(st: { trades: number; totalR: number; profitFactor: number | null; winRate: number }, balance: number, start: number): string {
  const money = `${balance >= start ? '+' : '-'}$${Math.abs(Math.round(balance - start)).toLocaleString('en-US')}`;
  if (!st.trades) return 'No finished trades yet. The bot trades only when its rules and limits allow, so this can take hours.';
  if (st.trades < 30) return `Too early to judge: ${st.trades} finished trade${st.trades > 1 ? 's' : ''} (${money}, ${st.totalR >= 0 ? '+' : ''}${st.totalR}R). About 30 trades are needed before the result means anything.`;
  if (st.totalR > 0 && (st.profitFactor ?? 0) >= 1.1) return `Making money so far on paper: ${money}, ${st.totalR}R over ${st.trades} trades (profit factor ${st.profitFactor}). Real trading has extra costs; keep watching.`;
  if (st.totalR > 0) return `Slightly up on paper (${money}, ${st.totalR}R over ${st.trades} trades), but the profit factor (${st.profitFactor ?? '-'}) is too thin to rely on.`;
  return `Losing money on paper: ${money}, ${st.totalR}R over ${st.trades} trades. Do not trade this for real.`;
}
