import { isActive, type RunState } from '@bwenge/core';
import { goldEvents, type CalEvent } from './news.js';
import { dayOf, isReviewTime } from './review.js';
import { weekStartOf } from './brief.js';

export interface AutopilotState { day: string; runs: number; done: Record<string, number> }
export interface Trigger { key: string; label: string; question: string }
export interface AutopilotDeps {
  now: () => number; enabled: boolean; maxPerDay: number; marketOpen: (t: number) => boolean; events: () => CalEvent[]; run: () => RunState | undefined;
  state: { get: () => AutopilotState | undefined; set: (s: AutopilotState) => void }; fire: (t: Trigger) => Promise<void>; review: (day: string) => Promise<void>; reviewDone: (day: string) => boolean; log?: (m: string) => void;
}
const MIN = 60_000, SESSIONS: Array<[string, number]> = [['Asia', 0], ['London', 7], ['New York', 12]];

/**
 * The agent working on its own, within a daily budget: when a trading session opens, when the week opens, a few minutes after a big US release, and when a new
 * signal appears; and one evening review a day. Each trigger fires once (it is written down before it runs, so a failure never causes a retry storm).
 */
export class Autopilot {
  constructor(private d: AutopilotDeps) {}
  status() { const st = this.state(); return { enabled: this.d.enabled, runsToday: st.runs, cap: this.d.maxPerDay }; }
  private state(): AutopilotState { const day = dayOf(this.d.now()), s = this.d.state.get(); return s && s.day === day ? s : { day, runs: 0, done: Object.fromEntries(Object.entries(s?.done ?? {}).filter(([, t]) => this.d.now() - t < 3 * 86_400_000)) }; }
  /** Which triggers are due right now (pure: nothing is changed). */
  due(): Trigger[] {
    const t = this.d.now(), out: Trigger[] = []; if (!this.d.marketOpen(t)) return out; const d = new Date(t), day = dayOf(t);
    const ws = weekStartOf(t); if (t >= ws && t < ws + 60 * MIN) out.push({ key: `weekopen-${ws}`, label: 'Week open', question: 'Gold just reopened for the new week. Read the weekly brief, the news and what has worked. Draw the key levels for the week. Plan a position only if one is clear; otherwise say what you are waiting for.' });
    for (const [name, h] of SESSIONS) { const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h); if (t >= start && t < start + 30 * MIN) out.push({ key: `session-${day}-${name}`, label: `${name} open`, question: `The ${name} session just opened. Read the market, the news and what has worked. Draw the key levels. Plan a position only if one is clear; otherwise say what you are waiting for.` }); }
    for (const e of goldEvents(this.d.events())) if (t >= e.time + 3 * MIN && t < e.time + 45 * MIN) out.push({ key: `news-${e.time}-${e.title}`, label: e.title, question: `${e.title} was just released${e.forecast ? ` (forecast ${e.forecast}, previous ${e.previous ?? 'n/a'})` : ''}. Read the market. Say what changed and whether a trade is worth planning now.` });
    for (const l of this.d.run()?.log ?? []) if (l.source === 'live' && isActive(l.signal) && t - l.signal.time < 30 * MIN) out.push({ key: `signal-${l.signal.id}`, label: `New ${l.signal.direction === 'long' ? 'buy' : 'sell'} signal`, question: `The rules engine just made a ${l.signal.direction === 'long' ? 'buy' : 'sell'} signal at ${l.signal.entryPrice.toFixed(2)}. Check it against the news, the weekly brief and what has worked, and say whether to take it or skip it.` });
    return out;
  }
  /** Fires what is due, within the budget, one at a time. Returns how many ran. */
  async tick(): Promise<number> {
    if (!this.d.enabled) return 0; const t = this.d.now(); let st = this.state(), ran = 0;
    for (const trig of this.due()) {
      if (st.done[trig.key]) continue; if (st.runs >= this.d.maxPerDay) { this.d.log?.(`autopilot: daily budget of ${this.d.maxPerDay} reached`); break; }
      st = { ...st, runs: st.runs + 1, done: { ...st.done, [trig.key]: t } }; this.d.state.set(st); ran++;
      try { await this.d.fire(trig); } catch (e) { this.d.log?.(`autopilot: ${trig.label} failed (${(e as Error).message})`); }
    }
    const day = dayOf(t); if (isReviewTime(t) && !this.d.reviewDone(day) && !st.done[`review-${day}`]) { st = { ...st, done: { ...st.done, [`review-${day}`]: t } }; this.d.state.set(st); try { await this.d.review(day); ran++; } catch (e) { this.d.log?.(`review failed (${(e as Error).message})`); } }
    return ran;
  }
}
