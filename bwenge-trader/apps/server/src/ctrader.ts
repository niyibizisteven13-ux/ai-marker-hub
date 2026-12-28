import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fromBroker } from '@bwenge/data';
import type { BrokerApi } from './broker.js';
import { createLine, Lost, PT, Refused, type Dial, type Line, type Msg } from './ctraderWire.js';

/**
 * Accounts at brokers with cTrader. The person signs in on cTrader's own page and ticks their accounts there; we never see a password. We keep the permission cTrader
 * gives, sealed, and ask for the smaller one, to look only, unless they chose to trade. Then this connector does for their account what the add-on does in MetaTrader:
 * it tells broker.ts what it sees and carries out the orders the person confirmed, once each, after checking every limit again. The AI bot has no way in here.
 */
/** How a sign-in ended: done, too slow, cTrader said no, or no account was ticked. */
export type Finish = 'ok' | 'late' | 'fail' | 'none';
export interface Grant { access: string; refresh: string; until: number; /** May place orders. */ trade: boolean }
interface Kept { box: string; /** Old trades are known up to here, per account. */ from: Record<string, number>; /** cTrader no longer accepts it: sign in again. */ again?: true }
const LIMITS = { risk: 2, day: 5, open: 5 }, DAY = 86_400_000, WEEK = 7 * DAY, YEAR = 365 * DAY, PAGE = 'https://openapi.ctrader.com/apps/auth', TOKEN = 'https://openapi.ctrader.com/apps/token', MAX = 5;
/** Its answers in plain words. The rest are shown as they came. */
const WORDS: Record<string, string> = { NOT_ENOUGH_MONEY: 'Not enough free margin.', MARKET_CLOSED: 'This market is closed.', SYMBOL_HAS_HOLIDAY: 'This market is closed today.', TRADING_DISABLED: 'Trading is closed for this market.', TRADING_NOT_ALLOWED: 'This account can only look.', NO_QUOTES: 'No price for this market now.', POSITION_NOT_FOUND: 'That trade is no longer open.', POSITION_NOT_OPEN: 'That trade is no longer open.', TRADING_BAD_VOLUME: 'Your broker does not take this size.', TRADING_BAD_STOPS: 'Your broker does not take this stop.', PROTECTION_IS_TOO_CLOSE_TO_MARKET: 'The stop or target is too close to the price.', MAX_EXPOSURE_REACHED: 'Your broker allows no more of this market.', TOO_MANY_POSITIONS: 'Your broker allows no more trades.', SHORT_SELLING_NOT_ALLOWED: 'Your broker does not allow selling this first.', PENDING_EXECUTION: 'Another order for this trade is still on its way.' };
const words = (code: string, text?: string) => WORDS[code] ?? `Refused by your broker. ${text || code}`, DEAD = ['CH_ACCESS_TOKEN_INVALID', 'OA_AUTH_TOKEN_EXPIRED', 'ACCESS_DENIED', 'INVALID_GRANT'];
const FILLED = 3, STOPPED = [5, 6, 7], PART = 11, BUY = 1, money = (n: number | undefined, digits: number | undefined) => (n ?? 0) / 10 ** (digits ?? 2);
interface Told { id: string; ok: boolean; sure: boolean; price: number; lots: number; ticket: string; text: string }
type Out = Pick<Told, 'ok' | 'sure' | 'text'> & { event?: Msg; filled: number; paid: number };

/** One account. It keeps what cTrader last said and reports it every few seconds. */
function createSeat(o: { user: string; ctid: number; live: boolean; login: string; broker: string; may: boolean; line: Line; from: number; feed: (body: unknown) => string | null; onHistory: (from: number) => void; now: () => number; log: (m: string) => void; answerMs: number }) {
  const { line, ctid, now } = o, ask = (type: number, body: Msg = {}, slow = false) => line.ask(type, { account: ctid, ...body }, slow);
  let trader: Msg | null = null, assets = new Map<number, string>(), light = new Map<number, Msg>(), byName = new Map<string, number>(), names: string[] = [], ready = false, closed = false, fedAt = 0, hurry = 0, pnlAt = 0, truthAt = 0, pnlDigits = 2, pnlBusy = false, truth: Promise<void> | null = null, want: { name: string; until: number } | null = null, history = false, /** Old trades are read up to here, and not yet handed over. */ known: number | null = null;
  const kinds = new Map<number, Msg>(), positions = new Map<number, Msg>(), waiting = new Map<number, Msg>(), deals = new Map<number, Msg>(), spots = new Map<number, { bid?: number; ask?: number }>(), subs = new Map<number, number>(), pnl = new Map<number, number>(), chains = new Map<number, Msg[] | null>(), sentDone = new Map<string, string>(), acted = new Set<string>();
  let did: Told[] = [], queue: Promise<unknown> = Promise.resolve(), watcher: ((type: number, body: Msg, id?: string) => void) | null = null;
  const mark = createHash('sha256').update(`ctrader|${o.user}|${ctid}`).digest('hex').slice(0, 24), digits = () => trader?.digits as number | undefined;

  const learn = async (ids: number[]) => { const need = [...new Set(ids)].filter((i) => !kinds.has(i)); for (let i = 0; i < need.length; i += 50) for (const s of (await ask(PT.symbol, { ids: need.slice(i, i + 50) })).list as Msg[]) kinds.set(s.id as number, s); };
  /** Prices for these markets, for as long as someone needs them. */
  const follow = (ids: number[], ms = 120_000) => { const fresh = ids.filter((i) => !subs.has(i)); for (const i of ids) subs.set(i, Math.max(subs.get(i) ?? 0, now() + ms)); if (fresh.length) void ask(PT.watch, { ids: fresh }).catch((e: Error) => { if (!(e instanceof Refused && e.code === 'ALREADY_SUBSCRIBED')) for (const i of fresh) subs.delete(i); }); };
  const tickOf = (id: number) => 10 ** -((kinds.get(id)?.digits as number | undefined) ?? 5), lotOf = (id: number) => (kinds.get(id)?.lot as number | undefined) || 10_000_000;
  /** What one unit of this asset is worth in the account's money, rounded against us. Null until it is known. */
  const rate = (asset: number): number | null => {
    const home = trader?.asset as number; if (asset === home) return 1; if (!chains.has(asset)) { chains.set(asset, null); void ask(PT.chain, { first: asset, last: home }).then((r) => { chains.set(asset, r.list as Msg[]); }, () => { chains.delete(asset); }); }
    const c = chains.get(asset); if (!c?.length) return null; follow(c.map((x) => x.id as number)); let at = asset, r = 1;
    for (const x of c) { const p = spots.get(x.id as number); if (!p?.bid || !p.ask) return null; if (x.base === at) { r *= p.ask; at = x.quote as number; } else if (x.quote === at) { r /= p.bid; at = x.base as number; } else return null; } return at === home ? r : null;
  };
  const quote = (name: string) => {
    const id = byName.get(name), k = id !== undefined ? kinds.get(id) : undefined, p = id !== undefined ? spots.get(id) : undefined; if (id === undefined || !k || !p?.bid || !p.ask || p.ask < p.bid) return null; const tick = tickOf(id), lot = lotOf(id), r = rate(light.get(id)!.quote as number); if (!r || k.mode) return null;
    const far = Math.max((k.slGap as number | undefined) ?? 0, (k.tpGap as number | undefined) ?? 0);
    return { name, bid: p.bid, ask: p.ask, digits: k.digits as number, tick, worth: (lot / 100) * tick * r, step: ((k.step as number) || (k.least as number) || lot / 100) / lot, least: ((k.least as number) || lot / 100) / lot, most: ((k.most as number) || lot * 100) / lot, gap: k.gapIn === 2 ? (far / 10_000) * p.ask : far * tick };
  };
  const balance = () => money(trader?.balance as number, digits()), equity = () => balance() + [...positions.keys()].reduce((s, id) => s + (pnl.get(id) ?? 0), 0);
  const askPnl = async () => { if (pnlBusy) return; pnlBusy = true; pnlAt = now(); try { const r = await ask(PT.pnl); pnlDigits = (r.digits as number | undefined) ?? 2; for (const x of r.list as Msg[]) pnl.set(x.id as number, money((x.net as number | undefined) ?? 0, pnlDigits)); } finally { pnlBusy = false; } };
  /** What is open and what waits, straight from cTrader. One question at a time. */
  const recount = (): Promise<void> => (truth ??= (async () => { truthAt = now(); const r = await ask(PT.now); positions.clear(); waiting.clear(); for (const p of r.positions as Msg[]) if (p.status === 1) positions.set(p.id as number, p); for (const w of r.waiting as Msg[]) if ([2, 3, 6].includes(w.kind as number) && !w.closing) waiting.set(w.id as number, w); for (const id of pnl.keys()) if (!positions.has(id)) pnl.delete(id);
    const ids = [...positions.values(), ...waiting.values()].map((p) => p.data.symbol as number); await learn(ids); if (positions.size) { follow([...positions.values()].map((p) => p.data.symbol as number)); if ([...positions.keys()].some((id) => !pnl.has(id))) await askPnl(); } })().finally(() => { truth = null; }));
  /** Finished trades between two moments, at most a week at a time: cTrader's own rule. */
  const week = async (from: number, to: number) => { for (let end = to; end > from;) { const r = await ask(PT.deals, { from, to: end, most: 1000 }, true), l = r.list as Msg[]; for (const d of l) deals.set(d.id as number, d); const first = Math.min(...l.map((d) => d.time as number)); if (!r.more || !l.length || first >= end) return; end = first; } };
  const older = async () => { if (history) return; history = true; const t = now(), stop = Math.max(o.from, (trader?.since as number | undefined) ?? 0, t - YEAR); try { for (let end = t - WEEK; end > stop && !closed; end -= WEEK) await week(Math.max(stop, end - WEEK), end); if (closed) return; await learn([...deals.values()].map((d) => d.symbol as number)); known = Math.min(now(), ...[...positions.values()].map((p) => (p.data.opened as number | undefined) ?? 0)) - DAY; } catch { history = false; } };

  const nameOf = (id: number) => (light.get(id)?.name as string | undefined) ?? '', isBuy = (side: unknown) => side === BUY;
  const finished = () => {
    const by = new Map<number, Msg[]>(); for (const d of deals.values()) if (d.closed && !positions.has(d.position as number)) by.set(d.position as number, [...(by.get(d.position as number) ?? []), d]); const out = [];
    for (const [id, l] of by) {
      const symbol = l[0]!.symbol as number; if (!kinds.has(symbol) || !nameOf(symbol)) continue; let net = 0, volume = 0, time = 0; for (const d of l) { const c = d.closed as Msg, dg = (c.digits as number | undefined) ?? digits(); net += money(c.gross as number, dg) + money(c.swap as number, dg) - Math.abs(money(c.commission as number, dg)) - Math.abs(money(c.fee as number, dg)); volume += ((c.volume as number | undefined) ?? (d.filled as number)) || 0; time = Math.max(time, d.time as number); }
      const key = `${net.toFixed(2)}|${volume}`; if (sentDone.get(String(id)) === key) continue; out.push({ key, row: { id: String(id), symbol: nameOf(symbol), side: isBuy(l[0]!.side) ? 'short' : 'long', lots: volume / lotOf(symbol), net: Math.round(net * 100) / 100, time } });
    }
    return out.slice(0, 1000);
  };
  /** Every switch that must be on before an order goes out. Empty when all are. */
  const blocked = () => (!o.may ? 'This connection can only watch. Connect again and choose Trade.' : trader?.rights ? 'cTrader lets this account only look or close.' : trader?.limited ? 'This account needs guaranteed stops. Trade it in cTrader.' : trader?.kind === 2 ? 'Spread betting accounts can only be watched here.' : '');

  const report = () => {
    if (!ready || closed || !trader || !line.ready) return; if (positions.size && [...positions.keys()].some((id) => !pnl.has(id))) { if (now() - pnlAt > 2000) void askPnl().catch(() => {}); return; }
    fedAt = now(); const eq = equity(), margin = [...positions.values()].reduce((s, p) => s + money(p.margin as number, (p.digits as number | undefined) ?? digits()), 0), why = blocked(), results = finished(), q = want && want.until > now() ? quote(want.name) : null, answers = did;
    const reply = o.feed({
      account: { broker: (trader.broker as string) || o.broker || 'cTrader', server: `cTrader ${o.live ? 'Live' : 'Demo'}`, login: o.login.slice(-3), demo: !o.live, currency: assets.get(trader.asset as number) ?? 'USD', leverage: Math.round(((trader.leverage as number) ?? 0) / 100), balance: balance(), equity: eq, margin, free: eq - margin },
      mark, trade: !why, why, bot: false, limits: LIMITS, names, done: results.map((r) => r.row), ...(q ? { quote: q } : {}), did: answers,
      open: [...positions.values()].map((p) => { const s = p.data.symbol as number, long = isBuy(p.data.side), x = spots.get(s); return { id: String(p.id), symbol: nameOf(s), side: long ? 'long' : 'short', lots: p.data.volume / lotOf(s), entry: p.price ?? 0, price: (long ? x?.bid : x?.ask) ?? p.price ?? 0, sl: p.sl ?? 0, tp: p.tp ?? 0, profit: pnl.get(p.id as number) ?? 0, time: (p.data.opened as number | undefined) ?? 0 }; }),
      wait: [...waiting.values()].map((w) => { const s = w.data.symbol as number; return { id: String(w.id), symbol: nameOf(s), side: isBuy(w.data.side) ? 'long' : 'short', lots: w.data.volume / lotOf(s), price: w.stop ?? w.limit ?? 0, sl: w.sl ?? 0, tp: w.tp ?? 0, until: w.until ?? 0 }; }),
    });
    if (reply === null || !reply.startsWith('OK')) return; for (const r of results) sentDone.set(r.row.id, r.key); did = did.filter((x) => !answers.includes(x)); if (known !== null && results.length < 1000) { o.onHistory(known); known = null; }
    for (const l of reply.split('\n')) { const p = l.split('|'); if (p[0] === 'Q' && p[1]) { hurry = now() + 5000; const id = byName.get(p[1]); want = { name: p[1], until: now() + 15_000 }; if (id !== undefined) { follow([id]); void learn([id]).catch(() => {}); } } else if (p[0] === 'O' && p[1] && !acted.has(p[1])) { acted.add(p[1]); queue = queue.then(() => act(p)).catch((e: Error) => { o.log(`cTrader order ${p[1]}: ${e.message}`); tell(p[1]!, { ok: false, sure: false, text: 'Not known. Look in cTrader before you try again.' }); }); } }
  };
  const tell = (id: string, r: { ok: boolean; sure: boolean; text: string; price?: number; lots?: number; ticket?: string }) => { did.push({ price: 0, lots: 0, ticket: '0', ...r, id }); hurry = now() + 5000; report(); }, no = (id: string, text: string) => tell(id, { ok: false, sure: true, text });

  /** Sends one trade message, once, and waits for the end of the story. `over` says when a message that is not a fill ends it. */
  const send = (type: number, body: Msg, mine: string | null, over: (m: Msg) => boolean): Promise<Out> => new Promise((done) => {
    let order: number | null = null, filled = 0, cost = 0, event: Msg | undefined, id: string | null = null; const end = (r: Pick<Out, 'ok' | 'sure' | 'text'>) => { clearTimeout(timer); watcher = null; done({ ...r, ...(event ? { event } : {}), filled, paid: filled ? cost / filled : 0 }); };
    const lost = () => end(filled ? { ok: true, sure: true, text: '' } : { ok: false, sure: false, text: 'cTrader did not say what happened. Look there before you try again.' }), timer = setTimeout(lost, o.answerMs);
    watcher = (t, m, from) => {
      if (t === 0) return lost(); if (t === PT.wrong || t === PT.error || t === PT.refused) { if (from === id || (!from && t === PT.refused && (m.order === undefined || m.order === order))) end({ ok: false, sure: true, text: words(String(m.code ?? ''), m.text as string) }); return; }
      if (t !== PT.done) return; const x = m.order as Msg | undefined, ours = from === id || (order !== null && x?.id === order) || (!!mine && x?.mine === mine); if (!ours) return; if (x?.id !== undefined && order === null && type !== PT.protect) order = x.id as number;
      if (m.position || !event) event = m; if ((m.what === FILLED || m.what === PART) && m.deal) { const v = (m.deal.filled as number) || 0; filled += v; cost += v * ((m.deal.price as number) || 0); }
      if (m.what === FILLED || over(m)) return end({ ok: true, sure: true, text: '' }); if (STOPPED.includes(m.what as number)) return end(filled ? { ok: true, sure: true, text: '' } : { ok: false, sure: true, text: m.code ? words(String(m.code)) : 'The price moved. Nothing was filled.' });
    };
    id = line.say(type, { account: ctid, ...body }); if (id === null) end({ ok: false, sure: true, text: 'Not connected to cTrader. Nothing was sent.' });
  });
  const today = () => { const day = Math.floor(now() / DAY) * DAY; let shut = 0; for (const d of deals.values()) if (d.closed && (d.time as number) >= day) { const c = d.closed as Msg, dg = (c.digits as number | undefined) ?? digits(); shut += money(c.gross as number, dg) + money(c.swap as number, dg) - Math.abs(money(c.commission as number, dg)) - Math.abs(money(c.fee as number, dg)); } return { all: shut + equity() - balance(), start: balance() - shut }; };

  /** O | id | mark | open, close or change | market | B or S | lots | price seen | slip | stop | target | ticket: a person confirmed it on the site. */
  async function act(p: string[]) {
    const [, id, to, what, name, side] = p as [string, string, string, string, string, string], [lots, seen, slip, stop, target] = p.slice(6, 11).map(Number) as [number, number, number, number, number], ticket = Number(p[11]), why = blocked(), buy = side === 'B';
    if (why && what !== 'close') return no(id, why); if (!o.may) return no(id, why); if (to !== mark) return no(id, 'That is another account.'); const symbol = byName.get(name), k = symbol !== undefined ? kinds.get(symbol) : undefined;
    if (what === 'close' || what === 'change') {
      const at = positions.get(ticket); if (!at) return no(id, 'That trade is no longer open.'); const s = at.data.symbol as number, dg = (kinds.get(s)?.digits as number | undefined) ?? 5, size = (v: number) => Math.round((v / lotOf(s)) * 1e6) / 1e6; if (nameOf(s) !== name) return no(id, 'That trade is no longer open.');
      if (what === 'close') { const r = await send(PT.exit, { position: ticket, volume: at.data.volume }, null, () => false); void recount().catch(() => {}); return tell(id, { ok: r.ok, sure: r.sure, price: r.paid, lots: size(r.filled), text: r.ok ? `Closed ${size(r.filled)} ${name} at ${r.paid.toFixed(dg)}${r.filled < at.data.volume ? '. A part is still open' : ''}` : r.text }); }
      if (!(stop > 0)) return no(id, 'Keep a stop on every trade.'); const r = await send(PT.protect, { position: ticket, sl: Number(stop.toFixed(dg)), ...(target > 0 ? { tp: Number(target.toFixed(dg)) } : {}) }, null, (m) => [2, 4].includes(m.what as number)); void recount().catch(() => {});
      return tell(id, { ok: r.ok, sure: r.sure, price: (isBuy(at.data.side) ? spots.get(s)?.bid : spots.get(s)?.ask) ?? 0, lots: size(at.data.volume), text: r.ok ? `Stop moved to ${stop.toFixed(dg)}${target > 0 ? `, target ${target.toFixed(dg)}` : ', no target'}` : r.text });
    }
    if (what !== 'open') return no(id, 'Not possible here.'); const q = quote(name); if (!q || symbol === undefined || !k) return no(id, `No price for ${name}`); const price = buy ? q.ask : q.bid, eq = equity();
    if (!(stop > 0) || (buy ? stop >= price : stop <= price)) return no(id, 'The stop is on the wrong side of the price'); if (target > 0 && (buy ? target <= price : target >= price)) return no(id, 'The target is on the wrong side of the price'); const moved = Math.abs(price - seen); if (!(slip > 0) || moved > slip) return no(id, 'The price moved. Nothing was sent.');
    const loss = (Math.abs(price - stop) / q.tick) * q.worth * lots; if (!(loss > 0) || !(eq > 0)) return no(id, 'The risk could not be worked out. Nothing was sent.'); if (loss > (eq * LIMITS.risk) / 100 * 1.05) return no(id, `Risks more than your limit of ${LIMITS.risk} percent`); if (positions.size >= LIMITS.open) return no(id, `You already have your limit of ${LIMITS.open} trades open`);
    const t = today(); if (t.all < 0 && -t.all >= (t.start * LIMITS.day) / 100) return no(id, 'You reached your loss limit for today'); if (trader!.kind === 1 && [...positions.values()].some((x) => x.data.symbol === symbol)) return no(id, 'This account holds one trade per market. Close it first.');
    const volume = Math.round(lots * lotOf(symbol)), step = (k.step as number) || (k.least as number) || 1; if (!(volume > 0) || volume % step !== 0 || volume < ((k.least as number) || 1) || (k.most && volume > k.most)) return no(id, 'Your broker does not take this size.');
    // The stop goes in with the order, so there is no moment without one. It is given as a distance: cTrader takes no fixed level with an order at the market.
    const dg = q.digits, away = (n: number) => Math.round((Math.round(Math.abs(price - n) / q.tick) * q.tick) * 100_000), r = await send(PT.enter, { symbol, kind: 5, side: buy ? 1 : 2, volume, from: Number(price.toFixed(dg)), slip: Math.min(1e6, Math.max(0, Math.floor((slip - moved) / q.tick + 1e-6))), label: 'Fidxtrade', comment: 'Fidxtrade', mine: id, slAway: away(stop), ...(target > 0 ? { tpAway: away(target) } : {}) }, id, () => false);
    if (!r.ok) { void recount().catch(() => {}); return no2(id, r); } const size = Math.round((r.filled / lotOf(symbol)) * 1e6) / 1e6, where = (r.event?.position?.id ?? r.event?.deal?.position) as number | undefined; let safe = false;
    // Look that the stop is really there, and move it to the exact level that was confirmed.
    try { await recount(); let at = where !== undefined ? positions.get(where) : undefined; if (at) { const off = (a: unknown, b: number) => Math.abs(((a as number | undefined) ?? 0) - b) > q.tick / 2; if (off(at.sl, stop) || (target > 0 && off(at.tp, target))) { await send(PT.protect, { position: where, sl: Number(stop.toFixed(dg)), ...(target > 0 ? { tp: Number(target.toFixed(dg)) } : {}) }, null, (m) => [2, 4].includes(m.what as number)); await recount(); at = positions.get(where!); } safe = !at || ((at.sl as number | undefined) ?? 0) > 0; } else safe = where !== undefined && !positions.has(where); } catch { /* said below */ }
    tell(id, { ok: true, sure: true, price: r.paid, lots: size, ticket: where !== undefined ? String(where) : '0', text: `${buy ? 'Bought' : 'Sold'} ${size} ${name} at ${r.paid.toFixed(dg)}${safe ? '' : '. The stop could not be confirmed. Check it in cTrader now'}` });
  }
  const no2 = (id: string, r: Out) => tell(id, { ok: false, sure: r.sure, text: r.text });

  return {
    user: o.user, ctid, live: o.live, get ready() { return ready; },
    /** The line is new: learn the account again from the start. */
    async open() {
      ready = false; subs.clear(); spots.clear(); chains.clear(); pnl.clear(); truth = null; const [t, a, s] = await Promise.all([ask(PT.trader), ask(PT.assets), ask(PT.symbols)]); trader = t.trader as Msg; assets = new Map((a.list as Msg[]).map((x) => [x.id as number, x.name as string])); light = new Map((s.list as Msg[]).map((x) => [x.id as number, x])); byName = new Map(); names = [];
      for (const x of s.list as Msg[]) { const n = x.name as string | undefined; if (!n || /[|\r\n]/.test(n) || n.length > 32 || byName.has(n)) continue; byName.set(n, x.id as number); if (x.on !== false && fromBroker(n) && names.length < 400) names.push(n); }
      await recount(); const t0 = now(); await week(t0 - WEEK, t0); await learn([...deals.values()].map((d) => d.symbol as number)); if (closed) return; ready = true; report(); void older();
    },
    tick(watched: boolean) {
      if (!ready || closed || !line.ready) return; const t = now(), quick = hurry > t; if (t - truthAt > 60_000) { void recount().catch(() => {}); void ask(PT.trader).then((r) => { trader = r.trader as Msg; }).catch(() => {}); } if (positions.size && t - pnlAt > (quick || watched ? 3000 : 20_000)) void askPnl().catch(() => {});
      const over = [...subs].filter(([, until]) => until < t).map(([i]) => i), held = new Set([...positions.values()].map((p) => p.data.symbol as number)); const drop = over.filter((i) => !held.has(i)); if (drop.length) { for (const i of drop) { subs.delete(i); spots.delete(i); } void ask(PT.unwatch, { ids: drop }).catch(() => {}); } if (!history) void older(); if (t - fedAt >= (quick ? 900 : 2900)) report();
    },
    event(type: number, m: Msg, id?: string) {
      if (type === PT.spot) { const s = spots.get(m.symbol as number) ?? {}; if (m.bid) s.bid = m.bid / 100_000; if (m.ask) s.ask = m.ask / 100_000; if (subs.has(m.symbol as number)) spots.set(m.symbol as number, s); return; } if (type === PT.traderNews) { trader = { ...trader, ...(m.trader as Msg) }; return; }
      if (type === PT.done) { const d = m.deal as Msg | undefined; if (d) { deals.set(d.id as number, d); if (d.closed?.balance !== undefined && trader) trader.balance = d.closed.digits !== undefined && d.closed.digits !== digits() ? Math.round(money(d.closed.balance as number, d.closed.digits as number) * 10 ** (digits() ?? 2)) : d.closed.balance; } if (ready) setTimeout(() => { if (closed) return; void recount().then(() => learn(d ? [d.symbol as number] : [])).then(() => { if (positions.size) return askPnl(); }).then(report).catch(() => {}); if (m.what === 10 || m.what === 12) void ask(PT.trader).then((r) => { trader = r.trader as Msg; }).catch(() => {}); }, 150).unref?.(); }
      watcher?.(type, m, id);
    },
    down() { ready = false; watcher?.(0, {}); }, close() { closed = true; ready = false; watcher?.(0, {}); },
  };
}
type Seat = ReturnType<typeof createSeat>;

export function createCtrader(o: { id: string; secret: string; /** The return address registered at cTrader. */ back: string; file: string; broker: Pick<BrokerApi, 'attach' | 'feed'>; fetcher?: typeof fetch; dial?: Dial; now?: () => number; log?: (m: string) => void; answerMs?: number; backMs?: number }) {
  const now = o.now ?? Date.now, log = o.log ?? (() => {}), f = o.fetcher ?? fetch, starts = new Map<string, { user: string; trade: boolean; at: number }>(), seats = new Map<string, Seat>(), renewing = new Map<string, Promise<Grant | null>>(), seen = new Map<string, number>(), opening = new Set<string>(), /** When a renewed permission was last tried at once. */ fresh = new Map<string, number>(); let users: Record<string, Kept> = Object.create(null) as Record<string, Kept>;
  const store = (file: string, s: string) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(`${file}.tmp`, s, { mode: 0o600 }); renameSync(`${file}.tmp`, file); }, save = () => { try { store(o.file, JSON.stringify({ users })); } catch (e) { log(`cTrader permissions not saved: ${(e as Error).message}`); } };
  try { if (existsSync(o.file)) users = Object.assign(Object.create(null), (JSON.parse(readFileSync(o.file, 'utf8')) as { users?: object }).users ?? {}) as Record<string, Kept>; } catch { log('cTrader: the saved file could not be read; it was kept as .broken'); try { renameSync(o.file, `${o.file}.broken`); } catch { /* read only */ } }
  // The seal is in a file of its own, so a copy of the data file alone opens nothing.
  const sealFile = o.file.replace(/\.json$/, '') + '.seal'; let seal: Buffer | null = null; const sealKey = () => { if (seal) return seal; try { const b = Buffer.from(readFileSync(sealFile, 'utf8').trim(), 'hex'); if (b.length === 32) return (seal = b); } catch { /* first use */ } seal = randomBytes(32); store(sealFile, seal.toString('hex')); return seal; };
  const lock = (g: Grant, u: string) => { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', sealKey(), iv).setAAD(Buffer.from(u)), b = Buffer.concat([c.update(JSON.stringify(g), 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), b]).toString('base64'); };
  const open = (u: string): Grant | null => { const k = users[u]; if (!k) return null; try { const b = Buffer.from(k.box, 'base64'), d = createDecipheriv('aes-256-gcm', sealKey(), b.subarray(0, 12)).setAAD(Buffer.from(u)); d.setAuthTag(b.subarray(12, 28)); return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')) as Grant; } catch { return null; } };
  const keyOf = (live: boolean, ctid: number) => `${live ? 'live' : 'demo'}|${ctid}`, seatsOf = (u: string) => [...seats].filter(([, s]) => s.user === u), dead = (e: unknown) => e instanceof Refused && DEAD.includes(e.code);
  const event = (live: boolean) => (type: number, m: Msg, id?: string) => {
    if (type === PT.ended) { const hit = new Set((m.accounts as number[]).flatMap((c) => seats.get(keyOf(live, c))?.user ?? [])); for (const u of hit) if (!renewing.has(u)) lapse(u); return; }
    if (type === PT.dropped) { const s = seats.get(keyOf(live, m.account as number)); s?.down(); if (s) setTimeout(() => void enter(s), 5000).unref?.(); return; }
    if (typeof m.account === 'number') seats.get(keyOf(live, m.account))?.event(type, m, id); else if (type === PT.wrong || type === PT.error) for (const s of seats.values()) if (s.live === live) s.event(type, m, id);
  };
  const side = (live: boolean): Line => createLine({ side: live ? 'live' : 'demo', id: o.id, secret: o.secret, ...(o.dial ? { dial: o.dial } : {}), ...(o.backMs ? { backMs: o.backMs } : {}), log, onEvent: event(live), onDown: () => { for (const s of seats.values()) if (s.live === live) s.down(); }, onReady: () => { for (const s of seats.values()) if (s.live === live) void enter(s); if (live) void begin(); } });
  const lines = { live: side(true), demo: side(false) }, lineOf = (live: boolean) => (live ? lines.live : lines.demo);
  /** cTrader no longer takes the permission, because it was taken back or ran out. The person signs in again. */
  const lapse = (u: string) => { const k = users[u]; if (!k || k.again) return; k.again = true; save(); for (const [key, s] of seatsOf(u)) { s.close(); seats.delete(key); } log('cTrader: a permission ended'); };

  /** A new pair of keys. The old one dies at once, so the new one is saved before anything else. */
  const renew = (u: string): Promise<Grant | null> => { const busy = renewing.get(u); if (busy) return busy; const job = (async () => { const g = open(u); if (!g) { lapse(u); return null; } try { const r = await lines.live.ask(PT.renew, { refresh: g.refresh }); if (!r.access || !r.refresh || !users[u]) return null; const next: Grant = { ...g, access: r.access as string, refresh: r.refresh as string, until: now() + ((r.seconds as number) || 2_592_000) * 1000 }; users[u]!.box = lock(next, u); save(); return next; } catch (e) { if (e instanceof Refused && !/REQUEST_FREQUENCY|MAINTENANCE|NOT_REACHABLE/.test(e.code)) lapse(u); return null; } })().finally(() => renewing.delete(u)); renewing.set(u, job); return job; };
  /** Signs one account in on its line and starts it. */
  async function enter(s: Seat) {
    const key = keyOf(s.live, s.ctid), line = lineOf(s.live); if (seats.get(key) !== s || !line.ready || opening.has(key)) return; opening.add(key);
    try { let g = open(s.user); if (!g) return lapse(s.user); if (g.until < now() + 60_000) g = await renew(s.user); if (!g) throw new Lost('no permission yet'); await line.ask(PT.sign, { account: s.ctid, access: g.access }).catch((e: unknown) => { if (!(e instanceof Refused && e.code === 'ALREADY_LOGGED_IN')) throw e; }); await s.open(); }
    catch (e) { let soon = 20_000; if (dead(e)) { const g = await renew(s.user); if (!g) return; if (now() - (fresh.get(key) ?? 0) > 60_000) { fresh.set(key, now()); soon = 200; } } setTimeout(() => void enter(s), soon).unref?.(); if (e instanceof Refused) log(`cTrader ${s.live ? 'live' : 'demo'} account: ${e.code}`); } finally { opening.delete(key); }
  }
  /** Which accounts the person ticked, and a seat for each. */
  const joining = new Map<string, Promise<number>>(), join = (u: string) => { let j = joining.get(u); if (!j) joining.set(u, (j = seat(u).finally(() => joining.delete(u)))); return j; };
  async function seat(u: string): Promise<number> {
    let g = open(u); if (!g) { lapse(u); return 0; } if (g.until < now() + 60_000) g = await renew(u); if (!g) return 0; const r = await lines.live.ask(PT.owned, { access: g.access }), may = g.trade && r.scope === 1, k = users[u]; if (!k) return 0;
    const list = (r.list as Msg[]).filter((a) => typeof a.id === 'number').slice(0, MAX); for (const a of list) {
      const live = a.live === true, key = keyOf(live, a.id as number); seats.get(key)?.close(); const ctid = a.id as number;
      const s = createSeat({ user: u, ctid, live, login: String(a.login ?? ctid), broker: String(a.broker ?? ''), may, line: lineOf(live), from: k.from[ctid] ?? 0, now, log, answerMs: o.answerMs ?? 18_000, onHistory: (from) => { const x = users[u]; if (x) { x.from[ctid] = from; save(); } }, feed: (body) => { const out = o.broker.feed(u, `${live ? 'live' : 'demo'}|${ctid}`, body); if (out === null) forget(u); return out; } }); seats.set(key, s); void enter(s);
    }
    return list.length;
  }
  let begun = false; async function begin() { for (const u of Object.keys(users)) if (!users[u]!.again && !seatsOf(u).length) await join(u).catch(async (e: unknown) => { if (dead(e) && (await renew(u))) await join(u).catch(() => {}); }); begun = true; }
  function forget(u: string) { for (const [key, s] of seatsOf(u)) { s.close(); seats.delete(key); void lineOf(s.live).ask(PT.signOut, { account: s.ctid }).catch(() => {}); } if (users[u]) { delete users[u]; save(); } }
  const run = () => { lines.live.start(); lines.demo.start(); };
  const beat = setInterval(() => { const t = now(); for (const s of seats.values()) s.tick((seen.get(s.user) ?? 0) > t); }, 250); beat.unref?.();
  // Well before the end: a month is usual, so three days are left for a server that was off.
  const care = setInterval(() => { if (!lines.live.ready || !begun) return; for (const u of Object.keys(users)) { if (users[u]!.again) continue; const g = open(u); if (!g || g.until - now() < 3 * DAY) void renew(u).then((n) => { if (n) for (const [, s] of seatsOf(u)) void lineOf(s.live).ask(PT.signOut, { account: s.ctid }).catch(() => {}).then(() => { s.down(); void enter(s); }); }); else if (!seatsOf(u).length) void join(u).catch(() => {}); } }, 60_000); care.unref?.();
  if (Object.keys(users).length) run();

  return {
    /** The page at cTrader where the person says yes. `state` goes into a cookie of this browser, so only the one who began can finish. */
    start(user: string, trade: boolean): { url: string; state: string } { const t = now(); for (const [k, s] of starts) if (t - s.at > 600_000) starts.delete(k); if (starts.size > 5000) starts.clear(); run(); const state = randomBytes(18).toString('base64url'); starts.set(state, { user, trade, at: t }); return { url: `${PAGE}?${new URLSearchParams({ client_id: o.id, redirect_uri: o.back, scope: trade ? 'trading' : 'accounts', product: 'web', state })}`, state }; },
    /** Back from cTrader. The code lives about a minute and works once. `echo` is the state in the address: it must match when cTrader sends it. */
    async finish(user: string, state: string, echo: string | null, code: string): Promise<Finish> {
      const s = starts.get(state); starts.delete(state); if (!s || s.user !== user || now() - s.at > 600_000 || (echo !== null && echo !== state) || !/^[\w.~-]{8,2000}$/.test(code)) return 'late';
      const r = await f(`${TOKEN}?${new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: o.back, client_id: o.id, client_secret: o.secret })}`, { headers: { accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(15_000) }).then((x) => x.json() as Promise<Msg>).catch(() => null), access = r?.accessToken ?? r?.access_token, refresh = r?.refreshToken ?? r?.refresh_token;
      if (typeof access !== 'string' || typeof refresh !== 'string') { log(`cTrader sign-in failed: ${String(r?.errorCode ?? 'no answer').slice(0, 60)}`); return 'fail'; } await joining.get(user)?.catch(() => {}); for (const [key, x] of seatsOf(user)) { x.close(); seats.delete(key); }
      users[user] = { box: lock({ access, refresh, until: now() + (Number(r?.expiresIn ?? r?.expires_in) || 2_592_000) * 1000, trade: s.trade }, user), from: {} }; save(); o.broker.attach(user);
      for (let i = 0; i < 80 && !lines.live.ready; i++) await new Promise((ok) => setTimeout(ok, 100)); if (!lines.live.ready) return 'ok'; try { if ((await join(user)) === 0) { forget(user); return 'none'; } } catch (e) { if (dead(e)) { forget(user); return 'fail'; } } return 'ok';
    },
    /** For the page: is there a cTrader link, and must they sign in again? Asking also means someone is looking, so results come quicker. */
    status(user: string): { linked: boolean; again: boolean } { seen.set(user, now() + 20_000); if (seen.size > 5000) seen.clear(); const k = users[user]; return { linked: !!k, again: !!k?.again }; },
    forget, stop() { clearInterval(beat); clearInterval(care); for (const s of seats.values()) s.close(); seats.clear(); lines.live.stop(); lines.demo.stop(); }, get up() { return lines.live.ready; },
  };
}
export type Ctrader = ReturnType<typeof createCtrader>;
