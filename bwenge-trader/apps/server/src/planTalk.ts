import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { atr as atrOf, patternsAt, type Candle, type Shift } from '@bwenge/engine';

/**
 * The AI follows what somebody planned, candle by candle, and writes first when a candle says something about it.
 * The words come from the candle itself, so nothing is made up. A candle is a hint: how often such a candle was right on this market is counted and told.
 */
export interface Planned { id: string; symbol: string; name: string; side: 'long' | 'short'; entry: number; stop: number; target: number; /** idea: planned, and no order waits. */ state: 'idea' | 'waiting' | 'open'; /** Waits for a break and not for a pullback. */ breakout?: boolean; /** Drawn on the chart by the person. */ drawn?: boolean; at: number }
export interface Say { key: 'near' | 'with' | 'against' | 'missed' | 'over' | 'in' | 'half' | 'news' | 'shift'; text: string; /** Worth a notification. */ loud: boolean }
export interface Odds { n: number; right: number }

/** What a closed candle shows: who won it, and in which words. Null for an ordinary one. */
export function candleSays(c: Candle[], atr: number, say: (n: number) => string): { side: 'long' | 'short'; text: string } | null {
  const x = c.at(-1); if (!x || !(atr > 0)) return null; const names = patternsAt(c, c.length - 1, 0.6 * atr).filter((p) => p.direction !== 'neutral'), body = x.close - x.open, up = names[0] ? names[0].direction === 'bull' : body > 0; if (!names.length && Math.abs(body) < 0.9 * atr) return null;
  if (names.some((p) => (p.direction === 'bull') !== up)) return null; const has = (n: string) => names.some((p) => p.name === n);
  return { side: up ? 'long' : 'short', text: has('pin_bar') ? (up ? `fell to ${say(x.low)} and closed back up at ${say(x.close)}. Sellers tried, and buyers pushed them back` : `rose to ${say(x.high)} and closed back down at ${say(x.close)}. Buyers tried, and sellers pushed them back`) : has('engulfing') ? (up ? `took back the whole fall of the one before and closed at ${say(x.close)}. Buyers took over` : `took back the whole rise of the one before and closed at ${say(x.close)}. Sellers took over`) : names.length ? (up ? `closed at ${say(x.close)} after a pause at the low. Buyers are back` : `closed at ${say(x.close)} after a pause at the high. Sellers are back`) : up ? `is a big one up, closed at ${say(x.close)}. Buyers are strong` : `is a big one down, closed at ${say(x.close)}. Sellers are strong` };
}
/** How often the price went one usual candle the way such a candle pointed before it went one against it. Both in the same candle counts as wrong. */
export function candleOdds(c: Candle[], ahead = 48): Odds {
  const a = atrOf(c, 14), out = { n: 0, right: 0 }; for (let i = 20; i < c.length - 1; i++) {
    const r = a[i]!; if (!Number.isFinite(r)) continue; const s = candleSays(c.slice(i - 2, i + 1), r, String); if (!s) continue; const k = s.side === 'long' ? 1 : -1, from = c[i]!.close;
    for (let j = i + 1; j < Math.min(c.length, i + 1 + ahead); j++) { const x = c[j]!, bad = k > 0 ? x.low <= from - r : x.high >= from + r, good = k > 0 ? x.high >= from + r : x.low <= from - r; if (bad || good) { out.n++; if (!bad) out.right++; break; } }
  } return out;
}
/** Counted on six years of gold and Bitcoin, such candles were right 38 to 51 times in 100. So the AI never says that a candle knows. */
const oddsText = (o?: Odds) => { const r = o && o.n >= 100 ? Math.round((o.right / o.n) * 100) : 0; return r > 54 ? ` Such candles were right ${r} times in 100 here lately. A hint, not a promise.` : r ? ` But such candles were right only ${r} times in 100 here lately, so trust your stop and not the candle.` : ' But such candles are right only about half the time, so trust your stop and not the candle.'; };
const clock = (t: number) => new Date(t).toISOString().slice(11, 16);

/** What the last closed candle means for a plan, or null when it means nothing new. `c` holds closed candles only. */
export function readPlan(p: Planned, c: Candle[], barMs: number, say: (n: number) => string, odds?: Odds): Say | null {
  const x = c.at(-1), a = atrOf(c, 14).at(-1); if (!x || !a || !Number.isFinite(a)) return null; const s = p.side === 'long' ? 1 : -1, verb = s > 0 ? 'buy' : 'sell', when = `The ${clock(x.time + barMs)} candle`, sign = candleSays(c, a, say), fits = sign ? sign.side === p.side : null, far = Math.abs(x.close - p.entry);
  const tail = p.state === 'idea' ? `\n\nNo order waits yet. Say "${verb} it when it gets there" and I prepare it.` : '', head = p.state === 'idea' ? `**${s > 0 ? 'Buy' : 'Sell'} ${p.name}, waiting at ${say(p.entry)}**\n- Stop ${say(p.stop)}\n- Target ${say(p.target)}\n\n` : '';
  if (p.state === 'open') {
    if (sign && !fits) return { key: 'against', loud: true, text: `Look at your ${p.name} ${verb}. ${when} ${sign.text}. That is against you.${oddsText(odds)} It is at ${say(p.stop)}.` };
    if (s * (x.close - p.entry) >= 0.5 * Math.abs(p.target - p.entry)) return { key: 'half', loud: false, text: `Your ${p.name} ${verb} is more than halfway to the target. Price is at ${say(x.close)}, the target is ${say(p.target)}.` };
    return sign ? { key: 'with', loud: false, text: `Good for your ${p.name} ${verb}. ${when} ${sign.text}.${oddsText(odds)}` } : null;
  }
  if (s * (x.close - p.stop) < 0) return { key: 'over', loud: p.state === 'waiting', text: `Your ${p.name} ${verb} plan no longer holds. ${when} closed at ${say(x.close)}, past the stop at ${say(p.stop)}.${p.state === 'waiting' ? ' I would take the order off.' : ' Ask me for a new one.'}` };
  if (!p.breakout && s * ((s > 0 ? x.high : x.low) - p.target) >= 0) return { key: 'missed', loud: false, text: `${p.name} went to ${say(p.target)} without coming to your entry at ${say(p.entry)}. That ${verb} is gone. Do not chase it.` };
  const at = p.entry >= x.low - 0.25 * a && p.entry <= x.high + 0.25 * a;
  if (sign && (at || far <= 2.5 * a)) return fits ? { key: 'with', loud: at, text: `${head}${at ? `${p.name} is at your ${verb} entry.` : `Your ${p.name} ${verb} may be starting without you, ${say(far)} from the entry.`} ${when} ${sign.text}. That points ${s > 0 ? 'up' : 'down'}, the way of your plan.${oddsText(odds)}${at ? '' : ' Wait for your price.'}${tail}` }
    : at ? { key: 'against', loud: true, text: `${head}${p.name} is at your ${verb} entry, but ${when.replace('The', 'the')} ${sign.text}. That points ${s > 0 ? 'down' : 'up'}, against your plan.${oddsText(odds)}` } : null;
  return at || far <= 0.6 * a ? { key: 'near', loud: true, text: `${head}${p.name} is near your ${verb} entry: ${say(x.close)}, and you wait for ${say(p.entry)}. ${p.breakout ? `I want a candle that closes ${s > 0 ? 'above' : 'below'} it.` : `I want to see a candle that turns ${s > 0 ? 'up' : 'down'} there.`}${tail}` } : null;
}

/** What fresh news means for a plan, from what the same kind of news did here before. */
export function newsSays(p: Planned, e: { label: string; size: number; way: 'up' | 'down' | null; n: number }): string {
  const with_ = e.way && (e.way === 'up') === (p.side === 'long'); return `News is out: ${e.label}. In ${e.n} earlier cases it moved ${p.name} ${e.size} times an ordinary hour, ${e.way ? `mostly ${e.way}. That is ${with_ ? 'with' : 'against'} your ${p.side === 'long' ? 'buy' : 'sell'}` : 'both ways'}. ${p.state === 'open' ? 'Prices can jump over a stop now.' : 'I would wait an hour before a new entry.'}`;
}

/** The market is turning against a plan: worth saying once, before the stop says it. */
export function shiftSays(p: Planned, s: Shift, say: (n: number) => string): Say | null {
  if ((s.dir === 'up') === (p.side === 'long') || s.stage < 4) return null; const buy = p.side === 'long' ? 'buy' : 'sell';
  return { key: 'shift', loud: true, text: `${p.name} may be turning ${s.dir}, against your ${buy}. The 15 minutes broke ${say(s.level)} and ${s.confirmed === 'held' ? 'the break held' : 'price ran on'}${s.agrees ? ', and the hour turned too' : ', but the hour has not turned yet'}. Often it is only a pullback. ${p.state === 'open' ? `Your stop at ${say(p.stop)} decides.` : 'I would wait before I enter.'}` };
}
export interface PlanTalkOptions { /** A change of direction that is under way. */ shift?: (symbol: string) => Shift | null; file: string; users: () => string[]; plans: (user: string) => Planned[]; candles: (symbol: string) => Candle[]; history?: (symbol: string) => Promise<Candle[]>; /** Fresh news of a kind that was measured to move this market. */ news?: (symbol: string) => { label: string; size: number; way: 'up' | 'down' | null; n: number } | null; barMs: number; digits: (symbol: string) => number; speak: (user: string, p: Planned, s: Say) => void; now?: () => number; log?: (s: string) => void }
const DAY = 86_400_000, GAP = 45 * 60_000, MOST = 8;
export function createPlanTalk(o: PlanTalkOptions) {
  type Saved = { said: Record<string, { at: number; keys: string[]; state: string }>; sent: Record<string, number[]>; quiet: Record<string, true> }; const now = o.now ?? Date.now; let s: Saved = { said: {}, sent: {}, quiet: {} }; const done = new Map<string, number>(), odds = new Map<string, { at: number; v?: Odds }>();
  try { if (existsSync(o.file)) s = { ...s, ...(JSON.parse(readFileSync(o.file, 'utf8')) as Partial<Saved>) }; } catch { /* starts again */ }
  const save = () => { try { mkdirSync(dirname(o.file), { recursive: true }); writeFileSync(`${o.file}.tmp`, JSON.stringify(s)); renameSync(`${o.file}.tmp`, o.file); } catch (e) { o.log?.(`plan talk not saved: ${String(e)}`); } };
  const sayer = (sym: string) => (n: number) => n.toFixed(o.digits(sym)), closed = (sym: string) => o.candles(sym).filter((x) => x.time + o.barMs <= now()).slice(-60);
  const learn = (sym: string) => { const h = odds.get(sym); if (!o.history || (h && now() - h.at < DAY)) return; odds.set(sym, { at: now(), v: h?.v }); void o.history(sym).then((c) => { if (c.length > 500) odds.set(sym, { at: now(), v: candleOdds(c) }); }).catch(() => {}); };
  return {
    tick() {
      const t = now(); let any = false; for (const u of o.users()) { if (s.quiet[u]) continue; for (const p of o.plans(u)) {
        const id = `${u}|${p.id}`, was = s.said[id], c = closed(p.symbol), last = c.at(-1); if (!last || t - last.time > 3 * o.barMs) continue; learn(p.symbol); const sent = (s.sent[u] ?? []).filter((x) => t - x < DAY);
        const tell = (w: Say) => { o.speak(u, p, w); s.sent[u] = [...sent, t]; s.said[id] = { at: t, keys: [...(was?.state === p.state ? was.keys : []), w.key], state: p.state }; any = true; };
        if (!was) { s.said[id] = { at: t, keys: [], state: p.state }; any = true; done.set(id, last.time); continue; } // first sight: nothing to say about what they just did
        if (p.state === 'open' && was.state !== 'open') { tell({ key: 'in', loud: true, text: `${p.drawn ? `Price reached the ${p.side} you drew on ${p.name},` : `Your ${p.name} ${p.side === 'long' ? 'buy' : 'sell'} is open`} at ${sayer(p.symbol)(p.entry)}. It ends at ${sayer(p.symbol)(p.target)} or at ${sayer(p.symbol)(p.stop)}. I keep watching.` }); done.set(id, last.time); continue; }
        const fresh = o.news?.(p.symbol); if (fresh && !(was.state === p.state && was.keys.includes('news')) && sent.length < MOST) { tell({ key: 'news', loud: true, text: newsSays(p, fresh) }); continue; }
        if (done.get(id) === last.time) continue; done.set(id, last.time); if (last.time + o.barMs <= p.at) continue; // only candles that closed after the plan was made
        if (sent.length >= MOST || (sent.length && t - sent.at(-1)! < GAP)) continue; const turn = o.shift?.(p.symbol), w = (turn && turn.at > p.at && !(was.state === p.state && was.keys.includes('shift')) ? shiftSays(p, turn, sayer(p.symbol)) : null) ?? readPlan(p, c, o.barMs, sayer(p.symbol), odds.get(p.symbol)?.v); if (w && !(was.state === p.state && (was.keys.includes(w.key) || was.keys.includes('over') || was.keys.includes('missed')))) tell(w);
      } }
      for (const [k, v] of Object.entries(s.said)) if (t - v.at > 30 * DAY) { delete s.said[k]; any = true; } if (any) save();
    },
    /** The plans of this person on a market as they stand, in words. */
    view(user: string, symbol?: string): string { const f = o.plans(user).filter((p) => !symbol || p.symbol === symbol); return f.map((p) => { const c = closed(p.symbol), say = sayer(p.symbol), x = c.at(-1), a = atrOf(c, 14).at(-1) ?? 0, sign = x ? candleSays(c, a, say) : null; return `**${p.side === 'long' ? 'Buy' : 'Sell'} ${p.name}**, ${p.state === 'open' ? `open from ${say(p.entry)}` : p.state === 'waiting' ? `waiting at ${say(p.entry)}` : `planned at ${say(p.entry)}, no order waits`}\n- Stop ${say(p.stop)}\n- Target ${say(p.target)}${x ? `\n- Price ${say(x.close)}, ${say(Math.abs(x.close - p.entry))} from the entry` : ''}${x ? `\n\n${sign ? `The last candle ${sign.text}. That ${sign.side === p.side ? 'fits' : 'is against'} the plan.${oddsText(odds.get(p.symbol)?.v)}` : 'The last candle says nothing special.'}` : ''}`; }).join('\n\n'); },
    /** How often candles were right, for each market it follows. */
    odds: () => [...odds].flatMap(([symbol, v]) => (v.v && v.v.n >= 100 ? [{ symbol, ...v.v }] : [])),
    quiet(user: string, on: boolean) { if (on) s.quiet[user] = true; else delete s.quiet[user]; save(); },
  };
}
