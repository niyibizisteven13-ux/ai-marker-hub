import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { advanceSignal, TF_MS, CHANNEL, channelPlan, channelStop, resultR, type Candle, type ChannelLevels, type Signal } from '@bwenge/engine';
import { planToSignal, suggestedLots, type CheckedOrder, type CheckedPlan, type Frame, type Leg } from '@bwenge/core';
import { SPAN } from './thesis.js';
import { lotValue, specOf } from '@bwenge/data';
import { explainOutcome, type TradeContext } from './lessons.js';

export type PaperSource = 'ai' | 'engine' | 'manual' | 'bot';
export interface PaperOrder {
  id: string; source: PaperSource; signal: Signal; lots: number; riskAmount: number; createdAt: number; /** Last candle (open time) already applied to this order. */ lastTime: number; /** It opened inside this candle: only prices seen after that count, not what the candle did before. */ part?: { t: number; hi: number; lo: number };
  status: 'pending' | 'open' | 'closed' | 'cancelled'; outcome?: 'tp' | 'sl' | 'expired' | 'cancelled' | 'manual' | 'timeout'; closedAt?: number; /** Result in R after costs. */ rNet?: number; pnl?: number; note?: string;
  /** The market when it was made (for the trade memory). */ ctx?: TradeContext; /** Best price after the fill (for a buy the highest, for a sell the lowest). */ best?: number; /** While waiting: the closest the price came to the entry. */ nearest?: number; /** Why it ended this way, in plain words. */ why?: string;
  /** Which of the bot's brains made it (model or engine). */ tag?: string; /** Closed at the candle's close after this many candles open (the bot's model was trained that way). */ maxBars?: number; barsOpen?: number;
  /** A buy stop or sell stop of the bot, settled price by price. */ stop?: StopOrder; /** The price it was closed at, when that was not its stop or target. */ exit?: number;
  /** The last live price it saw. Before `from`, the candles settle it: there was a hole in the prices. */ saw?: { p: number; at: number; from: number };
}
/** How a buy stop or sell stop lives: it waits until the price reaches it, and fills at the price that is there, spread and slippage included. */
export interface StopOrder { /** The plan it belongs to. */ setup: string; /** When it fills, the other order of the same plan is cancelled. */ oco: boolean; expires: number; /** Closed at the market after this time. */ until: number; holdMs: number; spread: number; slip: number; /** The level asked for; the fill can be worse. */ level: number; /** The last price that was looked at. */ seen: number; /** Part of the usual risk: many small orders count for less in the day's limit. */ part?: number; filledAt?: number; exit?: number; /** Its stop follows the price; this is where it began, so a result is still told in what was at risk. */ first?: number }
export interface PaperAccount { /** What trades made that are too old to be kept one by one. */ carried?: number; start: number; riskPercent: number; autoFollow: { engine: boolean; ai: boolean }; /** False when this person does not want the AI to learn from when they trade. */ teach?: boolean; orders: PaperOrder[]; lastPlan?: { plan: CheckedPlan; at: number; symbol?: string; ctx?: TradeContext }; /** Orders that could not be opened (a refused Confirm, an AI plan the account could not follow), newest last. */ refusals?: Array<{ at: number; text: string }>; createdAt: number }
export interface Stats { trades: number; wins: number; winRate: number; ci: [number, number]; avgR: number; totalR: number; profitFactor: number | null; maxDrawdownR: number; reliable: boolean; curve: number[] }
export interface PaperSnapshot { balance: number; equity: number; floating: number; start: number; riskPercent: number; autoFollow: PaperAccount['autoFollow']; /** AI plans rest until tomorrow after losses in a row. */ resting?: boolean; teach: boolean; open: Array<PaperOrder & { floatingR: number | null; floatingPnl: number | null; /** What the profit is made of, so the app can move it with every price: the price now, money for one whole step of price, and the costs of closing. */ mark: { price: number | null; each?: number; cost?: number } }>; closed: PaperOrder[]; ideas: { plan: CheckedPlan | null; /** The market of that plan. */ symbol?: string }; score: { ai: Stats; engine: Stats; manual: Stats; bot: Stats; all: Stats } }

/** How long an order the person set waits for its price. */
const WAIT_MS = 72 * 3_600_000;
/** How long an AI plan waits for its price. */
const PLAN_WAIT = 24 * 3_600_000;
/** People open as many trades as they like: MAX_OPEN only keeps a runaway program from filling the server. The bot's own account keeps its limit. */
const MAX_OPEN = 500, BOT_OPEN = 6, MAX_KEEP = 2000, MIN_TRADES = 30;
/** Prices further apart than this left a hole, which the candles settle. */
const HOLE = 60_000;
const wilson = (w: number, n: number): [number, number] => { if (!n) return [0, 0]; const z = 1.96, p = w / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n), m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n)); return [Math.max(0, (c - m) / d), Math.min(1, (c + m) / d)]; };
const r2 = (n: number) => Math.round(n * 100) / 100;
/** A price rounded to its market's decimals. */
const px = (n: number, symbol: string) => Number(n.toFixed(specOf(symbol).decimals));
const digitsOf = (symbol: string) => (specOf(symbol).decimals === 2 ? {} : { digits: specOf(symbol).decimals });
/** The market an order trades (older orders are gold). */
export const symbolOf = (o: PaperOrder): string => o.signal.symbol || 'XAUUSD';
export type Prices = number | null | ((symbol: string) => number | null);
const priceFor = (p: Prices, symbol: string) => (typeof p === 'function' ? p(symbol) : symbol === 'XAUUSD' ? p : null);
/** Orders of the many-day break. */
export const BREAK = 'breakout';
/** What an order the person asked for says as its reason. A plan of the AI gives its own. */
const ASKED = 'You asked for it';
/** After this many losing AI trades in a row in one day (UTC), AI plans are not followed until the next. */
export const AI_REST = 3;
const REASON = { full: 'too many open orders.', too_big: 'that size risks more than 5% of the account.' } as const;

/** The numbers that matter, from finished trades only. Fewer than 30 trades is flagged as too few to trust. */
export function statsOf(orders: PaperOrder[]): Stats {
  const done = orders.filter((o) => o.status === 'closed' && o.outcome !== 'expired' && o.outcome !== 'cancelled' && o.rNet !== undefined).sort((a, b) => (a.closedAt ?? 0) - (b.closedAt ?? 0));
  const rs = done.map((o) => o.rNet!), wins = rs.filter((r) => r > 0).length, gain = rs.filter((r) => r > 0).reduce((a, b) => a + b, 0), loss = -rs.filter((r) => r < 0).reduce((a, b) => a + b, 0);
  let cum = 0, peak = 0, dd = 0; const curve = [0]; for (const r of rs) { cum += r; peak = Math.max(peak, cum); dd = Math.max(dd, peak - cum); curve.push(r2(cum)); }
  return { trades: rs.length, wins, winRate: rs.length ? wins / rs.length : 0, ci: wilson(wins, rs.length), avgR: rs.length ? r2(cum / rs.length) : 0, totalR: r2(cum), profitFactor: loss > 0 ? r2(gain / loss) : null, maxDrawdownR: r2(dd), reliable: rs.length >= MIN_TRADES, curve: curve.length > 160 ? curve.filter((_, i) => i % Math.ceil(curve.length / 160) === 0) : curve };
}

/**
 * A simulated account for each person. It follows the rules engine's signals and the AI agent's plans, settles every order candle by candle with the
 * engine's own pessimistic rules (the stop wins a tie), charges spread and slippage, and keeps a scorecard so the AI and the engine can be compared honestly.
 * No real order is ever placed.
 */
export class PaperBook {
  private accounts: Record<string, PaperAccount> = {};
  constructor(private file: string, private opts: { spread?: number; slippage?: number; now?: () => number; start?: number; /** Called once when an order finishes on its own (target, stop or expiry). */ onClose?: (user: string, order: PaperOrder) => void; /** Called when an automatic follow could not be opened. */ onRefuse?: (user: string, text: string) => void; /** Called once when an order is placed (waiting or open), to remember the chart at that moment. */ onOpen?: (user: string, order: PaperOrder) => void; /** Called whenever an order ends for any reason, closed by the person or cancelled included. */ onExit?: (user: string, order: PaperOrder) => void; /** Called for every refusal, notified or not. */ onRefused?: (user: string, text: string) => void } = {}) {
    try { if (existsSync(file)) { const j = JSON.parse(readFileSync(file, 'utf8')) as { accounts?: Record<string, PaperAccount> }; if (j?.accounts && typeof j.accounts === 'object') this.accounts = j.accounts; } } catch { this.accounts = {}; }
  }
  private now() { return (this.opts.now ?? Date.now)(); }
  /** Spread plus slippage in price units: gold uses the server settings, other markets their own spec. */
  private cost(symbol: string) { return symbol === 'XAUUSD' ? (this.opts.spread ?? 0.3) + (this.opts.slippage ?? 0.1) : specOf(symbol).spread + specOf(symbol).slippage; }
  private save() { try { mkdirSync(dirname(this.file), { recursive: true }); const tmp = `${this.file}.tmp`; writeFileSync(tmp, JSON.stringify({ accounts: this.accounts }), { mode: 0o600 }); renameSync(tmp, this.file); } catch { /* the book lives in memory if the disk is not writable */ } }
  account(user: string): PaperAccount { return (this.accounts[user] ??= { start: this.opts.start ?? 10_000, riskPercent: 1, autoFollow: { engine: true, ai: true }, orders: [], createdAt: this.now() }); }
  users(): string[] { return Object.keys(this.accounts); }
  /** Keeps the book small. What the oldest trades made stays in the balance. */
  private trim(a: PaperAccount) {
    if (a.orders.length <= MAX_KEEP) return; const old = this.now() - 2 * 86_400_000, live = (o: PaperOrder) => o.status === 'pending' || o.status === 'open'; a.orders = a.orders.filter((o) => live(o) || !!o.pnl || (o.closedAt ?? 0) > old);
    let over = a.orders.filter((o) => !live(o)).length - MAX_KEEP; if (over > 0) a.orders = a.orders.filter((o) => { if (over <= 0 || live(o)) return true; over--; a.carried = r2((a.carried ?? 0) + (o.pnl ?? 0)); return false; });
  }
  private balance(a: PaperAccount) { return r2(a.start + (a.carried ?? 0) + a.orders.reduce((s, o) => s + (o.pnl ?? 0), 0)); }
  /** The two waiting orders of one break are one trade: only one of them can fill. */
  private openCount(a: PaperAccount) { const on = a.orders.filter((o) => o.status === 'pending' || o.status === 'open'), pairs = new Set<string>(); return on.filter((o) => { if (o.tag !== BREAK || o.status !== 'pending' || !o.stop) return true; if (pairs.has(o.stop.setup)) return false; pairs.add(o.stop.setup); return true; }).length; }
  /** What the AI's decision has to know about one account. */
  standing(user: string) { const a = this.account(user); return { trades: a.orders.filter((o) => o.source === 'ai' && (o.status === 'pending' || o.status === 'open')).map((o) => ({ symbol: symbolOf(o), side: o.signal.direction, status: o.status as 'open' | 'pending', stop: o.signal.stopLoss, broken: o.tag === BREAK, frame: o.signal.timeframe })), full: this.openCount(a) >= (user === 'bot' ? BOT_OPEN : MAX_OPEN), resting: this.resting(user), done: a.orders.filter((o) => o.tag === BREAK && o.status === 'closed' && o.outcome !== 'expired' && Math.floor((o.closedAt ?? 0) / TF_MS[o.signal.timeframe]) === Math.floor(this.now() / TF_MS[o.signal.timeframe])).map((o) => `${symbolOf(o)}|${o.signal.timeframe}`) }; }

  /** Starts following a signal. Returns the order, or a reason it was not taken. */
  follow(user: string, source: PaperSource, signal: Signal, lastCandleTime: number, ctx?: TradeContext, tag?: string, lots?: number): PaperOrder | 'duplicate' | 'full' | 'too_big' {
    const a = this.account(user); if (a.orders.some((o) => o.signal.id === signal.id)) return 'duplicate'; if (this.openCount(a) >= (user === 'bot' ? BOT_OPEN : MAX_OPEN)) return 'full';
    const sym = signal.symbol || 'XAUUSD', contract = lotValue(sym, signal.entryPrice), lot = suggestedLots(this.balance(a), a.riskPercent, signal.entryPrice, signal.stopLoss, { contractSize: contract, lotStep: specOf(sym).lotStep }); if (lots) { if (lots * Math.abs(signal.entryPrice - signal.stopLoss) * contract > this.balance(a) * 0.05 + 1e-6) return 'too_big'; lot.lots = lots; } else if (lot.tooBig) return 'too_big';
    const o: PaperOrder = { id: `${source}-${signal.id}`, source, signal, lots: lot.lots, riskAmount: r2(lot.lots * Math.abs(signal.entryPrice - signal.stopLoss) * contract), createdAt: this.now(), lastTime: lastCandleTime, status: 'pending', ...(ctx ? { ctx } : {}), ...(tag ? { tag } : {}) };
    a.orders.push(o); this.trim(a); this.save(); this.opened(user, o); return o;
  }
  private opened(user: string, o: PaperOrder) { try { this.opts.onOpen?.(user, o); } catch { /* remembering never breaks the book */ } }
  /** The AI's trades that are open or waiting in one market. */
  aiTrades(user: string, symbol: string): PaperOrder[] { return this.account(user).orders.filter((o) => o.source === 'ai' && (o.status === 'pending' || o.status === 'open') && symbolOf(o) === symbol); }
  /** Is this AI order the very same idea again? Another idea on the same market is welcome. `same`: that very order is waiting already. A sentence: why it is not taken. Null: go on. */
  twice(user: string, symbol: string, o: Pick<CheckedOrder, 'direction' | 'entry' | 'stop' | 'pair'>): 'same' | string | null {
    const has = this.aiTrades(user, symbol).find((x) => x.signal.direction === o.direction && (x.stop?.first ?? x.signal.stopLoss) === o.stop); if (!has) return null; if (has.status === 'pending' && has.signal.entryPrice === o.entry) return 'same';
    return `The AI's ${specOf(symbol).name} ${has.signal.direction === 'long' ? 'buy' : 'sell'} is ${has.status === 'open' ? 'open' : 'waiting'} already, with the same stop. Use the order ticket to add to it.`;
  }
  /** True after too many losing AI trades in a row today. */
  resting(user: string): boolean { const day = Math.floor(this.now() / 86_400_000), last = this.account(user).orders.filter((o) => o.source === 'ai' && o.status === 'closed' && o.outcome !== 'expired' && Math.floor((o.closedAt ?? 0) / 86_400_000) === day).sort((a, b) => a.closedAt! - b.closedAt!).slice(-AI_REST); return last.length === AI_REST && last.every((o) => (o.rNet ?? 0) < 0); }
  /** An AI plan: always remembered as the latest idea, and followed automatically when that switch is on (gold and bitcoin alike). */
  aiPlan(user: string, plan: CheckedPlan, lastCandle: Candle | undefined, tf: Parameters<typeof planToSignal>[2], barMs: number, symbol = 'XAUUSD', ctx?: TradeContext): PaperOrder | 'duplicate' | 'full' | 'too_big' | 'off' | 'nodata' | 'busy' | 'resting' {
    const a = this.account(user); a.lastPlan = { plan, at: this.now(), symbol, ...(ctx ? { ctx } : {}) }; this.save(); if (!a.autoFollow.ai) return 'off';
    const what = `The AI ${plan.direction === 'long' ? 'buy' : 'sell'} plan on ${specOf(symbol).name} (entry ${plan.entry}, stop ${plan.stop})`;
    if (!lastCandle) { this.noteRefusal(user, `${what} was not followed: no market data.`, true); return 'nodata'; }
    // One idea, one trade: a newer plan takes the place of the one still waiting, and nothing is added to a trade that is open or that the person ordered.
    const mine = this.aiTrades(user, symbol); if (mine.some((o) => o.status === 'open' || o.stop || o.signal.reasons[0] === ASKED)) { this.noteRefusal(user, `${what} was not followed: the AI has a trade on ${specOf(symbol).name} already.`); return 'busy'; }
    if (this.resting(user)) { this.noteRefusal(user, `${what} was not followed: ${AI_REST} AI trades in a row lost today, so AI plans rest until tomorrow.`); return 'resting'; }
    const r = this.follow(user, 'ai', { ...aiSignal(plan, lastCandle.time, tf, barMs, symbol), expiresAt: lastCandle.time + PLAN_WAIT }, lastCandle.time, ctx);
    if (typeof r !== 'string') for (const o of mine) { this.drop(o, 'cancelled', this.now(), 'A newer plan took its place.'); this.save(); this.ended(user, [o]); }
    if (r === 'full' || r === 'too_big') this.noteRefusal(user, `${what} was not followed: ${REASON[r]}`, true); return r;
  }
  /** The AI changed its own idea, or took it off. No order is made, moved or closed by this. */
  setPlan(user: string, symbol: string, plan: CheckedPlan | null, ctx?: TradeContext) { const a = this.account(user); if (plan) a.lastPlan = { plan, at: this.now(), symbol, ...(ctx ? { ctx } : {}) }; else if ((a.lastPlan?.symbol ?? 'XAUUSD') === symbol) delete a.lastPlan; this.save(); }
  /** An order the person confirmed that waits for its price: a pullback (limit), or a break (stop, with one on the other side if there is a pair). It ends by itself at the stop or the target. */
  waitFor(user: string, o: CheckedOrder & { source: 'manual' | 'ai'; symbol: string }, last: Candle, tf: Parameters<typeof planToSignal>[2], barMs: number, ctx?: TradeContext): PaperOrder | 'duplicate' | 'full' | 'too_big' {
    const spec = specOf(o.symbol), t = this.now(); if (o.wait === 'limit') return this.follow(user, o.source, { ...aiSignal({ direction: o.direction, entry: o.entry, stop: o.stop, targets: [o.target], rr: o.rr, reason: ASKED } as CheckedPlan, last.time, tf, barMs, o.symbol), expiresAt: t + WAIT_MS }, last.time, ctx, undefined, o.lots);
    const setup = `${o.source}-${t}`, leg = (long: boolean, x: { entry: number; stop: number; target: number }) => this.waitStop(user, { side: long ? 'buy' : 'sell', ...x, ...(o.lots ? { lots: o.lots } : {}), symbol: o.symbol, timeframe: tf, why: ASKED, tag: 'stops', setup, oco: !!o.pair, expires: t + WAIT_MS, holdMs: 8 * 86_400_000, spread: spec.spread, slip: spec.slippage, source: o.source }, t, ctx);
    const one = leg(o.direction === 'long', o); if (typeof one === 'string' || !o.pair) return one; const two = leg(o.direction !== 'long', o.pair); if (typeof two === 'string') { this.takeOff(user, one.id, 'The other order could not be made.'); return two; } return one;
  }
  /** The orders of the AI's decision: one on each side of the last 20 candles, or one side when it is breaking now. When one fills, the other is taken off. They wait for 30 candles, and `renew` moves them with every new one. */
  breakout(user: string, symbol: string, legs: Leg[], ctx?: TradeContext, frame: Frame = 'D1'): PaperOrder[] | 'full' | 'too_big' | 'busy' {
    if (!legs.length || this.aiTrades(user, symbol).length) return 'busy'; if (this.openCount(this.account(user)) >= (user === 'bot' ? BOT_OPEN : MAX_OPEN)) return 'full'; const t = this.now(), sp = specOf(symbol), made: PaperOrder[] = [];
    for (const l of legs) { const r = this.waitStop(user, { ...l, symbol, timeframe: frame, why: `${l.side === 'buy' ? 'Above the highest' : 'Below the lowest'} price of ${SPAN[frame]}`, tag: BREAK, setup: `break-${symbol}-${t}`, oco: legs.length > 1, expires: t + 30 * TF_MS[frame], holdMs: CHANNEL.days * TF_MS[frame], spread: sp.spread, slip: sp.slippage, source: 'ai' }, t, ctx); if (typeof r === 'string') { for (const x of made) this.takeOff(user, x.id, 'The other order could not be made.'); return r === 'duplicate' ? 'busy' : r; } r.stop!.first = l.stop; made.push(r); }
    this.save(); return made;
  }
  /** The shorter candles that orders of the decision hang on, in every account. */
  following(): Array<{ symbol: string; frame: Frame }> { const m = new Map<string, { symbol: string; frame: Frame }>(); for (const a of Object.values(this.accounts)) for (const o of a.orders) if (o.tag === BREAK && (o.status === 'pending' || o.status === 'open') && o.signal.timeframe !== 'D1') m.set(`${symbolOf(o)}|${o.signal.timeframe}`, { symbol: symbolOf(o), frame: o.signal.timeframe as Frame }); return [...m.values()]; }
  /** After another candle: waiting orders go to the new edges, and the stop of an open trade follows. Returns how many changed. */
  renew(symbol: string, l: ChannelLevels, frame: Frame = 'D1'): number {
    let n = 0; const d = 10 ** specOf(symbol).decimals, r = (x: number) => Math.round(x * d) / d; for (const a of Object.values(this.accounts)) for (const o of a.orders) {
      if (o.tag !== BREAK || !o.stop || symbolOf(o) !== symbol || o.signal.timeframe !== frame) continue; const s = o.signal;
      if (o.status === 'open') { const stop = r(channelStop(l, s.direction, s.stopLoss)); if (stop === s.stopLoss) continue; o.signal = Object.freeze({ ...s, stopLoss: stop }); n++; continue; } if (o.status !== 'pending') continue;
      const p = channelPlan(l, s.direction), entry = r(p.entry), stop = r(p.stop), target = r(p.target); if (entry === s.entryPrice && stop === s.stopLoss) continue; const contract = lotValue(symbol, entry), fit = suggestedLots(this.balance(a), a.riskPercent, entry, stop, { contractSize: contract, lotStep: specOf(symbol).lotStep }); if (!(target > 0) || !(stop > 0) || fit.tooBig || !(fit.lots > 0)) continue;
      o.signal = Object.freeze({ ...s, entryPrice: entry, stopLoss: stop, invalidationLevel: stop, takeProfits: Object.freeze([target]) }) as Signal; o.stop.level = entry; o.stop.first = stop; o.lots = fit.lots; o.riskAmount = r2(fit.lots * Math.abs(entry - stop) * contract); n++;
    } if (n) this.save(); return n;
  }
  /** The market of the latest AI plan, so the caller can pass that market's candle to followLastPlan. */
  lastPlanSymbol(user: string): string { return this.account(user).lastPlan?.symbol ?? 'XAUUSD'; }
  /** Is the latest plan still the one this person was looking at? */
  isLastPlan(user: string, seen: { symbol: string; entry: number }): boolean { const l = this.account(user).lastPlan; return !!l && (l.symbol ?? 'XAUUSD') === seen.symbol && l.plan.entry === seen.entry; }
  followLastPlan(user: string, lastCandle: Candle | undefined, tf: Parameters<typeof planToSignal>[2], barMs: number) { const a = this.account(user); if (!a.lastPlan || !lastCandle) return 'nodata' as const; const sym = a.lastPlan.symbol ?? 'XAUUSD', p = a.lastPlan.plan, twice = this.twice(user, sym, p); if (twice) return twice === 'same' ? 'duplicate' as const : 'busy' as const; return this.follow(user, 'ai', aiSignal(a.lastPlan.plan, lastCandle.time, tf, barMs, sym), lastCandle.time, a.lastPlan.ctx); }
  /** Takes a waiting order off, or closes an open trade at `price` (its real result, costs included). */
  cancel(user: string, id: string, prices?: Prices): boolean {
    const o = this.account(user).orders.find((x) => x.id === id); if (!o || (o.status !== 'pending' && o.status !== 'open')) return false; const price = prices === undefined ? undefined : priceFor(prices, symbolOf(o)); if (o.status === 'open' && (price === undefined || price === null || !(price > 0))) return false; // a trade is never closed without its real result
    if (o.stop && o.status === 'open') { if (price === undefined || price === null) return false; const s = o.signal.direction === 'long' ? 1 : -1; this.leave(o, price - (s * o.stop.spread) / 2 - s * o.stop.slip, 'manual', this.now()); this.save(); this.ended(user, [o]); return true; }
    if (o.status === 'open' && price !== undefined && price !== null && Number.isFinite(price)) {
      const risk = Math.abs(o.signal.entryPrice - o.signal.stopLoss), gross = risk > 0 ? ((price - o.signal.entryPrice) * (o.signal.direction === 'long' ? 1 : -1)) / risk : 0, cost = risk > 0 ? this.cost(symbolOf(o)) / risk : 0, r = r2(gross - cost);
      Object.assign(o, { status: 'closed', outcome: 'manual', closedAt: this.now(), rNet: r, pnl: r2((gross - cost) * o.riskAmount), exit: px(price, symbolOf(o)), note: `Closed by you at ${px(price, symbolOf(o))}` });
    } else Object.assign(o, { status: 'cancelled', outcome: 'cancelled', closedAt: this.now(), rNet: 0, pnl: 0, note: 'Cancelled by you' });
    this.save(); try { this.opts.onExit?.(user, o); } catch { /* remembering never breaks the book */ } return true;
  }
  /**
   * A market order for the person's own account: opens at once at `price`. Sized by `lots`, or from the risk setting when none is given.
   * Refused (with the reason) if it would risk more than 5% of the balance.
   */
  openMarket(user: string, o: { source: 'manual' | 'ai' | 'bot'; direction: 'long' | 'short'; lots?: number; entry: number; stop: number; target: number; rr: number; symbol?: string; tag?: string; maxBars?: number; why?: string; /** The start of the candle it opens in, when it fills at the live price. */ inside?: number }, lastCandleTime: number, ctx?: TradeContext): PaperOrder | 'full' | 'too_big' {
    const a = this.account(user); if (this.openCount(a) >= (user === 'bot' ? BOT_OPEN : MAX_OPEN)) return 'full'; const bal = this.balance(a);
    const symbol = o.symbol ?? 'XAUUSD', contract = lotValue(symbol, o.entry), lots = o.lots ?? suggestedLots(bal, a.riskPercent, o.entry, o.stop, { contractSize: contract, lotStep: specOf(symbol).lotStep }).lots, riskAmount = r2(lots * Math.abs(o.entry - o.stop) * contract); if (riskAmount > bal * 0.05 + 1e-6) return 'too_big';
    const id = `${o.source}-m${this.now()}-${Math.round(o.entry * 10 ** specOf(symbol).decimals)}-${a.orders.length}`;
    const signal: Signal = Object.freeze({ ...digitsOf(symbol), id, symbol, timeframe: 'M15', time: lastCandleTime, direction: o.direction, entryPrice: o.entry, stopLoss: o.stop, takeProfits: Object.freeze([o.target]), riskReward: o.rr, confidence: 0, reasons: Object.freeze([o.source === 'bot' ? (o.why ?? 'Opened by the AI bot') : o.source === 'ai' ? 'Proposed by the AI, confirmed by you' : 'Opened by you']), tags: Object.freeze([o.source === 'bot' ? 'bot' : o.source === 'ai' ? 'ai' : 'manual']), invalidationLevel: o.stop, expiresAt: Number.MAX_SAFE_INTEGER, status: 'triggered' }) as Signal;
    const order: PaperOrder = { id, source: o.source, signal, lots, riskAmount, createdAt: this.now(), lastTime: lastCandleTime, status: 'open', ...(o.inside !== undefined ? { part: { t: o.inside, hi: o.entry, lo: o.entry } } : {}), ...(ctx ? { ctx } : {}), ...(o.tag ? { tag: o.tag } : {}), ...(o.maxBars ? { maxBars: o.maxBars, barsOpen: 0 } : {}) }; a.orders.push(order); this.save(); this.opened(user, order); return order;
  }
  /** A buy stop or sell stop for the bot's account. Nothing is bought yet. Sized by `lots`, or by the risk setting times `mult`. */
  waitStop(user: string, o: { side: 'buy' | 'sell'; entry: number; stop: number; target: number; lots?: number; mult?: number; symbol: string; timeframe: Signal['timeframe']; why: string; tag: string; setup: string; oco: boolean; expires: number; holdMs: number; spread: number; slip: number; part?: number; source?: PaperSource }, at: number, ctx?: TradeContext): PaperOrder | 'full' | 'too_big' | 'duplicate' {
    const a = this.account(user), source = o.source ?? 'bot', id = `${source}-${o.setup}-${o.side}`; if (a.orders.some((x) => x.id === id)) return 'duplicate'; if (this.openCount(a) >= (user === 'bot' ? BOT_OPEN : MAX_OPEN) && !(o.tag === BREAK && a.orders.some((x) => x.stop?.setup === o.setup && x.status === 'pending'))) return 'full'; const bal = this.balance(a), long = o.side === 'buy', contract = lotValue(o.symbol, o.entry), risk = Math.abs(o.entry - o.stop);
    const fit = o.lots !== undefined ? { lots: o.lots, tooBig: false } : suggestedLots(bal, a.riskPercent * (o.mult ?? 1), o.entry, o.stop, { contractSize: contract, lotStep: specOf(o.symbol).lotStep }), riskAmount = r2(fit.lots * risk * contract); if (fit.tooBig || !(fit.lots > 0) || riskAmount > bal * 0.05 + 1e-6) return 'too_big';
    const signal: Signal = Object.freeze({ ...digitsOf(o.symbol), id, symbol: o.symbol, timeframe: o.timeframe, time: at, direction: long ? 'long' : 'short', entryPrice: o.entry, stopLoss: o.stop, takeProfits: Object.freeze([o.target]), riskReward: r2(Math.abs(o.target - o.entry) / risk), confidence: 0, reasons: Object.freeze([o.why]), tags: Object.freeze([source]), invalidationLevel: o.stop, expiresAt: o.expires, status: 'pending' }) as Signal;
    const order: PaperOrder = { id, source, signal, lots: fit.lots, riskAmount, createdAt: this.now(), lastTime: at, status: 'pending', tag: o.tag, ...(ctx ? { ctx } : {}), stop: { setup: o.setup, oco: o.oco, expires: o.expires, until: 0, holdMs: o.holdMs, spread: o.spread, slip: o.slip, level: o.entry, seen: at, ...(o.part && o.part !== 1 ? { part: o.part } : {}) } };
    this.trim(a);
    a.orders.push(order); this.save(); this.opened(user, order); return order;
  }
  /** Closes a stop order's trade at a price that was really there. */
  private leave(o: PaperOrder, exit: number, outcome: 'tp' | 'sl' | 'manual' | 'timeout', at: number) {
    const sym = symbolOf(o), out = px(exit, sym), pnl = r2((out - o.signal.entryPrice) * (o.signal.direction === 'long' ? 1 : -1) * o.lots * lotValue(sym, o.signal.entryPrice)); o.stop!.exit = out;
    Object.assign(o, { status: 'closed', outcome, closedAt: at, pnl, rNet: o.riskAmount > 0 ? r2(pnl / o.riskAmount) : 0, note: `Closed at ${out}`, signal: Object.freeze({ ...o.signal, status: outcome === 'tp' ? 'hit_tp' : outcome === 'sl' ? 'hit_sl' : 'expired' }) }); if (outcome !== 'manual') this.settle(o);
  }
  private drop(o: PaperOrder, outcome: 'expired' | 'cancelled', at: number, note: string) { Object.assign(o, { status: outcome === 'expired' ? 'closed' : 'cancelled', outcome, closedAt: at, rNet: 0, pnl: 0, note }); if (outcome === 'expired') this.settle(o); }
  private ended(user: string, list: PaperOrder[], alone = false) { for (const o of list) { if (alone) try { this.opts.onClose?.(user, o); } catch { /* a failed alert never breaks the book */ } try { this.opts.onExit?.(user, o); } catch { /* ignore */ } } }
  /** Takes a waiting stop order off, with the reason. False when it is no longer waiting. */
  takeOff(user: string, id: string, note: string): boolean { const o = this.account(user).orders.find((x) => x.id === id && x.stop && x.status === 'pending'); if (!o) return false; this.drop(o, 'cancelled', this.now(), note); this.save(); this.ended(user, [o]); return true; }
  /** One price of one market, for every stop order on it. `mid` is between bid and ask. Returns the orders that changed. */
  tick(symbol: string, mid: number, at: number, spread?: number): PaperOrder[] {
    const all: PaperOrder[] = []; if (!(mid > 0)) return all;
    for (const [user, a] of Object.entries(this.accounts)) {
      const mine = a.orders.filter((o) => o.stop && (o.status === 'pending' || o.status === 'open') && symbolOf(o) === symbol); if (!mine.length) continue; const done: PaperOrder[] = [], moved: PaperOrder[] = [];
      for (const o of mine) {
        const s = o.stop!, long = o.signal.direction === 'long', half = Math.max(s.spread, spread ?? 0) / 2, bid = mid - half, ask = mid + half; if (at < s.seen) continue; s.seen = at; if (o.status !== 'pending' && o.status !== 'open') continue;
        if (o.status === 'pending') {
          if (at >= s.expires) { this.drop(o, 'expired', at, 'It expired before the price came'); done.push(o); continue; }
          if (o.nearest === undefined || Math.abs(mid - s.level) < Math.abs(o.nearest - s.level)) o.nearest = px(mid, symbol); if (long ? ask < s.level : bid > s.level) continue;
          const fill = px(long ? Math.max(s.level, ask) + s.slip : Math.min(s.level, bid) - s.slip, symbol); s.filledAt = at; s.until = at + s.holdMs; o.status = 'open'; o.riskAmount = r2(o.lots * Math.abs(fill - o.signal.stopLoss) * lotValue(symbol, fill)); o.best = px(mid, symbol);
          o.signal = Object.freeze({ ...o.signal, entryPrice: fill, status: 'triggered', riskReward: r2(Math.abs(o.signal.takeProfits[0]! - fill) / Math.abs(fill - o.signal.stopLoss)) }); moved.push(o);
          if (s.oco) for (const x of mine) if (x !== o && x.stop!.setup === s.setup && x.status === 'pending') { this.drop(x, 'cancelled', at, 'The other order filled'); done.push(x); }
          continue;
        }
        o.best = o.best === undefined ? px(mid, symbol) : long ? Math.max(o.best, px(mid, symbol)) : Math.min(o.best, px(mid, symbol)); const sl = o.signal.stopLoss, tp = o.signal.takeProfits[0]!;
        if (long ? bid <= sl : ask >= sl) { this.leave(o, long ? Math.min(sl, bid) - s.slip : Math.max(sl, ask) + s.slip, 'sl', at); done.push(o); } else if (long ? bid >= tp : ask <= tp) { this.leave(o, tp, 'tp', at); done.push(o); } else if (at >= s.until) { this.leave(o, long ? bid - s.slip : ask + s.slip, 'timeout', at); done.push(o); }
      }
      if (done.length || moved.length) { this.save(); this.ended(user, done.filter((o) => o.outcome !== 'cancelled'), true); this.ended(user, done.filter((o) => o.outcome === 'cancelled')); all.push(...moved, ...done); }
    }
    return all;
  }
  /** Candles for the time no price came in (a restart, a lost line). Only whole candles nobody saw are used. When one candle touches the stop and the target, the stop counts. */
  private missed(o: PaperOrder, candles: Candle[], barMs: number): void {
    const symbol = symbolOf(o);
    for (const c of candles) {
      if (!o.stop || (o.status !== 'pending' && o.status !== 'open') || c.time < o.stop.seen) continue; const at = c.time, long = o.signal.direction === 'long';
      this.tick(symbol, c.open, at); const first = o.status === 'open' ? (long ? [c.low, c.high] : [c.high, c.low]) : c.close >= c.open ? [c.low, c.high] : [c.high, c.low]; for (const p of first) { const was = o.status; this.tick(symbol, p, at + Math.floor(barMs / 2)); if (was === 'pending' && (o.status as string) === 'open') this.tick(symbol, long ? c.low : c.high, at + Math.floor(barMs / 2)); } this.tick(symbol, c.close, at + barMs - 1);
    }
  }
  /** Remembers why an order could not be opened, so the person and the agent can see it later. */
  noteRefusal(user: string, text: string, notify = false) { const a = this.account(user); a.refusals = [...(a.refusals ?? []), { at: this.now(), text: text.slice(0, 200) }].slice(-5); this.save(); try { this.opts.onRefused?.(user, text); } catch { /* ignore */ } if (notify) try { this.opts.onRefuse?.(user, text); } catch { /* ignore */ } }
  /** The account as plain text for the agent: what is open or waiting, what finished and how, and what was refused. */
  describe(user: string, prices: Prices): string {
    const a = this.account(user), s = this.snapshot(user, prices), ago = (t: number) => { const m = Math.max(0, Math.round((this.now() - t) / 60_000)); return m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
    const line = (o: PaperOrder) => `${specOf(symbolOf(o)).short} ${o.source.toUpperCase()} ${o.signal.direction} ${o.lots} ${specOf(symbolOf(o)).unit === 'lot' ? 'lots' : specOf(symbolOf(o)).unit}, entry ${o.signal.entryPrice}, stop ${o.signal.stopLoss}, target ${o.signal.takeProfits[0] ?? '-'}, made ${ago(o.createdAt)}`;
    const how: Record<string, string> = { tp: 'hit the target', sl: 'hit the stop', expired: 'EXPIRED: the entry price was never reached, so it never filled', cancelled: 'cancelled', manual: 'closed by the person' };
    const open = s.open.map((o) => `- ${o.status === 'pending' ? 'WAITING for entry (not filled yet)' : `OPEN${o.floatingR !== null ? `, now ${o.floatingR}R (${o.floatingPnl})` : ''}`}: ${line(o)}`);
    const done = s.closed.slice(0, 6).map((o) => `- ${how[o.outcome ?? ''] ?? o.status}${o.rNet !== undefined && o.outcome !== 'expired' && o.outcome !== 'cancelled' ? `, ${o.rNet}R (${o.pnl})` : ''}, ${o.closedAt ? `finished ${ago(o.closedAt)}` : ''}: ${line(o)}${o.why ? `. Why: ${o.why}` : ''}`);
    const ref = (a.refusals ?? []).slice().reverse().map((r) => `- ${ago(r.at)}: ${r.text}`);
    return [`PAPER ACCOUNT (simulated, every market): balance ${s.balance}, equity ${s.equity}, risk ${s.riskPercent}% per trade. Auto-follow: engine signals ${s.autoFollow.engine ? 'ON' : 'OFF'}, AI plans ${s.autoFollow.ai ? 'ON (every accepted AI plan becomes a waiting order)' : 'OFF'}.`,
      `Open and waiting (${open.length}):`, ...(open.length ? open : ['- none']), 'Recently finished (newest first):', ...(done.length ? done : ['- none']), 'Could not be opened (newest first):', ...(ref.length ? ref : ['- none'])].join('\n');
  }
  setAuto(user: string, p: Partial<PaperAccount['autoFollow']>) { const a = this.account(user); a.autoFollow = { engine: p.engine ?? a.autoFollow.engine, ai: p.ai ?? a.autoFollow.ai }; this.save(); }
  setTeach(user: string, on: boolean) { this.account(user).teach = on; this.save(); }
  reset(user: string, start?: number) { const a = this.account(user); Object.assign(a, { orders: [], carried: undefined, lastPlan: undefined, refusals: [], createdAt: this.now(), ...(start && start > 0 ? { start } : {}) }); this.save(); }

  /**
   * One live price of one market: a waiting order opens the moment the price reaches it, and a trade ends the moment it reaches its stop or target.
   * The bot's own trades keep to the candles they were taught on, and buy and sell stops have tick(). Returns the orders that changed.
   */
  live(symbol: string, price: number, barMs = 900_000): PaperOrder[] {
    const at = this.now(), all: PaperOrder[] = []; if (!(price > 0)) return all; for (const [user, a] of Object.entries(this.accounts)) { const done: PaperOrder[] = []; for (const o of a.orders) {
      if (o.stop || (o.status !== 'pending' && o.status !== 'open') || symbolOf(o) !== symbol) continue; if (o.part && o.status === 'open') { o.part.hi = Math.max(o.part.hi, price); o.part.lo = Math.min(o.part.lo, price); } if (o.source === 'bot') continue;
      const was = o.saw, hole = was ? at - was.at > HOLE : at - o.createdAt > HOLE; o.saw = { p: price, at, from: hole ? at + 2 * barMs : was?.from ?? 0 }; if (at < o.saw.from) continue;
      const long = o.signal.direction === 'long', e = o.signal.entryPrice, sl = o.signal.stopLoss, tp = o.signal.takeProfits[0]!, before = was?.p ?? price;
      if (o.status === 'pending') {
        if (at >= o.signal.expiresAt || Math.min(before, price) > e || Math.max(before, price) < e) continue; const t = Math.floor(at / barMs) * barMs;
        o.status = 'open'; o.nearest = e; o.best = price; o.signal = Object.freeze({ ...o.signal, status: 'triggered' }) as Signal; o.part = { t, hi: Math.max(e, price), lo: Math.min(e, price) }; o.lastTime = Math.max(o.lastTime, t - 1); all.push(o);
      }
      const hit = (long ? price <= sl : price >= sl) ? 'sl' : (long ? price >= tp : price <= tp) ? 'tp' : null; if (!hit) continue;
      const risk = Math.abs(e - sl), cost = risk > 0 ? this.cost(symbol) / risk : 0; o.signal = Object.freeze({ ...o.signal, status: hit === 'tp' ? 'hit_tp' : 'hit_sl' }) as Signal; delete o.part;
      const r = r2(resultR(o.signal) - cost); Object.assign(o, { status: 'closed', outcome: hit, closedAt: at, rNet: r, pnl: r2(r * o.riskAmount), note: `Costs ${r2(cost)}R` }); this.settle(o); done.push(o); if (!all.includes(o)) all.push(o);
    } this.ended(user, done, true); } if (all.length) this.save(); return all;
  }
  /** Markets where a live price can open or end something. */
  watching(): string[] { const out = new Set<string>(); for (const a of Object.values(this.accounts)) for (const o of a.orders) if (!o.stop && (o.status === 'open' || o.status === 'pending')) out.add(symbolOf(o)); return [...out]; }

  /** Applies newly closed candles of one market to every unfinished order of that market, for everyone. Returns how many orders changed. */
  advance(candles: Candle[], symbol = 'XAUUSD'): number {
    let changed = 0; const finished: Array<[string, PaperOrder]> = [];
    for (const [user, a] of Object.entries(this.accounts)) for (const o of a.orders) {
      if ((o.status !== 'pending' && o.status !== 'open') || symbolOf(o) !== symbol) continue; if (o.stop) { const ms = candles.length > 1 ? Math.min(...candles.slice(1).map((c, i) => c.time - candles[i]!.time)) : 0; if (ms > 0) this.missed(o, candles, ms); continue; }
      const long = o.signal.direction === 'long', e = o.signal.entryPrice;
      for (const whole of candles) {
        if (whole.time <= o.lastTime) continue; const q = o.part, c = q && whole.time === q.t ? { ...whole, open: e, high: Math.max(q.hi, whole.close), low: Math.min(q.lo, whole.close) } : whole; if (q && whole.time >= q.t) delete o.part; o.lastTime = c.time;
        if (o.status === 'open') o.best = o.best === undefined ? (long ? c.high : c.low) : long ? Math.max(o.best, c.high) : Math.min(o.best, c.low);
        else { const near = c.low > e ? c.low : c.high < e ? c.high : e; if (o.nearest === undefined || Math.abs(near - e) < Math.abs(o.nearest - e)) o.nearest = px(near, symbol); }
        const wasOpen = o.status === 'open', next = advanceSignal(o.signal, c);
        if (next !== o.signal) {
          o.signal = next; changed++;
          if (next.status === 'triggered') { o.status = 'open'; o.nearest = e; }
          else if (next.status === 'hit_tp' || next.status === 'hit_sl') {
            const risk = Math.abs(o.signal.entryPrice - o.signal.stopLoss), gross = resultR(next), cost = risk > 0 ? this.cost(symbol) / risk : 0, r = r2(gross - cost);
            Object.assign(o, { status: 'closed', outcome: next.status === 'hit_tp' ? 'tp' : 'sl', closedAt: c.time + 1, rNet: r, pnl: r2(r * o.riskAmount), note: `Costs ${r2(cost)}R` }); this.settle(o); finished.push([user, o]); break;
          } else if (next.status === 'expired') { Object.assign(o, { status: 'closed', outcome: 'expired', closedAt: c.time + 1, rNet: 0, pnl: 0, note: 'Never triggered' }); this.settle(o); finished.push([user, o]); break; }
        }
        // A time limit (the bot's model trades): counted from the first candle after the fill, closed at that candle's close.
        if (wasOpen && o.status === 'open' && o.maxBars && (o.barsOpen = (o.barsOpen ?? 0) + 1) >= o.maxBars) {
          const risk = Math.abs(o.signal.entryPrice - o.signal.stopLoss), gross = risk > 0 ? ((c.close - o.signal.entryPrice) * (long ? 1 : -1)) / risk : 0, r = r2(gross - (risk > 0 ? this.cost(symbol) / risk : 0));
          Object.assign(o, { status: 'closed', outcome: 'timeout', closedAt: c.time + 1, rNet: r, pnl: r2(r * o.riskAmount), note: `Closed after ${o.barsOpen} candles at ${c.close}`, exit: px(c.close, symbol) }); this.settle(o); finished.push([user, o]); changed++; break;
        }
      }
    }
    if (changed) this.save(); for (const [u, o] of finished) { try { this.opts.onClose?.(u, o); } catch { /* a failed alert never breaks the book */ } try { this.opts.onExit?.(u, o); } catch { /* ignore */ } } return changed;
  }
  /** Writes down why a finished order ended the way it did. */
  private settle(o: PaperOrder) { o.why = explainOutcome({ symbol: symbolOf(o), direction: o.signal.direction, entry: o.signal.entryPrice, stop: o.signal.stopLoss, target: o.signal.takeProfits[0], outcome: o.outcome as 'tp' | 'sl' | 'expired' | 'timeout', r: o.rNet, bars: o.barsOpen, best: o.best === undefined ? undefined : px(o.best, symbolOf(o)), nearest: o.nearest, ctx: o.ctx }); }
  /** One account as the app shows it. `prices` gives the price now. The result of an open trade is what closing it would give, costs included. */
  snapshot(user: string, prices: Prices): PaperSnapshot {
    const a = this.account(user), balance = this.balance(a);
    const open = a.orders.filter((o) => o.status === 'pending' || o.status === 'open').map((o) => { const risk = Math.abs(o.signal.entryPrice - (o.stop?.first ?? o.signal.stopLoss)), price = priceFor(prices, symbolOf(o)), each = risk > 0 ? o.riskAmount / risk : 0, cost = each * (o.stop ? o.stop.spread / 2 + o.stop.slip : this.cost(symbolOf(o))), pnl = o.status === 'open' && price !== null && risk > 0 ? (price - o.signal.entryPrice) * (o.signal.direction === 'long' ? 1 : -1) * each - cost : null; return { ...o, floatingR: pnl === null || !(o.riskAmount > 0) ? null : r2(pnl / o.riskAmount), floatingPnl: pnl === null ? null : r2(pnl), mark: { price, ...(o.status === 'open' && risk > 0 ? { each, cost } : {}) } }; });
    const floating = r2(open.reduce((s, o) => s + (o.floatingPnl ?? 0), 0)), closed = a.orders.filter((o) => o.status === 'closed' || o.status === 'cancelled').sort((x, y) => (y.closedAt ?? 0) - (x.closedAt ?? 0)).slice(0, 100);
    return { balance, equity: r2(balance + floating), floating, start: a.start, riskPercent: a.riskPercent, autoFollow: a.autoFollow, ...(a.autoFollow.ai && this.resting(user) ? { resting: true } : {}), teach: a.teach !== false, open, closed, ideas: { plan: a.lastPlan?.plan ?? null, ...(a.lastPlan ? { symbol: a.lastPlan.symbol ?? 'XAUUSD' } : {}) }, score: { ai: statsOf(a.orders.filter((o) => o.source === 'ai')), engine: statsOf(a.orders.filter((o) => o.source === 'engine')), manual: statsOf(a.orders.filter((o) => o.source === 'manual')), bot: statsOf(a.orders.filter((o) => o.source === 'bot')), all: statsOf(a.orders) } };
  }
}
/** An AI plan as a signal on its own market (the id carries the market so a gold and a bitcoin plan never collide). */
function aiSignal(plan: CheckedPlan, time: number, tf: Parameters<typeof planToSignal>[2], barMs: number, symbol: string): Signal { const s = planToSignal(plan, time, tf, barMs, symbol, specOf(symbol).decimals); return symbol === 'XAUUSD' ? s : { ...s, id: `${symbol}-${s.id}` }; }
/**
 * Settles an AI plan against real candles after the fact, with the same rules as a live paper order (the stop wins a tie, costs charged).
 * Used to rebuild plans that were never tracked, so the trade memory still learns from them.
 */
export function replayPlan(plan: CheckedPlan, symbol: string, madeAt: number, candles: Candle[], tf: Parameters<typeof planToSignal>[2], barMs: number, cost = specOf(symbol).spread + specOf(symbol).slippage): { outcome: 'tp' | 'sl' | 'expired'; r: number; best?: number; nearest?: number; closedAt: number } | null {
  const start = candles.findIndex((c) => c.time + barMs > madeAt); if (start < 0) return null;
  let sig = aiSignal(plan, candles[start]!.time, tf, barMs, symbol), best: number | undefined, nearest: number | undefined, open = false; const long = plan.direction === 'long', e = plan.entry;
  for (const c of candles.slice(start + 1)) {
    if (open) best = best === undefined ? (long ? c.high : c.low) : long ? Math.max(best, c.high) : Math.min(best, c.low);
    else { const near = c.low > e ? c.low : c.high < e ? c.high : e; if (nearest === undefined || Math.abs(near - e) < Math.abs(nearest - e)) nearest = px(near, symbol); }
    const next = advanceSignal(sig, c); if (next === sig) continue; sig = next;
    if (next.status === 'triggered') { open = true; nearest = e; }
    else if (next.status === 'hit_tp' || next.status === 'hit_sl') { const risk = Math.abs(plan.entry - plan.stop); return { outcome: next.status === 'hit_tp' ? 'tp' : 'sl', r: r2(resultR(next) - (risk > 0 ? cost / risk : 0)), best: best === undefined ? undefined : px(best, symbol), nearest, closedAt: c.time + barMs }; }
    else if (next.status === 'expired') return { outcome: 'expired', r: 0, nearest, closedAt: c.time + barMs };
  }
  return null; // still running
}

