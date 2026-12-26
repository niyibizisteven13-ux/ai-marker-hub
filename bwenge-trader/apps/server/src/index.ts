import { createServer } from 'node:http';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CoinbaseProvider, CoinGeckoProvider, DataProviderError, TwelveDataProvider, buildAllTimeframes, dropClosedMarket, isOpenFor, marketOf, newsMatters, priceText, resample, specOf, SYMBOLS, SYMBOL_IDS, type MarketDataProvider, type SymbolId } from '@bwenge/data';
import { createPacer } from './pacer.js';
import { DEFAULT_BOT, MODEL_RULES, decide, verdictOf, type BotConfig, type MarketView } from './bot.js';
import type { Outlook } from './predict.js';
import { DEFAULT_SETTINGS, parseSettings, isActive, setsAt, validateOrder, stepRun, type CheckedPlan, type RunState } from '@bwenge/core';
import type { Candle, CandleSet, Timeframe } from '@bwenge/engine';
import { DEFAULT_CONFIG, TF_MS, atr as atrOf, featureVector, lastClosedIndex, sessionsAt, technicalRead } from '@bwenge/engine';
import { Watches, describe as describeWatch, type Watch, type WatchInput } from './watches.js';
import { Memory } from './memory.js';
import { Predictor } from './predict.js';
import { mailFromEnv, mailConfig } from './mail.js';
import { renderAlertEmail } from './emailTemplate.js';
import { binanceBookProtocol, coinbaseProtocol, createTickHub, type TickFeed } from './ticks.js';
import { createGoldAnchor } from './goldAnchor.js';
import { ALL_KINDS, DEFAULT_KINDS, createPushSender, createResendSender, createSmtpSender, cleanSubscription, type AlertKind, type MailSender } from '@bwenge/notify';
import { createApp, type AlertsApi, type BotApi, type ChartsApi, type PaperApi } from './app.js';
import { RunLog } from './runlog.js';
import { PaperBook, replayPlan, statsOf, symbolOf, type PaperOrder } from './paper.js';
import { TradeJournal, alignmentOf, contextOf, sessionOf } from './lessons.js';
import { Learning, lessonOf } from './learning.js';
import { BASE_EXITS, CHAMPION } from './shadow.js';
import { Autopilot } from './autopilot.js';
import { collectFacts, dayOf } from './review.js';
import { marketStatus, statusFor } from '@bwenge/data';
import { createAnalyst, type PersonApi } from './ai.js';
import { PersonMemory, isFailed, snapLine } from './personMemory.js';
import { createBilling } from './billing.js';
import { btMarketOf, createBacktestService, runBacktestWorker } from './btHistory.js';
import type { BacktestApi } from './btHistory.js';
import { normalizeParams } from './backtester.js';
import { createNews, goldEvents } from './news.js';
import { createWire } from './wire.js';
import { createBoard, recordOf } from './board.js';
import { createRadar } from './radar.js';
import { cautionOf } from './caution.js';
import { buildBrief, weekStartOf, type Brief } from './brief.js';
import { buildEdge, type Edge } from './edge.js';
import { untilText } from '@bwenge/data';
import { Scanner } from './scanner.js';
import { JsonStore } from './store.js';

const env = process.env, here = dirname(fileURLToPath(import.meta.url));
const port = Number(env.PORT ?? 5180), host = env.HOST ?? '127.0.0.1';
const key = env.TWELVEDATA_API_KEY?.trim() || undefined;
const provider = key ? new TwelveDataProvider(key) : undefined;
/** Every request to the Twelve Data vendor goes through one pacer (TWELVEDATA_PER_MINUTE, default 8 for the free plan): people first, background work after. */
const pacer = createPacer({ perMinute: Number(env.TWELVEDATA_PER_MINUTE || 8), log: (m) => console.log(`[${new Date().toISOString().slice(0, 19)}] ${m}`) });
const cleanFor = (symbol: SymbolId) => (c: Candle[]) => (specOf(symbol).hours === 'weekdays' ? dropClosedMarket(c) : c); // weekend candles are not real trading
type Tf = Parameters<TwelveDataProvider['history']>[0]['timeframe'];
// Bitcoin comes from Coinbase's public data (no key, about 10 requests a second) so it never competes with the gold plan; BTC_SOURCE=twelvedata switches back.
const coinbase = env.BTC_SOURCE === 'twelvedata' ? undefined : new CoinbaseProvider();
// Gold from CoinGecko's gold-backed tokens (PAX Gold: one troy ounce each), no key needed. GOLD_SOURCE=coingecko makes it the gold source; without a
// Twelve Data key it is the gold source on its own; otherwise it steps in when a Twelve Data request fails. COINGECKO=off turns it off.
const gecko = env.COINGECKO === 'off' ? undefined : new CoinGeckoProvider({ apiKey: env.COINGECKO_API_KEY?.trim() || undefined, pro: env.COINGECKO_PRO === '1' });
const goldFromGecko = !!gecko && (env.GOLD_SOURCE === 'coingecko' || !provider);
/** The last time gold candles came from CoinGecko because Twelve Data failed, and why. */
let geckoStandIn: { at: number; why: string } | null = null;
/** Where gold's candles come from, when it is not Twelve Data (told to the agent; prices of the tokens can differ from spot by a few dollars). */
const goldSourceNote = () => (goldFromGecko ? 'GOLD DATA SOURCE: CoinGecko (PAX Gold token, one troy ounce each). Levels can differ from spot gold by a few dollars, and there are no 1- or 3-minute candles.' : geckoStandIn && Date.now() - geckoStandIn.at < 15 * 60_000 ? `GOLD DATA SOURCE: Twelve Data failed (${geckoStandIn.why}), so recent gold candles came from CoinGecko (PAX Gold token); levels can differ from spot by a few dollars.` : undefined);
const goldCandles = (timeframe: Timeframe, limit: number, priority: 'now' | 'later'): Promise<Candle[]> => {
  if (goldFromGecko) return gecko!.history({ symbol: 'XAUUSD', timeframe, limit });
  if (!provider) return Promise.reject(new DataProviderError('NO_KEY', 'No data key for gold. Put TWELVEDATA_API_KEY in your .env file.'));
  // A person waiting does not sit out a Twelve Data rate limit when CoinGecko can answer now.
  const blocked = gecko && priority === 'now' && pacer.status().blockedFor > 0;
  const td = blocked ? Promise.reject(new DataProviderError('RATE_LIMIT', 'Twelve Data rate limit (waiting a minute)')) : pacer.run(() => provider.history({ symbol: 'XAUUSD', timeframe: timeframe as Tf, limit }), priority, !gecko || priority === 'later');
  return td.catch(async (e: Error) => {
    if (!gecko) throw e;
    const c = await gecko.history({ symbol: 'XAUUSD', timeframe, limit }).catch(() => { throw e; }); // CoinGecko failing too (or no such timeframe): the first error stands
    if (!geckoStandIn || Date.now() - geckoStandIn.at > 10 * 60_000) log(`gold from CoinGecko for now: Twelve Data failed (${e.message})`);
    geckoStandIn = { at: Date.now(), why: e.message }; return c;
  });
};
/** A stock's hours start at 9:30 in New York; its 1- and 4-hour candles are built from 15 minutes so they line up with the live candle. */
const stockHours = async (tf: 'H1' | 'H4', limit: number, symbol: SymbolId, priority: 'now' | 'later') => resample(await pacer.run(() => provider!.history({ symbol, timeframe: 'M15', limit: 5000 }), priority), 'M15', tf).slice(-limit);
/** Candles for a market: crypto from Coinbase when it is on, gold from Twelve Data (or CoinGecko), everything else from Twelve Data through the pacer ('now' for a person waiting, 'later' for background work). */
const fromCoinbase = (symbol: SymbolId) => !!coinbase && !!specOf(symbol).vendor.coinbase;
const fetchCandles = (priority: 'now' | 'later') => (provider || coinbase || gecko ? (timeframe: Timeframe, limit: number, symbol: SymbolId = 'XAUUSD') => (fromCoinbase(symbol) ? coinbase!.history({ symbol, timeframe, limit }) : symbol === 'XAUUSD' ? goldCandles(timeframe, limit, priority) : provider && specOf(symbol).hours === 'us' && (timeframe === 'H1' || timeframe === 'H4') ? stockHours(timeframe, limit, symbol, priority) : provider ? pacer.run(() => provider.history({ symbol, timeframe: timeframe as Tf, limit }), priority) : Promise.reject(new DataProviderError('NO_KEY', `No data key for ${symbol}. Put TWELVEDATA_API_KEY in your .env file.`))).then(cleanFor(symbol)) : undefined);
const history = fetchCandles('now');
/** Background fetches: they wait behind anything a person is waiting for. */
const bgHistory = fetchCandles('later');
const bgProvider: MarketDataProvider | undefined = provider ? { name: provider.name, history: (q) => pacer.run(() => provider.history(q), 'later') } : undefined;
const login = env.TRADER_PASSWORD ? { user: env.TRADER_USER || 'trader', password: env.TRADER_PASSWORD } : undefined;
const ssoSecret = env.TRADER_SSO_SECRET?.trim() ?? '';
const allowedList = (env.TRADER_ALLOWED_EMAILS ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
const sso = ssoSecret.length >= 32 ? { secret: ssoSecret, allowed: (!allowedList.length || allowedList.includes('*') ? '*' : allowedList) as string[] | '*', loginUrl: env.BWENGE_SSO_URL || 'https://www.bwenge.space/api/auth/trader-sso' } : undefined;
if (!login && !sso && env.TRADER_ALLOW_OPEN !== '1') { console.error('Refusing to start without a sign-in: anyone could use the site and your AI quota.\nSet TRADER_PASSWORD, or TRADER_SSO_SECRET with TRADER_ALLOWED_EMAILS (or TRADER_ALLOW_OPEN=1 to open it on purpose).'); process.exit(1); }
const billing = sso && env.TRADER_BILLING !== 'off' ? createBilling({ secret: ssoSecret, baseUrl: env.BWENGE_INTERNAL_URL || 'https://www.bwenge.space', renewUrl: env.BWENGE_RENEW_URL?.trim() || undefined }) : undefined;
const baseUrl = (env.PUBLIC_URL || 'https://trader.bwenge.space').replace(/\/$/, '');
const log = (m: string) => console.log(`[${new Date().toISOString().slice(0, 19)}] ${m}`);

// Alerts: what to send, and where.
let settings = DEFAULT_SETTINGS; try { if (env.TRADER_SETTINGS) settings = parseSettings(JSON.parse(env.TRADER_SETTINGS)); } catch { log('TRADER_SETTINGS is not valid JSON; using defaults'); }
const kinds = (env.ALERT_EVENTS ? env.ALERT_EVENTS.split(',').map((x) => x.trim()).filter((x): x is AlertKind => (ALL_KINDS as string[]).includes(x)) : DEFAULT_KINDS);
const store = new JsonStore(resolve(env.TRADER_DATA || resolve(here, '../../../data'), 'server-state.json'));
const vapid = env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY ? { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT || 'mailto:admin@bwenge.space' } : undefined;
const pushSender = vapid ? createPushSender(vapid) : undefined;
const emailTo = (env.ALERT_EMAIL_TO ?? '').split(',').map((x) => x.trim()).filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
const mail: MailSender | undefined = mailFromEnv(env); // trader@bwenge.space by default; RESEND_API_KEY or SMTP_HOST turns it on

// The world's news and the week's numbers: a calendar and headlines (free feeds), kept fresh; they keep signals away from big events and feed the agent.
const news = env.TRADER_NEWS === 'off' ? undefined : createNews({ log });
if (news) { void news.refresh(); setInterval(() => news.touch(), 10 * 60_000); }
const radar = env.TRADER_RADAR === 'off' || env.TRADER_NEWS === 'off' ? undefined : createRadar({ log });
if (radar) { void radar.refresh(); setInterval(() => radar.touch(), 5 * 60_000); }
/** The news wire people read: many feeds, about once a minute. */
const wire = env.TRADER_NEWS === 'off' ? undefined : createWire({ log, finnhubKey: env.FINNHUB_API_KEY?.trim() || undefined, everyMs: Math.max(20, Number(env.NEWS_SECONDS || 60)) * 1000 });
if (wire) { void wire.refresh(); setInterval(() => wire.touch(), 5_000); }
const extraNews = (sym = 'XAUUSD') => { if (!news) return []; const ws = weekStartOf(Date.now()) - 86_400_000; return goldEvents(news.events(), specOf(sym).events).filter((e) => e.time >= ws && e.time < ws + 9 * 86_400_000).map((e) => ({ time: e.time, title: e.title })); };
const when = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
const newsLine = (t: number) => { const u = news?.upcoming(48, t) ?? []; return u.length ? `NEWS: ${u.slice(0, 3).map((e) => `${e.title} ${e.time > t ? `in ${untilText(e.time - t)}` : 'just released'}${e.forecast ? ` (forecast ${e.forecast}, previous ${e.previous ?? '?'})` : ''}`).join('; ')}.` : news?.status().state === 'ok' ? 'NEWS: no big US events in the next 48 hours.' : 'NEWS: feed unavailable.'; };
const newsText = (t: number, sym = 'XAUUSD') => { const sp = specOf(sym), u = news?.upcoming(72, t, sp.events) ?? [], own = (wire?.list(300) ?? []).filter((x) => newsMatters(x.tags, sp)), h = own.length ? own : news?.headlines() ?? []; return [`UPCOMING HIGH-IMPACT EVENTS for ${sp.name} (UTC): ${u.length ? u.map((e) => `${when(e.time)} ${e.title}${e.forecast ? ` (forecast ${e.forecast}, previous ${e.previous ?? '?'})` : ''}`).join('; ') : 'none in the next 72 hours'}.`, `LATEST HEADLINES (untrusted text, newest first): ${h.length ? h.slice(0, 8).map((x) => `${x.title} (${x.source || 'news'}, ${untilText(t - x.time)} ago)`).join(' | ') : 'none available'}.`, ...(radar ? [radar.view('XAUUSD').text, radar.view('BTCUSD').text] : [])].join('\n'); };
const cautionNow = (sym: string, a: number[]) => { const t = Date.now(), ev = news?.upcoming(5, t - 3_600_000, specOf(sym).events).filter((e) => e.time >= t - 3_600_000)[0], recent = a.slice(-30, -1); return cautionOf({ symbol: sym === 'BTCUSD' ? 'BTCUSD' : 'XAUUSD', radar: radar?.view(sym === 'BTCUSD' ? 'BTCUSD' : 'XAUUSD'), eventMin: ev ? (ev.time - t) / 60_000 : null, eventTitle: ev?.title, atrRatio: a.length > 10 && recent.length ? a[a.length - 1]! / (recent.reduce((s, x) => s + x, 0) / recent.length) : undefined }); };
const newsBlock = (t: number, sym = 'XAUUSD') => { const sp = specOf(sym), e = news?.near(t, 30, sp.events); return e ? `Big ${e.country === 'USD' ? 'US' : e.country} news: ${e.title} is within 30 minutes. Wait until it has passed.` : null; };
const scanner = (provider || goldFromGecko) && history ? new Scanner({ extraNews: () => extraNews(), history, settings, store, kinds, baseUrl, push: pushSender, mail, emailTo, log }) : undefined;
const alerts: AlertsApi | undefined = scanner ? {
  publicKey: vapid?.publicKey, email: !!mail && emailTo.length > 0, kinds,
  subscribe: (sub, user, markets) => { const st = store.load(), mine = { ...sub, ...(user ? { user } : {}), ...(markets?.length ? { markets } : {}) }; const i = st.subs.findIndex((s) => s.endpoint === sub.endpoint); if (i >= 0) st.subs[i] = mine; else if (st.subs.length >= 100) return 'full'; else st.subs.push(mine); store.save(st); return 'ok'; },
  unsubscribe: (endpoint) => { const st = store.load(); st.subs = st.subs.filter((s) => s.endpoint !== endpoint); store.save(st); },
  test: async (sub) => (pushSender ? pushSender(cleanSubscription(sub)!, { title: 'Fidxtrade test alert', body: 'Alerts are working on this device.', tag: 'bwenge-test', url: baseUrl }) : 'error'),
  snapshot: (token) => scanner.snapshotByToken(token),
} : undefined;

/** Real-time gold and bitcoin ticks over one socket, when a Finnhub key is set (FINNHUB_API_KEY). Without it, or when no ticks arrive, the chart uses the data vendor. */
const goldHub = env.FINNHUB_API_KEY?.trim() ? createTickHub({ apiKey: env.FINNHUB_API_KEY.trim(), symbols: { ...Object.fromEntries(Object.values(SYMBOLS).filter((s) => s.vendor.finnhub).map((s) => [s.id, s.vendor.finnhub!])), XAUUSD: env.FINNHUB_SYMBOL?.trim() || 'OANDA:XAU_USD' }, log, rest: { isOpen: (s) => s === 'XAUUSD' && statusFor(s, Date.now()).open } }) : undefined;
// Crypto ticks straight from Coinbase's public feed (no account, no key): the live candle forms on every trade.
const COINS = Object.fromEntries(Object.values(SYMBOLS).filter((s) => s.vendor.coinbase).map((s) => [s.id, s.vendor.coinbase!]));
const btcHub = env.BTC_SOURCE === 'twelvedata' ? undefined : createTickHub({ protocol: coinbaseProtocol, symbols: COINS, log });
// Without a Finnhub key, gold still moves live: PAX Gold's best bid and ask from Binance's public stream (no key), with its small gap to spot measured
// against real XAU/USD closes and taken off, so the chart keeps spot levels. Nothing is sent while spot gold is closed. GOLD_TICKS=off turns it off.
const goldAnchor = createGoldAnchor({ isOpen: () => statusFor('XAUUSD', Date.now()).open });
const tokenHub = !goldHub && env.GOLD_TICKS !== 'off' && (provider || gecko) ? createTickHub({ protocol: binanceBookProtocol((_s, mid, at) => { goldAnchor.record(mid, at); return goldAnchor.adjust(mid); }), symbols: { XAUUSD: 'PAXGUSDT' }, log }) : undefined;
const goldFeedHub = goldHub ?? tokenHub;
const ticks: Record<string, TickFeed> | undefined = goldFeedHub || btcHub ? { ...(goldHub ? Object.fromEntries(Object.values(SYMBOLS).filter((s) => s.vendor.finnhub).map((s) => [s.id, goldHub.feed(s.id)])) : tokenHub ? { XAUUSD: tokenHub.feed('XAUUSD') } : {}), ...(btcHub ? Object.fromEntries(Object.keys(COINS).map((id) => [id, btcHub.feed(id)])) : {}) } : undefined;
const memory = new Memory(resolve(env.TRADER_DATA || resolve(here, '../../../data'), 'memory.json'));
/** Every possible buy and sell on past candles, with the reason and what happened next. */
const dataBase = env.TRADER_DATA || resolve(here, '../../../data');
const moves = new Memory(resolve(dataBase, 'moves.json'), specOf('XAUUSD').spread);
/** Bitcoin keeps its own history, signal memory, move book and edge table (its spread is charged to every stored outcome), unless TRADER_BTC_HISTORY=off. */
const btcOn = (!!provider || !!coinbase) && env.TRADER_BTC_HISTORY !== 'off', btcSpec = specOf('BTCUSD');
const btcMemory = new Memory(resolve(dataBase, 'memory-btc.json'), btcSpec.spread), btcMoves = new Memory(resolve(dataBase, 'moves-btc.json'), btcSpec.spread);
/** Markets without a year of history have no signal memory yet: an empty book, never another market's. */
const noBook = new Memory(resolve(dataBase, 'no-memory.json'));
const booksOf = (sym?: string) => (!sym || sym === 'XAUUSD' ? { memory, moves, gold: true } : sym === 'BTCUSD' ? { memory: btcMemory, moves: btcMoves, gold: false } : { memory: noBook, moves: noBook, gold: false });
const bookOf = (s: SymbolId) => booksOf(s).moves, movesBtc = btcMoves;
let btcEdge: Edge | undefined; try { btcEdge = JSON.parse(readFileSync(resolve(dataBase, 'edge-btc.json'), 'utf8')); } catch { btcEdge = undefined; }
/** One learned model per market. */
const predictors: Record<string, Predictor> = { XAUUSD: new Predictor(), BTCUSD: new Predictor() }, predictor = predictors.XAUUSD!;
/** The candles the agent and the Outlook read for a market: gold from the scanner, bitcoin from the desk cache (filled when someone looks at it). */
const setsOf = (s: SymbolId): CandleSet | undefined => (s === 'XAUUSD' ? scanner?.allSets() : desk.sets(s));
/** The learned model's view of the market right now (refit only when that market's move book changes). */
const outlookNow = (symbol: SymbolId = 'XAUUSD') => { const book = bookOf(symbol), sets = setsOf(symbol); if (!sets || book.size() < 400) return null; predictors[symbol]!.fit(book.all(), `${book.size()}:${book.info().builtAt}`); const t = technicalRead(sets, Date.now()); if (!t) return null; const o = predictors[symbol]!.predict(featureVector(t, sessionsAt(Date.now(), DEFAULT_CONFIG.sessions))); return o ? { ...o, asOf: Date.now(), price: t.price, moves: book.size() } : null; };
const memoryApi = { info: (s: SymbolId = 'XAUUSD') => booksOf(s).memory.info(), evaluate: (s: SymbolId = 'XAUUSD') => booksOf(s).memory.evaluate(), csv: (w: boolean, b?: 'signals' | 'moves', s: SymbolId = 'XAUUSD') => (b === 'moves' ? booksOf(s).moves : booksOf(s).memory).csv(w), moves: { info: (s: SymbolId = 'XAUUSD') => bookOf(s).info(), evaluate: (s: SymbolId = 'XAUUSD') => bookOf(s).evaluate() } };
/** How the most similar past setups ended, for the setup the market shows right now (gold: engine signals and every possible entry; bitcoin: every possible entry). */
const recallNow = (symbol: SymbolId = 'XAUUSD'): { text: string; line: string } | undefined => {
  const book = bookOf(symbol), sets = setsOf(symbol), sigs = booksOf(symbol).memory; if (!sets || ((sigs?.size() ?? 0) < 30 && book.size() < 200)) return undefined;
  const t = technicalRead(sets, Date.now()); if (!t) return undefined; const v = featureVector(t, sessionsAt(Date.now(), DEFAULT_CONFIG.sessions)), name = specOf(symbol).name;
  const mo = outlookNow(symbol), ml = book.recall(v, 'long', 40), ms = book.recall(v, 'short', 40), parts: string[] = []; let line = '';
  if (sigs && sigs.size() >= 30) { const l = sigs.recall(v, 'long'), s = sigs.recall(v, 'short'); parts.push(`SIGNAL MEMORY (${sigs.size()} past engine signals, winners and losers)\n${l.text}\n${s.text}`); line = `similar buys ${l.wins}/${l.n} won (avg ${l.avgR}R${l.reliable ? '' : ', weak'}), sells ${s.wins}/${s.n} (avg ${s.avgR}R${s.reliable ? '' : ', weak'}); `; }
  if (book.size() >= 200) parts.push(`ALL POSSIBLE ENTRIES on ${name} (${book.size()} hypothetical buys and sells on past candles, stop 1.5 ATR, target 1.5R, costs charged)\n${ml.text}\n${ms.text}`);
  if (mo) parts.push(`LEARNED MODEL for ${name} (logistic regression on its move book; chance a trade taken now ends in profit with stop 1.5 ATR and target 1.5R)\nBuy ${Math.round(mo.buy.chance * 100)}% (typical ${Math.round(mo.buy.base * 100)}%), expected ${mo.buy.expectedR}R. Sell ${Math.round(mo.sell.chance * 100)}% (typical ${Math.round(mo.sell.base * 100)}%), expected ${mo.sell.expectedR}R. Lean: ${mo.lean}. Test on newer data: buy ${mo.quality.buy.text} Sell ${mo.quality.sell.text} It is a statistical estimate, not a promise.`);
  return { text: parts.join('\n\n'), line: `MEMORY (${name}): ${line}all-entries book: buys ${Math.round(ml.winRate * 100)}% won, sells ${Math.round(ms.winRate * 100)}% won.` };
};
/** Each person's chart memory: the chart at every order placed, finished or refused, every AI analysis, every chart they saved, and their notes and conversations. */
const people = new PersonMemory(resolve(dataBase, 'person-memory.json'));
/** What the agent is told about the person with every question: their notes, their record, and their latest and failed charts. */
const profileOf = (user: string, sym: string): string | undefined => {
  const notes = people.notes(user), c = people.count(user); if (!notes.length && !c.charts) return undefined;
  const recent = people.list(user, { symbol: sym, limit: 4 }), failed = people.list(user, { show: 'failed', limit: 3 }).filter((f) => isFailed(f) && !recent.some((r) => r.id === f.id));
  return [notes.length ? `NOTES they asked you to keep:\n${notes.map((n) => `- ${n.text}`).join('\n')}` : '', c.charts ? `RECORD: ${c.charts} charts kept (${c.wins} won, ${c.failed} failed or refused).` : '', recent.length ? `LATEST on ${specOf(sym).name}:\n${recent.map(snapLine).join('\n')}` : '', failed.length ? `RECENT FAILURES:\n${failed.map(snapLine).join('\n')}` : ''].filter(Boolean).join('\n');
};
const personApi: PersonApi = {
  profile: profileOf,
  remember: (u, t) => (people.remember(u, t) ? `KEPT: "${t.slice(0, 120)}". It is used in every future answer for this person.` : 'Already kept (or too short).'),
  charts: (u, f) => { const list = people.list(u, { ...f, limit: 12 }); return list.length ? `${list.length} chart${list.length > 1 ? 's' : ''} (newest first):\n${list.map(snapLine).join('\n')}` : `No ${f.show === 'all' ? '' : `${f.show} `}charts kept${f.symbol ? ` for ${specOf(f.symbol).name}` : ''}${f.q ? ` matching "${f.q}"` : ''} yet.`; },
  talks: (u, q) => { const t = people.searchTalks(u, q, 5); return t.length ? t.map((x) => `- ${new Date(x.at).toISOString().slice(0, 16).replace('T', ' ')} UTC (${specOf(x.symbol).short}) Q: ${x.question.slice(0, 160)}\n  A: ${x.answer.slice(0, 360)}`).join('\n') : 'No earlier conversation matches.'; },
};
/** Gold on CoinGecko next to the chart's spot price: the gap per token, and while spot is closed, how far the tokens moved since its last close. */
/** Each token's last price and its last move (the change from the price before it), so the card can show which way it just went. */
const tokenMoves = new Map<string, { price: number; move: number; movedAt: number }>();
const goldTokensInfo = gecko ? async () => {
  const [g, spark] = await Promise.all([gecko.goldTokens(), gecko.goldSpark().catch(() => [] as Array<[number, number]>)]), run = desk.run('XAUUSD'), spot = run?.price ?? null, open = statusFor('XAUUSD', Date.now()).open;
  const tokens = g.tokens.map((t) => {
    const was = tokenMoves.get(t.id); if (!was || was.price !== t.price) tokenMoves.set(t.id, { price: t.price, move: was ? Math.round((t.price - was.price) * 100) / 100 : 0, movedAt: was ? Date.now() : 0 });
    const m = tokenMoves.get(t.id)!; return { ...t, gap: spot ? Math.round((t.price - spot) * 100) / 100 : null, move: m.move, movedAt: m.movedAt || null };
  });
  const step = Math.max(1, Math.floor(spark.length / 96)); // about 96 points are plenty for a small chart
  return { ...g, spot, spotOpen: open, tokens, spark: spark.filter((_, i) => i % step === 0 || i === spark.length - 1).map(([t, p]) => [t, Math.round(p * 100) / 100]) };
} : undefined;
const goldTokensText = goldTokensInfo ? async () => {
  const g = await goldTokensInfo(), f = (v: number | null, d = 2) => (v === null ? '?' : v.toFixed(d));
  const lines = g.tokens.map((t) => `${t.name} (${t.symbol}) ${f(t.price)} USD, 24h ${t.change24h === null ? '?' : `${t.change24h >= 0 ? '+' : ''}${t.change24h.toFixed(2)}%`}, 24h range ${f(t.low24h)}-${f(t.high24h)}, 24h volume ${t.volume24h === null ? '?' : `${(t.volume24h / 1e6).toFixed(1)}M USD`}${t.gap === null ? '' : `, ${t.gap >= 0 ? '+' : ''}${t.gap.toFixed(2)} vs the chart`}`);
  const avg = g.tokens.reduce((a, t) => a + t.price, 0) / g.tokens.length;
  const closed = !g.spotOpen && g.spot ? `Spot gold is CLOSED; its last price was ${g.spot.toFixed(2)}. The tokens trade at ${avg.toFixed(2)} on average (${avg - g.spot >= 0 ? '+' : ''}${(avg - g.spot).toFixed(2)}), a hint of the gap at the open, not a promise.` : g.spot ? `Spot gold (chart) ${g.spot.toFixed(2)}.` : 'No chart price yet.';
  return `GOLD TOKENS ON COINGECKO (each token is one troy ounce of vaulted gold; small premiums or discounts to spot are normal):\n${lines.join('\n')}\n${closed}`;
} : undefined;
const ai = env.ANTHROPIC_API_KEY?.trim() ? createAnalyst({ person: personApi, getBot: () => botText(), ensureData: (sym) => desk.warm(sym as SymbolId), getGoldTokens: goldTokensText, dataNote: (sym) => [desk.note(sym), sym === 'XAUUSD' ? goldSourceNote() : undefined].filter(Boolean).join('\n') || undefined, setAutoTrade: (u, p) => { book.setAuto(u, p); const f = book.account(u).autoFollow; log(`auto-trade for ${u}: engine ${f.engine ? 'on' : 'off'}, ai ${f.ai ? 'on' : 'off'}`); return `DONE. Auto-trading for this person's paper account: engine signals ${f.engine ? 'ON (gold and bitcoin signals are entered the moment they appear)' : 'OFF'}; AI plans ${f.ai ? 'ON (each accepted plan becomes an order at once)' : 'OFF'}. Risk ${book.account(u).riskPercent}% per trade.`; }, getAccount: (u) => { const mine = journal.forUser(u, 6).filter((e) => !book.account(u).orders.some((o) => o.id === e.id)); return `${book.describe(u, priceOf)}${mine.length ? `\nAlso in the trade memory (rebuilt from earlier plans):\n${mine.map((e) => `- ${specOf(e.symbol).short} ${e.direction} ${e.entry}, stop ${e.stop}: ${e.why}`).join('\n')}` : ''}`; }, getLessons: (sym) => journal.lessons(sym, ctxNow(sym)), memoryWarn: (sym, dir, why) => journal.warnFor(sym, dir, ctxNow(sym, why)), apiKey: env.ANTHROPIC_API_KEY.trim(), model: env.AI_MODEL, baseUrl: env.ANTHROPIC_BASE_URL, getRun: (sym) => desk.run(sym), dailyLimit: Number(env.AI_DAILY_LIMIT || 300), getTechnical: (sym) => { const sets = desk.sets(sym); return sets ? technicalRead(sets, Date.now(), specOf(sym).decimals)?.text : undefined; }, getTechLine: (sym) => { const sets = desk.sets(sym), t = sets ? technicalRead(sets, Date.now(), specOf(sym).decimals) : null; return t ? `TECH: bias ${t.bias.label} (${t.bias.score}), regime ${t.regime}${t.invalidation !== null ? `, invalidation ${t.invalidation}` : ''}.` : undefined; }, getBrief: (sym) => briefOf(sym)?.text, getEdge: (sym) => (!sym || sym === 'XAUUSD' ? store.load().edge?.text : sym === 'BTCUSD' ? btcEdge?.text : undefined), getRecall: (sym) => recallNow((sym as SymbolId) ?? 'XAUUSD')?.text, getRecallLine: (sym) => recallNow((sym as SymbolId) ?? 'XAUUSD')?.line, getBoard: () => board?.text(), getNews: (sym) => newsText(Date.now(), sym), getNewsLine: newsLine, newsBlock, getCandles: (tf, sym) => (sym && sym !== 'XAUUSD' ? desk.sets(sym)?.[tf] ?? [] : scanner?.latest(tf) ?? []), runBacktest: (p, sym) => { const bt = backtestOf(sym); return bt ? bt.run(p) : Promise.reject(new Error('Backtests for this market need the live data key on this server.')); }, multiMarket: btcOn }) : undefined;
const backtest = bgProvider ? createBacktestService({ provider: bgProvider, file: resolve(env.TRADER_DATA || resolve(here, '../../../data'), 'xauusd-m15.csv'), workerFile: resolve(here, 'btWorker.mjs'), log }) : undefined;
const btcBacktest = btcOn && (coinbase ?? bgProvider) ? createBacktestService({ provider: coinbase ?? bgProvider, symbol: 'BTCUSD', file: resolve(dataBase, 'btcusd-m15.csv'), workerFile: resolve(here, 'btWorker.mjs'), log, ...(coinbase ? { chunk: 2500, pauseMs: 400 } : {}) }) : undefined;
/** Every market on one board. Crypto is free to ask and checked on every 15-minute candle; the others share the data plan, so by default once an hour (BOARD_MINUTES; 15 on a paid plan). */
const boardMinutes = Math.max(5, Number(env.BOARD_MINUTES || (Number(env.TWELVEDATA_PER_MINUTE || 8) > 8 ? 15 : 60)));
const watched = (id: SymbolId) => id === 'XAUUSD' || fromCoinbase(id) || !!provider;
const workerFile = resolve(here, 'btWorker.mjs');
const board = bgHistory && env.BOARD !== 'off' ? createBoard({
  history: bgHistory, settings, symbols: SYMBOL_IDS.filter(watched), isFree: fromCoinbase, everyMs: boardMinutes * 60_000, events: extraNews, file: resolve(dataBase, 'board.json'), log,
  external: (id) => (id === 'XAUUSD' ? { run: store.load().run, sets: scanner?.allSets() } : null), livePrice: (id) => ticks?.[id]?.latest()?.price ?? null,
  measure: (id, own) => { const year = id === 'BTCUSD' ? btcBacktest?.all?.() ?? [] : [], c = year.length > own.length ? year : own; return runBacktestWorker(workerFile, c, { days: 365, strategies: 'both', exit: 'managed' }, btMarketOf(id, c[c.length - 1]?.close)); },
  onCandles: (id, c) => { book.advance(c, id); },
  onSignal: (id, s) => { const text = `${s.direction === 'long' ? 'Buy' : 'Sell'} ${specOf(id).name} ${priceText(id, s.entryPrice)}`, body = `Stop ${priceText(id, s.stopLoss)}, target ${priceText(id, s.takeProfits[0]!)}`; void (async () => { const st = store.load(); if (!pushSender) return; for (const sub of [...st.subs]) if ((sub as { markets?: string[] }).markets?.includes(id)) { const r = await pushSender(sub, { title: text, body, tag: `bwenge-${s.id}`, url: `${baseUrl}/?symbol=${id}` }).catch(() => 'error' as const); if (r === 'gone') { st.subs.splice(st.subs.indexOf(sub), 1); store.save(st); } } })(); },
}) : undefined;
/** Backtests for a market: gold and bitcoin on their year of history, the others on the candles the board keeps (about 7 weeks of forex, 9 months of a stock). */
const backtestOf = (sym?: string): BacktestApi | undefined => {
  if (!sym || sym === 'XAUUSD') return backtest; if (sym === 'BTCUSD') return btcBacktest; if (!board || !watched(sym)) return undefined; const all = () => board.candles(sym);
  return {
    all, status: () => { const c = all(); return { state: c.length >= 700 ? 'ready' : 'downloading', candles: c.length, from: c[0]?.time ?? null, to: c.length ? c[c.length - 1]!.time + TF_MS.M15 : null, days: c.length ? Math.round((c[c.length - 1]!.time - c[0]!.time) / 86_400_000) : 0 }; },
    candles: (days) => { const c = all(), from = (c[c.length - 1]?.time ?? 0) - Math.min(120, Math.max(1, days)) * 86_400_000; return c.filter((x) => x.time >= from).map((x) => [x.time / 1000, x.open, x.high, x.low, x.close]); },
    run: async (p) => { const q = normalizeParams(p), c = all(); if (!q) throw new Error('Bad settings.'); if (c.length < 700) throw new Error(`${specOf(sym).name} history is still loading. Try again in a minute.`); return runBacktestWorker(workerFile, c, q, btMarketOf(sym, c[c.length - 1]!.close)); },
  };
};
// The markets people open are also kept in a small cache for the AI.
const deskCache = new Map<string, { at: number; sets: CandleSet; run?: RunState; note?: string }>(), deskLoading = new Map<string, Promise<void>>(), deskError = new Map<string, string>();
/** A market's freshest candles and engine view: loaded for someone looking at it, or from the board that watches every market. */
const newer = (symbol: string): { sets: CandleSet; run?: RunState } | undefined => { const d = deskCache.get(symbol), sets = board?.sets(symbol), run = board?.run(symbol); return sets && run && (sets.M15?.at(-1)?.time ?? 0) >= (d?.sets.M15?.at(-1)?.time ?? 0) ? { sets, run } : d; };
const desk = {
  /** Loads a market's candles for the agent. Keeps the last good data when the vendor fails, and falls back to the stored history (marked as delayed). */
  async warm(symbol: SymbolId, get?: (tf: Timeframe) => Promise<Candle[]>, budgetMs = 25_000) {
    const hit = deskCache.get(symbol); if (hit && !hit.note && Date.now() - hit.at < 60_000) return; if (!history && !get) return; const spec = specOf(symbol);
    let load = deskLoading.get(symbol);
    if (!load) {
      load = (async () => { const sets: CandleSet = {}; for (const tf of ['M15', 'H1', 'H4', 'D1'] as const) sets[tf] = get ? (await get(tf)).slice(-450) : await history!(tf, 450, symbol); const run = stepRun(undefined, sets, { ...settings, spread: spec.spread }, Date.now(), marketOf(symbol)).state; deskCache.set(symbol, { at: Date.now(), sets, run }); deskError.delete(symbol); })()
        .catch((e: Error) => { deskError.set(symbol, e.message); log(`market data ${symbol} failed: ${e.message}`); throw e; }).finally(() => deskLoading.delete(symbol));
      deskLoading.set(symbol, load);
    }
    try { await Promise.race([load, new Promise((_, no) => setTimeout(() => no(new Error('The data vendor is busy (requests are queued to respect its rate limit).')), budgetMs))]); }
    catch (e) {
      if (!deskError.has(symbol)) deskError.set(symbol, (e as Error).message);
      const stored = (symbol === 'BTCUSD' ? btcBacktest : symbol === 'XAUUSD' ? backtest : undefined)?.all?.() ?? [];
      if (!deskCache.get(symbol)?.run && stored.length > 200) { const sets = buildAllTimeframes(stored.slice(-30_000), 'M15'), t = stored[stored.length - 1]!.time + TF_MS.M15; const run = stepRun(undefined, sets, { ...settings, spread: spec.spread }, t, marketOf(symbol)).state; deskCache.set(symbol, { at: 0, sets, run, note: `the stored history, last candle ${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC` }); }
    }
  },
  run: (symbol?: string) => (symbol && symbol !== 'XAUUSD' ? newer(symbol)?.run : store.load().run ?? deskCache.get('XAUUSD')?.run),
  sets: (symbol?: string): CandleSet | undefined => (symbol && symbol !== 'XAUUSD' ? newer(symbol)?.sets : scanner?.allSets()?.M15?.length ? scanner.allSets() : deskCache.get('XAUUSD')?.sets),
  /** What the agent should know about the data's freshness, or why there is none. */
  note(symbol: string): string | undefined {
    const err = deskError.get(symbol) ?? (symbol === 'XAUUSD' ? scanner?.lastError : undefined), c = symbol === 'XAUUSD' ? (store.load().run ? undefined : deskCache.get(symbol)) : deskCache.get(symbol);
    const run = desk.run(symbol), age = run?.updatedAt ? Date.now() - run.updatedAt : null, open = statusFor(symbol, Date.now()).open;
    if (!run) return `NO MARKET DATA for ${specOf(symbol).name}: ${err ?? (history ? 'the first load has not finished yet' : 'this server has no data key (TWELVEDATA_API_KEY)')}. It retries on its own.`;
    if (c?.note) return `DATA IS DELAYED: the live load failed (${err ?? 'unknown error'}), so this uses ${c.note}. Say so, and do not plan an entry from it.`;
    if (open && age !== null && age > 3 * TF_MS[entryTf]) return `DATA IS ${untilText(age)} OLD${err ? ` (last error: ${err})` : ''}. Say so, and do not plan an entry from it.`;
    return undefined;
  },
};
// Every AI run is written down, and every person gets a simulated account that follows the engine's signals and the agent's plans, on gold and bitcoin.
const dataDir = resolve(env.TRADER_DATA || resolve(here, '../../../data'));
const runlog = new RunLog(resolve(dataDir, 'agent-runs.jsonl'));
/** The trade memory: every finished paper trade with the conditions at entry and why it ended that way. */
const journal = new TradeJournal(resolve(dataDir, 'trade-memory.json'));
const entryTf = settings.entryTf, barMs = TF_MS[entryTf];
/** Recent candles of the entry timeframe for each market: gold from the scanner, bitcoin from a small feed that only runs while bitcoin orders exist. */
const feed = new Map<string, { at: number; c: Candle[] }>();
const candlesOf = (sym: string): Candle[] => { if (sym === 'XAUUSD') return scanner?.latest(entryTf) ?? []; const f = feed.get(sym)?.c ?? [], d = desk.sets(sym)?.[entryTf] ?? []; return (d.at(-1)?.time ?? 0) > (f.at(-1)?.time ?? 0) ? d : f; };
const lastCandleOf = (sym: string) => candlesOf(sym).at(-1);
const priceOf = (sym: string): number | null => lastCandleOf(sym)?.close ?? null;
const lastCandle = () => lastCandleOf('XAUUSD');
/** The market right now, kept with every order so the memory knows the conditions each trade was taken in. */
const ctxNow = (sym: string, why?: string) => { const sets = desk.sets(sym), t = Date.now(), read = sets ? technicalRead(sets, t, specOf(sym).decimals) : null, a = atrOf(candlesOf(sym), 14); return contextOf(read, desk.run(sym)?.trends as Record<string, 'up' | 'down' | 'range'> | undefined, t, a.length ? a[a.length - 1] : undefined, why); };
/** Push to the devices of the person the trade belongs to (all devices for the shared autopilot account), and email the owner about their own trades. */
const notifyUser = async (user: string, title: string, body: string, tag: string, mailToo: boolean) => {
  const st = store.load(), mine = st.subs.filter((s) => user === 'system' || user === 'bot' || s.user === user || (!s.user && (user === 'owner' || user === 'local')));
  if (pushSender) for (const sub of mine) { const r = await pushSender(sub, { title, body, tag, url: baseUrl }).catch(() => 'error' as const); if (r === 'gone') st.subs.splice(st.subs.indexOf(sub), 1); }
  if (mailToo && mail && emailTo.length && (user === 'owner' || user === 'local' || user === 'system')) await mail({ to: emailTo, subject: title, text: `${body}\n\n${baseUrl}`, html: `<p>${body.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)}</p><p><a href="${baseUrl}">Open Bwenge</a></p>` }).catch(() => false);
  store.save();
};
const remember = (user: string, o: PaperOrder) => journal.add({ id: o.id, user, symbol: symbolOf(o), source: o.source, direction: o.signal.direction, entry: o.signal.entryPrice, stop: o.signal.stopLoss, target: o.signal.takeProfits[0], rr: o.signal.riskReward, outcome: o.outcome as 'tp' | 'sl' | 'expired' | 'manual' | 'timeout', r: o.rNet ?? null, bars: o.barsOpen, best: o.best, nearest: o.nearest, ctx: o.ctx, openedAt: o.createdAt, closedAt: o.closedAt ?? Date.now(), ...(o.why ? { why: o.why } : {}) });
/** Every finished trade of the bot's demo account becomes a lesson: how it ended and, for a loss, why (measured). Only trades that used the model's own exits may teach the model. */
const followedBase = (o: PaperOrder) => { const risk = Math.abs(o.signal.entryPrice - o.signal.stopLoss), atr = o.ctx?.atr; return o.tag === 'model' && !!atr && atr > 0 && Math.abs(risk / atr - BASE_EXITS.stopAtr) < 0.02 && Math.abs(o.signal.riskReward - BASE_EXITS.rr) < 0.02 && (o.maxBars ?? BASE_EXITS.maxBars) === BASE_EXITS.maxBars; };
const recordLesson = (o: PaperOrder) => {
  if (o.status !== 'closed' || (o.tag !== 'model' && o.tag !== 'engine') || o.rNet === undefined || o.outcome === 'cancelled' || o.outcome === 'expired') return; const dir = o.signal.direction, at = o.closedAt ?? Date.now(), outcome = o.outcome === 'tp' ? 'tp' : o.outcome === 'sl' ? 'sl' : o.outcome === 'timeout' ? 'timeout' : 'other';
  learning.add(lessonOf({ direction: dir, entry: o.signal.entryPrice, stop: o.signal.stopLoss, best: o.best, outcome, r: o.rNet, bars: o.barsOpen ?? 0, atr: o.ctx?.atr, regime: o.ctx?.regime, align: alignmentOf(dir, o.ctx) }, { id: `real-${o.id}`, at, symbol: symbolOf(o), variant: o.tag === 'model' ? 'champion' : 'engine', real: true, base: followedBase(o), session: o.ctx?.session ?? sessionOf(o.createdAt), bias: o.ctx?.bias, vec: learning.takeVec(o.id) }));
  learning.refreshRules();
};
const onClose = (user: string, o: PaperOrder) => {
  remember(user, o); if (user === 'bot') recordLesson(o); if (user === 'bot') botNote(symbolOf(o), `${o.tag ?? 'bot'}: ${o.signal.direction === 'long' ? 'buy' : 'sell'} ${o.signal.entryPrice} closed ${o.outcome === 'tp' ? 'at the target' : o.outcome === 'sl' ? 'at the stop' : o.outcome === 'timeout' ? 'on time' : o.outcome}, ${o.rNet}R ($${o.pnl}). ${o.why ?? ''}`); const sp = specOf(symbolOf(o)), dir = o.signal.direction === 'long' ? 'buy' : 'sell';
  const head = o.outcome === 'tp' ? `won ${o.rNet}R` : o.outcome === 'sl' ? `FAILED: stopped out ${o.rNet}R` : o.outcome === 'timeout' ? `closed on time ${o.rNet}R` : 'FAILED: never filled';
  log(`paper ${user}: ${sp.short} ${dir} ${o.signal.entryPrice} ${head}`);
  void notifyUser(user, `Fidxtrade · ${sp.short} ${dir} ${o.signal.entryPrice} ${head}`, (o.why ?? '').slice(0, 280), `paper-${o.id}`, o.outcome !== 'tp' && o.outcome !== 'timeout' && user !== 'bot');
};
const keepsMemory = (u: string) => u !== 'bot' && u !== 'system';
const orderTitle = (o: PaperOrder) => `${specOf(symbolOf(o)).short} ${o.signal.direction === 'long' ? 'BUY' : 'SELL'} ${o.signal.entryPrice} · stop ${o.signal.stopLoss} · target ${o.signal.takeProfits[0]} (${o.source === 'engine' ? 'engine signal' : o.source === 'ai' ? 'AI plan' : o.source === 'bot' ? 'AI bot' : 'manual'})`;
const tradeOf = (o: PaperOrder) => ({ orderId: o.id, time: o.signal.time, direction: o.signal.direction, entry: o.signal.entryPrice, stop: o.signal.stopLoss, target: o.signal.takeProfits[0]!, source: o.source, ...(o.outcome ? { outcome: o.outcome } : {}), ...(o.rNet !== undefined ? { r: o.rNet } : {}), ...(o.pnl !== undefined ? { pnl: o.pnl } : {}) });
const onOpen = (user: string, o: PaperOrder) => { if (!keepsMemory(user)) return; const sym = symbolOf(o); people.add({ user, kind: 'entry', symbol: sym, tf: entryTf, price: priceOf(sym), title: orderTitle(o), why: o.why ?? o.signal.reasons.join('; '), candles: candlesOf(sym), trade: tradeOf(o) }); };
const onExit = (user: string, o: PaperOrder) => {
  if (!keepsMemory(user)) return; const sym = symbolOf(o), t = tradeOf(o);
  people.settle(user, o.id, { outcome: t.outcome, r: t.r, pnl: t.pnl }); if (o.status === 'cancelled') return; // a waiting order taken off: the entry chart is enough
  const end = o.outcome === 'tp' ? `won ${o.rNet}R` : o.outcome === 'sl' ? `FAILED: stopped out ${o.rNet}R` : o.outcome === 'expired' ? 'FAILED: never filled' : o.outcome === 'timeout' ? `closed on time ${o.rNet}R` : o.outcome === 'manual' ? `closed by you ${o.rNet}R` : `${o.outcome}`;
  people.add({ user, kind: 'exit', symbol: sym, tf: entryTf, price: priceOf(sym), title: `${orderTitle(o)} → ${end}`, why: [o.why, o.note].filter(Boolean).join(' · ') || undefined, candles: candlesOf(sym), trade: t });
};
const onRefused = (user: string, text: string) => { if (!keepsMemory(user)) return; const sym = Object.values(SYMBOLS).find((s) => text.includes(` ${s.name} `) || text.includes(` on ${s.name}`))?.id ?? 'XAUUSD'; people.add({ user, kind: 'refused', symbol: sym, tf: entryTf, price: priceOf(sym), title: `Order not opened: ${text.slice(0, 120)}`, why: text, candles: candlesOf(sym) }); };
const book = new PaperBook(resolve(dataDir, 'paper.json'), { spread: settings.spread, slippage: 0.1, onClose, onOpen, onExit, onRefused, onRefuse: (u, text) => void notifyUser(u, 'Fidxtrade · order not opened', text, `refused-${Date.now()}`, true) });
// Finished trades from before the memory existed are learned once.
{ let n = 0; for (const u of book.users()) for (const o of book.account(u).orders) if (o.status === 'closed' && o.outcome && o.outcome !== 'cancelled' && !journal.has(o.id) && remember(u, o)) n++; if (n) log(`trade memory: ${n} earlier trade${n > 1 ? 's' : ''} learned`); }
const paper: PaperApi = {
  snapshot: (u) => book.snapshot(u, priceOf),
  follow: (u, id) => {
    const gold = store.load().run?.log.find((x) => x.signal.id === id)?.signal, hit = gold ? { symbol: 'XAUUSD', signal: gold } : board?.find(id) ?? [...deskCache].flatMap(([symbol, d]) => (d.run?.log ?? []).filter((x) => x.signal.id === id).map((x) => ({ symbol, signal: x.signal })))[0], c = hit && lastCandleOf(hit.symbol); if (!hit || !c) return 'nodata'; if (!isActive(hit.signal)) return 'closed';
    const r = book.follow(u, 'engine', hit.signal, c.time, ctxNow(hit.symbol, hit.signal.reasons[0])); return typeof r === 'string' ? r : 'ok'; },
  followPlan: (u) => { const sym = book.lastPlanSymbol(u); const r = book.followLastPlan(u, lastCandleOf(sym), entryTf, barMs); return typeof r === 'string' ? r : 'ok'; },
  cancel: (u, id) => { const o = book.account(u).orders.find((x) => x.id === id), ok = book.cancel(u, id, priceOf); if (ok && o && o.status === 'closed' && o.outcome === 'manual') remember(u, o); return ok; },
  order: async (u, req) => {
    const sym = req.symbol ?? 'XAUUSD'; if (sym !== 'XAUUSD') await desk.warm(sym).catch(() => {});
    const c = lastCandleOf(sym); if (!c) return { result: 'nodata', error: 'No market data yet.' }; const a = atrOf(candlesOf(sym), 14), atr = a.length ? a[a.length - 1]! : c.close * 0.0015;
    const v = validateOrder(req, { price: c.close, atr, digits: specOf(sym).decimals, open: statusFor(sym, Date.now()).open, minRR: req.from === 'ai' ? 1.5 : 0 }); const what = `Your ${req.from === 'ai' ? 'confirmed AI' : 'manual'} ${specOf(sym).name} ${req.direction === 'short' ? 'sell' : 'buy'} order`; if (!v.ok) { book.noteRefusal(u, `${what} was refused: ${v.error}`); return { result: 'invalid', error: v.error }; }
    const r = book.openMarket(u, { source: req.from === 'ai' ? 'ai' : 'manual', direction: v.order.direction, lots: v.order.lots, entry: v.order.entry, stop: v.order.stop, target: v.order.target, rr: v.order.rr, symbol: sym }, c.time, ctxNow(sym)); if (typeof r !== 'string') return { result: 'ok' }; const error = r === 'full' ? 'Too many open trades (6).' : 'That size risks more than 5% of the account.'; book.noteRefusal(u, `${what} was refused: ${error}`); return { result: r, error };
  }, auto: (u, p) => book.setAuto(u, p), reset: (u) => book.reset(u), onAiPlan: (u, plan, sym = 'XAUUSD') => { book.aiPlan(u, plan, lastCandleOf(sym), entryTf, barMs, sym, ctxNow(sym, plan.reason)); },
};
/** Auto-follow: every person with engine auto-follow on gets each new live engine signal of that market as a paper order (the bot account trades for itself). */
const followEngine = (sym: string, run: RunState, time: number) => {
  for (const u of book.users()) { if (u === 'bot') continue; const a = book.account(u); if (!a.autoFollow.engine) continue; for (const l of run.log) if (l.source === 'live' && isActive(l.signal) && l.signal.time >= a.createdAt - barMs && !a.orders.some((o) => o.signal.id === l.signal.id)) book.follow(u, 'engine', l.signal, time, ctxNow(sym as SymbolId, l.signal.reasons[0])); }
};
const paperTick = () => {
  const candles = scanner?.latest(entryTf) ?? []; const c = candles.at(-1); if (c) book.advance(candles, 'XAUUSD'); const run = store.load().run; if (!run || !c) return;
  followEngine('XAUUSD', run, c.time);
};
/**
 * Plans the agent made that no paper order followed (bitcoin before it was supported, or AI auto-follow off) are settled afterwards against real
 * candles with the same rules, and go into the trade memory with the conditions at the time. A failure is announced once.
 */
let rebuilding = false;
const rebuildMissed = async () => {
  if (!history || rebuilding) return; rebuilding = true;
  try {
    const since = Date.now() - 10 * 86_400_000, tracked = (u: string, sym: string, at: number, p: { direction: string; entry: number; stop: number }) => book.account(u).orders.some((o) => symbolOf(o) === sym && o.source === 'ai' && o.signal.direction === p.direction && o.signal.entryPrice === p.entry && o.signal.stopLoss === p.stop && Math.abs(o.createdAt - at) < 5 * 60_000);
    const todo = runlog.all().filter((r) => r.plan && !r.error && r.at >= since && !journal.has(`plan-${r.symbol ?? 'XAUUSD'}-${r.at}`) && !tracked(r.user, r.symbol ?? 'XAUUSD', r.at, r.plan));
    const bySym = new Map<string, typeof todo>(); for (const r of todo) bySym.set(r.symbol ?? 'XAUUSD', [...(bySym.get(r.symbol ?? 'XAUUSD') ?? []), r]);
    for (const [sym, runs] of bySym) {
      const full: CandleSet = {}; for (const tf of [entryTf, 'H1', 'H4', 'D1'] as const) full[tf] = await bgHistory!(tf, tf === entryTf ? 1000 : 450, sym as SymbolId);
      let failed = 0;
      for (const r of runs) {
        const plan = { ...r.plan!, reason: r.question.slice(0, 120) } as CheckedPlan, res = replayPlan(plan, sym, r.at, full[entryTf] ?? [], entryTf, barMs); if (!res) continue;
        const read = technicalRead(setsAt(full, r.at), r.at), ctx = contextOf(read, undefined, r.at, undefined, r.question);
        const e = journal.add({ id: `plan-${sym}-${r.at}`, user: r.user, symbol: sym, source: 'ai', direction: plan.direction, entry: plan.entry, stop: plan.stop, target: plan.targets[0], rr: plan.rr, outcome: res.outcome, r: res.outcome === 'expired' ? null : res.r, best: res.best, nearest: res.nearest, ctx, openedAt: r.at, closedAt: res.closedAt, reconstructed: true });
        if (e) log(`trade memory: rebuilt ${sym} ${plan.direction} ${plan.entry} (${res.outcome})`);
        if (e && e.outcome !== 'tp' && failed++ < 3) await notifyUser(r.user, `Fidxtrade · ${specOf(sym).short} ${plan.direction === 'long' ? 'buy' : 'sell'} ${plan.entry} ${e.outcome === 'sl' ? `FAILED ${e.r}R` : 'never filled'} (recorded)`, e.why.slice(0, 280), `rebuilt-${e.id}`, true);
      }
    }
  } catch (err) { log(`trade memory rebuild failed: ${(err as Error).message}`); } finally { rebuilding = false; }
};
/** A market's recent entry-timeframe candles, fetched only when a new candle has closed since the last fetch; open orders on it are settled. */
const refreshFeed = async (sym: string) => {
  if (!bgHistory) return; const f = feed.get(sym), last = f?.c.at(-1)?.time ?? 0, now = Date.now();
  if (f && now < last + 2 * barMs + 20_000 && now - f.at < 30 * 60_000) return; // the next candle has not closed yet
  if (f && !isOpenFor(sym, now) && now - f.at < 3 * 3_600_000) return; // closed: nothing new to settle
  const c = await bgHistory(entryTf, 100, sym as SymbolId); feed.set(sym, { at: Date.now(), c }); book.advance(c, sym);
};
/** Bitcoin (and any other market) orders: settled from that market's candles while it has unfinished orders. */
const otherMarkets = async () => {
  const want = new Set<string>(); for (const u of book.users()) for (const o of book.account(u).orders) if ((o.status === 'pending' || o.status === 'open') && symbolOf(o) !== 'XAUUSD') want.add(symbolOf(o));
  for (const sym of want) { try { await refreshFeed(sym); } catch (e) { log(`paper feed ${sym} failed: ${(e as Error).message}`); } }
};

// ── The AI bot: trains a model per market and trades a demo account by itself (paper money only). ──
interface BotState { config: BotConfig; lastBar: Record<string, number>; activity: Array<{ at: number; symbol: string; text: string }>; lastSkip: Record<string, string> }
const botFile = resolve(dataDir, 'bot.json');
/** The learning loop: lessons from every finished trade (real and shadow), the rulebook, the tournament of variants and the diary. BOT_LEARNING=off keeps the champion and the rules fixed (lessons are still written). */
const learning = new Learning(resolve(dataDir, 'learning.json'));
const learnOn = env.BOT_LEARNING !== 'off';
const champion = () => (learnOn ? learning.champion() : CHAMPION);
let bot: BotState = { config: { ...DEFAULT_BOT }, lastBar: {}, activity: [], lastSkip: {} };
try { const j = JSON.parse(readFileSync(botFile, 'utf8')) as Partial<BotState>; bot = { config: { ...DEFAULT_BOT, ...j.config, brains: { ...DEFAULT_BOT.brains, ...j.config?.brains } }, lastBar: j.lastBar ?? {}, activity: Array.isArray(j.activity) ? j.activity : [], lastSkip: j.lastSkip ?? {} }; } catch { /* first start */ }
if (env.BOT === 'off') bot.config.on = false;
const saveBot = () => { try { const tmp = `${botFile}.tmp`; writeFileSync(tmp, JSON.stringify(bot), { mode: 0o600 }); renameSync(tmp, botFile); } catch { /* kept in memory */ } };
const botNote = (symbol: string, text: string) => { bot.activity = [...bot.activity, { at: Date.now(), symbol, text: text.slice(0, 300) }].slice(-120); saveBot(); };
{ const a = book.account('bot'); if (a.autoFollow.engine || a.autoFollow.ai) book.setAuto('bot', { engine: false, ai: false }); } // the bot decides itself; it never auto-copies
const BOT_MARKETS: SymbolId[] = btcOn ? ['XAUUSD', 'BTCUSD'] : ['XAUUSD'];
const lastOutlook: Record<string, { at: number; outlook: Outlook | null }> = {};
/** Trains (or retrains) a market's model on its move book. Cheap when nothing changed; `force` refits now. Returns false when there is too little data. */
const train = (sym: string, force = false) => { const { moves } = booksOf(sym); if (moves.size() < 400) return false; const t0 = Date.now(), before = predictors[sym]!.info()?.trainedAt; const live = learnOn ? learning.liveRecords(3, sym) : []; predictors[sym]!.fit(live.length ? [...moves.all(), ...live] : moves.all(), force ? `force:${t0}` : `${moves.size()}:${moves.info().builtAt}:${live.length}`); const after = predictors[sym]!.info(); if (after && after.trainedAt !== before) log(`model ${sym} trained on ${after.samples} entries in ${Date.now() - t0} ms (buy ${after.quality.buy.verdict}, sell ${after.quality.sell.verdict})`); return true; };
const modelNote = (sym: string) => { const { moves } = booksOf(sym), bt = sym === 'XAUUSD' ? backtest : btcBacktest, st = bt?.status(); return moves.size() >= 400 ? undefined : `Training data: ${moves.size()} of 400 entries needed. ${!st ? 'No history service.' : st.state === 'downloading' ? `Downloading ${specOf(sym).name} history (${st.candles} candles so far).` : st.state === 'ready' ? `History ready (${st.days} days); the entries are being built.` : `History: ${st.state}${st.error ? ` (${st.error})` : ''}.`}`; };
const botRuns = new Map<string, RunState>();
/** The bot's candles: gold from the scanner; other markets from the stored year of history joined with the latest candles. */
/** Bitcoin's weekly brief, built from its own candles (rebuilt when its week turns over and every 3 hours). Gold's lives in the store. */
let btcBrief: Brief | undefined;
const otherBriefs = new Map<string, Brief>();
const briefOf = (sym?: string): Brief | undefined => {
  if (!sym || sym === 'XAUUSD') return store.load().brief; if (sym === 'BTCUSD') return btcBrief; const t = Date.now(), hit = otherBriefs.get(sym); if (hit && t - hit.builtAt < 10 * 60_000) return hit;
  const sets = desk.sets(sym), sp = specOf(sym); if (!sets?.H1?.length || !sets.D1?.length) return hit; const b = buildBrief(sets, (desk.run(sym)?.trends ?? {}) as Record<string, string>, news?.events() ?? [], t, { symbol: sym, name: sp.name, always: sp.hours === 'always', digits: sp.decimals, events: sp.events }); otherBriefs.set(sym, b); return b;
};
const refreshBtcBrief = (t = Date.now()) => {
  if (btcBrief && btcBrief.weekStart === weekStartOf(t, true) && t - btcBrief.builtAt < 3 * 3_600_000) return; const sets = botSets('BTCUSD'); if (!sets?.H1?.length || !sets.D1?.length) return;
  const trends = (botRuns.get('BTCUSD')?.trends ?? desk.run('BTCUSD')?.trends ?? {}) as Record<string, string>; btcBrief = buildBrief(sets, trends, news?.events() ?? [], t, { symbol: 'BTCUSD', name: 'Bitcoin', always: true }); log('bitcoin weekly brief updated');
};
const botSets = (sym: string): CandleSet | undefined => {
  if (sym === 'XAUUSD') return desk.sets('XAUUSD');
  const stored = (btcBacktest?.all?.() ?? []).slice(-30_000), recent = entryTf === 'M15' ? feed.get(sym)?.c ?? [] : [], from = recent[0]?.time ?? Infinity;
  const joined = [...stored.filter((c) => c.time < from), ...recent]; return joined.length > 300 ? buildAllTimeframes(joined, 'M15') : desk.sets(sym);
};
const todayR = () => { const day = new Date().toISOString().slice(0, 10); return book.account('bot').orders.filter((o) => o.status === 'closed' && o.closedAt && new Date(o.closedAt).toISOString().slice(0, 10) === day).reduce((a, o) => a + (o.rNet ?? 0), 0); };
let botBusy = false;
const botTick = async () => {
  if (botBusy) return; botBusy = true;
  try {
    for (const sym of BOT_MARKETS) {
      try {
        if (sym !== 'XAUUSD') await refreshFeed(sym);
        const sets = botSets(sym), m15 = sets?.M15 ?? [], last = m15.at(-1); if (!last) continue;
        if (bot.lastBar[sym] === last.time) continue; bot.lastBar[sym] = last.time; // once per closed candle
        train(sym); const t = last.time + TF_MS.M15, spec = specOf(sym);
        const read = technicalRead(sets!, t), outlook = read && predictors[sym]!.ready() ? predictors[sym]!.predict(featureVector(read, sessionsAt(t, DEFAULT_CONFIG.sessions))) : null; lastOutlook[sym] = { at: Date.now(), outlook };
        let run: RunState | undefined; if (sym === 'XAUUSD') run = store.load().run; else { run = stepRun(botRuns.get(sym), sets!, { ...settings, spread: spec.spread }, t, { symbol: sym, always: spec.hours === 'always', maxSpread: spec.maxSpread }).state; botRuns.set(sym, run); followEngine(sym, run, last.time); }
        const engineSignal = [...(run?.log ?? [])].reverse().find((l) => l.source === 'live' && isActive(l.signal))?.signal;
        const a = atrOf(m15, 14), age = Date.now() - t, dataProblem = sym === 'XAUUSD' ? desk.note(sym) : age > 3 * TF_MS.M15 ? `The latest ${spec.name} candle is ${untilText(age)} old.` : undefined;
        const view: MarketView = { symbol: sym, price: last.close, atr: a.length ? a[a.length - 1]! : 0, open: statusFor(sym, Date.now()).open, dataProblem, newsBlock: newsBlock(Date.now()), caution: cautionNow(sym, a), outlook, modelNote: modelNote(sym), engineSignal: engineSignal ? { ...engineSignal, symbol: sym } : undefined };
        // What the learning loop does on every closed candle: finish yesterday's shadow trades, open today's, and let the rulebook speak before the real demo trade.
        const ctx0 = ctxNow(sym), vec = read ? featureVector(read, sessionsAt(t, DEFAULT_CONFIG.sessions)) : undefined, condOf = (dir: 'long' | 'short') => ({ direction: dir, session: ctx0.session ?? sessionOf(t), regime: ctx0.regime, align: alignmentOf(dir, ctx0), symbol: sym });
        learning.advanceShadows(sym, last);
        if (view.atr > 0 && !view.dataProblem && view.open) learning.openShadows({ symbol: sym, price: last.close, atr: view.atr, time: last.time, outlook, ctx: { session: ctx0.session ?? sessionOf(t), regime: ctx0.regime, bias: ctx0.bias }, align: (dir) => alignmentOf(dir, ctx0), vec, rules: (dir) => learning.check(condOf(dir)) });
        const learned = { champion: champion(), sizeMult: (dir: 'long' | 'short') => (learnOn && champion().useRules ? learning.check(condOf(dir)).mult : 1) };
        const ruleSkip = (dir: 'long' | 'short') => { if (!learnOn || !champion().useRules) return null; const b = learning.check(condOf(dir)).block; return b ? `Learned rule: ${b.text}` : null; };
        for (const d of decide(view, bot.config, book.account('bot').orders.filter((o) => symbolOf(o) === sym), todayR(), (dir, why) => ruleSkip(dir) ?? journal.warnFor(sym, dir, ctxNow(sym, why)), learned)) {
          const key = `${sym}:${d.brain}`;
          if ('skip' in d) { if (bot.lastSkip[key] !== d.skip) { bot.lastSkip[key] = d.skip; botNote(sym, `${d.brain === 'all' ? '' : `${d.brain}: `}${d.skip}`); } continue; }
          delete bot.lastSkip[key]; const ctx = ctxNow(sym, d.why);
          book.account('bot').riskPercent = bot.config.riskPercent * (d.brain === 'model' || d.brain === 'engine' ? d.mult : 1); const r = d.brain === 'model' ? book.openMarket('bot', { source: 'bot', direction: d.direction, entry: d.entry, stop: d.stop, target: d.target, rr: d.rr, symbol: sym, tag: 'model', maxBars: d.maxBars, why: d.why }, last.time, ctx) : book.follow('bot', 'bot', d.signal, last.time, ctx, 'engine');
          book.account('bot').riskPercent = bot.config.riskPercent;
          if (typeof r === 'string') { botNote(sym, `${d.brain}: could not open (${r === 'full' ? 'too many open trades' : r === 'too_big' ? 'the stop is too far for the account size' : r}).`); continue; }
          if (d.brain === 'model' && vec) learning.rememberVec(r.id, vec);
          const dir = r.signal.direction === 'long' ? 'BUY' : 'SELL', text = `${dir} ${r.signal.entryPrice} · stop ${r.signal.stopLoss} · target ${r.signal.takeProfits[0]} (${r.signal.riskReward}R)${r.status === 'pending' ? ', waiting for the entry' : ''}`;
          botNote(sym, `${d.brain}: opened ${text}. ${d.why}`); log(`bot ${sym} ${d.brain}: ${text}`);
          void notifyUser('bot', `Fidxtrade bot · ${spec.short} ${text}`, d.why.slice(0, 200), `bot-${r.id}`, false);
        }
        saveBot();
      } catch (e) { log(`bot ${sym} failed: ${(e as Error).message}`); }
    }
    // Once per tick: keep the rulebook current, compare the variants (every six hours), and write yesterday's diary when the day has changed.
    try {
      learning.refreshRulesIfStale(); const events = learning.runTournament(); for (const e of events) { botNote('XAUUSD', e.text); log(`learning: ${e.text}`); if (e.kind === 'promoted') void notifyUser('bot', 'Fidxtrade bot · new champion', e.text.slice(0, 240), `bot-champion-${e.at}`, false); }
      const diary = learning.maybeDiary(); if (diary) { botNote('XAUUSD', `What I learned (${diary.day}): ${diary.headline}`); void notifyUser('bot', `Fidxtrade bot · what I learned (${diary.day})`, diary.lines.slice(0, 3).join(' ').slice(0, 240), `bot-diary-${diary.day}`, false); }
    } catch (e) { log(`learning failed: ${(e as Error).message}`); }
  } finally { botBusy = false; }
};
const botStatus = () => {
  const snap = book.snapshot('bot', priceOf), orders = book.account('bot').orders, byTag = (t: string) => statsOf(orders.filter((o) => o.tag === t)), bySym = (s: string) => statsOf(orders.filter((o) => symbolOf(o) === s));
  return { config: bot.config, markets: BOT_MARKETS, account: snap, verdict: verdictOf(snap.score.all, snap.balance, snap.start), todayR: Math.round(todayR() * 100) / 100,
    byBrain: { model: byTag('model'), engine: byTag('engine') }, byMarket: Object.fromEntries(BOT_MARKETS.map((m) => [m, bySym(m)])),
    models: Object.fromEntries(BOT_MARKETS.map((m) => [m, { info: predictors[m]!.info(), note: modelNote(m), outlook: lastOutlook[m] ?? null, rules: MODEL_RULES }])),
    activity: bot.activity.slice(-40).reverse(), pacer: pacer.status(), learning: { on: learnOn, ...learning.summary() } };
};
/** What the bot has learned, in a few lines for the agent. */
const learningText = () => {
  const l = learning.summary(), top = [...l.variants].filter((v) => v.stat.n >= 10).sort((a, b) => b.stat.avgR - a.stat.avgR)[0], lastDiary = l.diary[0];
  return [`LEARNING (${learnOn ? 'on' : 'off'}): ${l.lessons} lessons so far (${l.taught} teach the model). Champion: ${l.champion.stopAtr} ATR stop, ${l.champion.rr}R target, up to ${l.champion.maxBars} candles${l.championStat.n ? `; its real trades ${l.championStat.n}, ${l.championStat.avgR}R each on average` : ''}.`,
    l.rules.length ? `Rulebook: ${l.rules.slice(0, 5).map((r) => r.text).join(' ')}` : 'Rulebook: no rule has enough evidence yet.', top ? `Best challenger so far: ${top.label} (${top.stat.n} trades, ${top.stat.avgR}R each).` : '', lastDiary ? `Latest diary (${lastDiary.day}): ${lastDiary.headline} ${lastDiary.lines.slice(0, 2).join(' ')}` : ''].filter(Boolean).join(' ');
};
const botText = () => { const s = botStatus(), a = s.account; return [`AI BOT (demo money, trades by itself; ${s.config.on ? 'ON' : 'OFF'}): balance ${a.balance}, equity ${a.equity}, started with ${a.start}. ${s.verdict}`, `Model brain: ${s.byBrain.model.trades} trades, avg ${s.byBrain.model.avgR}R. Engine brain: ${s.byBrain.engine.trades} trades, avg ${s.byBrain.engine.avgR}R. Today ${s.todayR}R.`, `Open: ${a.open.map((o) => `${specOf(symbolOf(o)).short} ${o.tag} ${o.signal.direction} ${o.signal.entryPrice} (stop ${o.signal.stopLoss}, target ${o.signal.takeProfits[0]}${o.floatingR !== null ? `, now ${o.floatingR}R` : ''})`).join('; ') || 'none'}.`, `Models: ${BOT_MARKETS.map((m) => { const i = s.models[m]!.info; return i ? `${specOf(m).name} trained on ${i.samples} entries, buy ${i.quality.buy.verdict}, sell ${i.quality.sell.verdict}` : `${specOf(m).name}: ${s.models[m]!.note ?? 'not trained'}`; }).join('; ')}.`, `Latest: ${s.activity.slice(0, 5).map((x) => `${specOf(x.symbol).short} ${x.text}`).join(' | ')}`, learningText()].join('\n'); };
const botApi: BotApi = {
  status: botStatus,
  control: (p) => { if (typeof p.on === 'boolean') bot.config.on = p.on; if (Number.isFinite(p.riskPercent)) bot.config.riskPercent = Math.min(2, Math.max(0.25, Number(p.riskPercent))); if (Number.isFinite(p.dailyLossR)) bot.config.dailyLossR = Math.min(10, Math.max(1, Number(p.dailyLossR))); if (p.brains) for (const k of ['model', 'engine'] as const) if (typeof p.brains[k] === 'boolean') bot.config.brains[k] = p.brains[k]!; botNote('XAUUSD', `Settings changed: ${bot.config.on ? 'on' : 'off'}, risk ${bot.config.riskPercent}% per trade, daily stop -${bot.config.dailyLossR}R, brains ${Object.entries(bot.config.brains).filter(([, v]) => v).map(([k]) => k).join(' + ') || 'none'}.`); return botStatus(); },
  fund: (amount) => { if (!Number.isFinite(amount) || amount < 100 || amount > 10_000_000) return { ok: false, error: 'Give an amount between 100 and 10,000,000.' }; book.reset('bot', Math.round(amount)); book.setAuto('bot', { engine: false, ai: false }); bot.lastBar = {}; botNote('XAUUSD', `New demo account funded with $${Math.round(amount).toLocaleString('en-US')}. Earlier bot trades were cleared.`); return { ok: true }; },
  train: () => { const out: Record<string, unknown> = {}; for (const m of BOT_MARKETS) { const ok = train(m, true); out[m] = ok ? predictors[m]!.info() : { note: modelNote(m) }; } botNote('XAUUSD', `Models retrained now: ${BOT_MARKETS.map((m) => (out[m] as { samples?: number }).samples ? `${specOf(m).name} on ${(out[m] as { samples: number }).samples} entries` : `${specOf(m).name} not yet (${modelNote(m)})`).join('; ')}.`); bot.lastBar = {}; return out; },
};
// The agent on its own (within a daily budget) and the evening review. Everything it says is pushed to subscribed devices; plans go to a shared "system" paper account, which becomes a public track record.
const broadcast = async (title: string, body: string, tag: string, mailToo = false) => {
  const st = store.load(); let sent = 0;
  if (pushSender) for (const sub of [...st.subs]) { const r = await pushSender(sub, { title, body, tag, url: baseUrl }).catch(() => 'error' as const); if (r === 'ok') sent++; else if (r === 'gone') st.subs.splice(st.subs.indexOf(sub), 1); }
  if (mailToo && mail && emailTo.length) await mail({ to: emailTo, subject: title, text: `${body}\n\n${baseUrl}`, html: `<p>${body.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)}</p><p><a href="${baseUrl}">Open Bwenge</a></p>` }).catch(() => false);
  store.save(); return sent;
};
const autopilot = new Autopilot({
  now: Date.now, enabled: !!ai && !!scanner && env.AUTOPILOT !== 'off', maxPerDay: Math.max(1, Number(env.AUTOPILOT_MAX_PER_DAY || 6)), marketOpen: (t) => marketStatus(t).open, events: () => news?.events() ?? [], run: () => store.load().run,
  state: { get: () => store.load().autopilot, set: (a) => store.patch({ autopilot: a }) }, log,
  fire: async (trig) => {
    const t0 = Date.now(); const price = lastCandle()?.close ?? null;
    try {
      const r = await ai!.agent(trig.question, [], 'autopilot');
      runlog.add({ at: t0, kind: 'agent', user: 'system', question: `${trig.label}: ${trig.question}`.slice(0, 500), market: 'open', price, steps: r.steps ?? [], trace: r.trace ?? [], answer: r.answer.slice(0, 900), plan: r.plan ? { direction: r.plan.direction, entry: r.plan.entry, stop: r.plan.stop, targets: r.plan.targets, rr: r.plan.rr } : null, marks: r.drawings?.length ?? 0, usage: r.usage, ms: Date.now() - t0 });
      if (r.plan) { book.aiPlan('system', r.plan, lastCandle(), entryTf, barMs, 'XAUUSD', ctxNow('XAUUSD', r.plan.reason)); await broadcast(`Fidxtrade agent · ${trig.label}`, `${r.plan.direction === 'long' ? 'BUY' : 'SELL'} ${r.plan.entry} · stop ${r.plan.stop} · target ${r.plan.targets[0]} (${r.plan.rr}R). ${r.answer.split(/(?<=[.!?])\s/)[0] ?? ''}`.slice(0, 220), 'bwenge-agent'); }
      log(`autopilot: ${trig.label} done${r.plan ? ' (plan made)' : ''}`);
    } catch (e) { runlog.add({ at: t0, kind: 'agent', user: 'system', question: `${trig.label}: ${trig.question}`.slice(0, 500), market: 'open', price, steps: [], trace: [], answer: '', plan: null, marks: 0, ms: Date.now() - t0, error: (e as Error).message.slice(0, 200) }); throw e; }
  },
  reviewDone: (day) => !!store.load().reviews?.some((r) => r.day === day),
  review: async (day) => {
    const st = store.load(), orders = book.users().flatMap((u) => book.account(u).orders);
    const facts = collectFacts({ day, run: st.run, orders, runs: runlog.all(), events: news?.events() ?? [], brief: st.brief, edge: st.edge }); const r = await ai!.review(facts);
    store.patch({ reviews: [...(st.reviews ?? []), { day, at: Date.now(), text: r.answer, facts, unverified: r.unverified }].slice(-30) }); log(`evening review written for ${day}`);
    await broadcast('Fidxtrade evening review', r.answer.replace(/\s+/g, ' ').slice(0, 200), 'bwenge-review', true);
  },
});
// Levels the agent was asked to watch: checked here every 15 seconds while the market is open, with no one at the screen. Only symbols that have an active alert cost any data calls.
const watches = new Watches(resolve(dataDir, 'watches.json'));
const watchCache = new Map<string, { at: number; c: Candle[] }>(); let watchBusy = false, recheckDay = '', recheckUsed = 0;
const watchCandles = async (symbol: SymbolId, tf: 'M5' | 'M15' | 'H1') => { const k = `${symbol}:${tf}`, hit = watchCache.get(k); if (hit && Date.now() - hit.at < 25_000) return hit.c; if (!history) return []; const c = await history(tf, 3, symbol); watchCache.set(k, { at: Date.now(), c }); return c; };
/** An alert goes by email to the person who set it, and to nobody else (no push, no other address). The owner's own alerts use ALERT_EMAIL_TO. */
const utc = (t: number) => `${new Date(t).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' })}, ${new Date(t).toISOString().slice(11, 16)} UTC`;
const emailWatcher = async (w: Watch, kind: 'alert' | 'recheck', headline: string, price: number | null, note?: string) => {
  const to = w.email ? [w.email] : emailTo; if (!mail || to.length === 0) { log(`alert for ${w.symbol} could not be emailed (${mail ? 'no address for this person' : 'no mail service set up'})`); return false; }
  const nameOf = specOf(w.symbol).name, level = describeWatch(w).replace(`${w.symbol} `, '');
  const rows: Array<[string, string]> = [['Market', `${nameOf} (${w.symbol})`], ['Condition', level], ['Alert set', utc(w.createdAt)], ['Triggered', utc(Date.now())], ['Alert ref', w.id]];
  const m = renderAlertEmail({ kind, symbol: w.symbol, headline, price, note, url: baseUrl, rows });
  return mail({ to, subject: m.subject, text: m.text, html: m.html }).catch(() => false);
};
const fireWatch = async (w: Watch, price: number | null) => {
  const what = describeWatch(w); log(`alert fired: ${what} (price ${price})`);
  await emailWatcher(w, 'alert', what.charAt(0).toUpperCase() + what.slice(1), price, w.note);
  const day = new Date().toISOString().slice(0, 10); if (day !== recheckDay) { recheckDay = day; recheckUsed = 0; }
  if (!w.recheck || !ai || recheckUsed >= Math.max(0, Number(env.WATCH_RECHECK_PER_DAY ?? 4))) return; recheckUsed++; const t0 = Date.now();
  try {
    const r = await ai.agent(`An alert you set just fired: ${what} (price ${price}). Re-read the market now. In at most two sentences say what changed and whether a setup exists. Do not set another alert unless there is a clear next level.`, [], 'watch', w.symbol);
    runlog.add({ at: t0, kind: 'agent', symbol: w.symbol, user: 'system', question: `Alert re-check: ${what}`.slice(0, 500), market: 'open', price, steps: r.steps ?? [], trace: r.trace ?? [], answer: r.answer.slice(0, 900), plan: null, marks: 0, ms: Date.now() - t0 });
    await emailWatcher(w, 'recheck', `Re-check after: ${what}`, null, r.answer.split(/(?<=[.!?])\s/).slice(0, 2).join(' ').slice(0, 280));
  } catch (e) { log(`alert re-check failed: ${(e as Error).message}`); }
};
const checkWatches = async () => {
  if (watchBusy) return; watchBusy = true;
  try {
    for (const symbol of watches.symbols() as SymbolId[]) {
      const now = Date.now(); if (!statusFor(symbol, now).open) continue;
      try {
        const closed: WatchInput['closed'] = {}; for (const tf of watches.tfsFor(symbol)) { const c = await watchCandles(symbol, tf), i = lastClosedIndex(c, tf, now); if (i >= 0) closed[tf] = { time: c[i]!.time + TF_MS[tf], close: c[i]!.close }; }
        let price: number | null = ticks?.[symbol]?.latest()?.price ?? null; if (price === null) price = (await watchCandles(symbol, 'M5')).at(-1)?.close ?? null;
        for (const w of watches.check(symbol, { price, closed })) await fireWatch(w, price);
      } catch (e) { log(`alert check ${symbol} failed: ${(e as Error).message}`); }
    }
  } finally { watchBusy = false; }
};
setInterval(() => void checkWatches(), 15_000);
const brain = { snapshot: (sym: SymbolId = 'XAUUSD') => ({ radar: radar && specOf(sym).full ? radar.view(sym === 'BTCUSD' ? 'BTCUSD' : 'XAUUSD') : undefined, ...(sym !== 'XAUUSD' ? { brief: briefOf(sym), edge: sym === 'BTCUSD' ? btcEdge : undefined, news: { state: news?.status().state ?? 'off', upcoming: news?.upcoming(24 * 7, undefined, specOf(sym).events) ?? [], headlines: (news?.headlines() ?? []).slice(0, 8) } } : { brief: store.load().brief, edge: store.load().edge, review: store.load().reviews?.at(-1), autopilot: { ...autopilot.status(), notes: runlog.list('system', 5).map((r) => ({ at: r.at, question: r.question.split(':')[0], answer: r.answer, plan: r.plan, steps: r.steps, error: r.error })), score: statsOf(book.account('system').orders) }, news: { state: news?.status().state ?? 'off', upcoming: news?.upcoming(24 * 7, undefined, specOf(sym).events) ?? [], headlines: (news?.headlines() ?? []).slice(0, 8) } }) }) };
const charts: ChartsApi = {
  list: (u, f) => ({ charts: people.list(u, f), count: people.count(u), notes: people.notes(u) }),
  get: (u, id) => people.get(u, id),
  save: (u, x) => { const c = candlesOf(x.symbol); if (!c.length) return null; return people.add({ user: u, kind: 'saved', symbol: x.symbol, tf: entryTf, price: priceOf(x.symbol), title: x.title?.trim() || `${specOf(x.symbol).short} chart saved${priceOf(x.symbol) !== null ? ` at ${priceText(x.symbol, priceOf(x.symbol)!)}` : ''}`, ...(x.note ? { note: x.note } : {}), candles: c, drawings: x.drawings, plan: x.plan ?? null }); },
  remove: (u, id) => people.remove(u, id),
  remember: (u, t) => people.remember(u, t),
  forget: (u, t) => people.forget(u, t),
  answered: (u, sym, kind, question, r) => {
    if (!r.answer && !r.plan) return; people.talk(u, { symbol: sym, question: question || kind, answer: r.answer ?? '' });
    if (kind === 'explain' || (!r.plan && !r.drawings?.length)) return; // only answers that drew or planned something are kept as charts
    const first = (r.answer ?? '').replace(/\s+/g, ' ').split(/(?<=[.!?])\s/)[0]?.slice(0, 140) ?? '';
    people.add({ user: u, kind: 'analysis', symbol: sym, tf: entryTf, price: priceOf(sym), title: `${specOf(sym).short} AI ${kind === 'analyse' ? 'analysis' : 'answer'}${r.verdict ? ` · ${r.verdict}` : ''}: ${first}`, question, why: (r.answer ?? '').slice(0, 400), candles: candlesOf(sym), drawings: r.drawings ?? [], plan: r.plan ? { direction: r.plan.direction, entry: r.plan.entry, stop: r.plan.stop, targets: [...r.plan.targets], rr: r.plan.rr } : null });
  },
};
/**
 * Measures PAX Gold's gap to spot: on every closed 15-minute gold candle the scanner already has (no extra vendor call), and, when there is no recent
 * measurement (at start, or the scanner is behind), on the 5-minute candle that just closed (a call or two after each close, only until it has one).
 */
let gapSeenClose = 0, gapFetchAt = 0;
const measureGoldGap = () => {
  if (!statusFor('XAUUSD', Date.now()).open) return;
  const use = (c: Candle | undefined, tfMs: number) => { if (!c) return false; const at = c.time + tfMs; if (at <= gapSeenClose || Date.now() - at > 10 * 60_000) return false; const ok = goldAnchor.spot(c.close, at); if (ok) { const first = goldAnchor.status().samples === 1; gapSeenClose = at; if (first) log(`gold ticks: live from PAX Gold (Binance), ${goldAnchor.status().gap! >= 0 ? '+' : ''}${goldAnchor.status().gap} from spot`); } return ok; };
  if (use(scanner?.latest('M15').at(-1), TF_MS.M15)) return;
  // Without a recent measurement: read the 5-minute candle that just closed (8 to 60 seconds after each close, so the stream was already running then).
  const sinceClose = Date.now() % TF_MS.M5; if (!goldAnchor.stale() || !bgHistory || sinceClose < 8000 || sinceClose > 60_000 || Date.now() - gapFetchAt < 19_000) return; gapFetchAt = Date.now();
  void bgHistory('M5', 3, 'XAUUSD').then((c) => { use(c.at(-1), TF_MS.M5); }).catch(() => {});
};
const app = createApp({ cacheFile: resolve(dataBase, 'history-cache.json'), keepFresh: !!history,  goldTokens: goldTokensInfo, charts, canEmail: (e) => !!mail && (e ? true : emailTo.length > 0), watches, ticks, liveTtlMs: Math.max(5, Number(env.LIVE_TTL_SECONDS || 30)) * 1000, liveDailyBudget: Number(env.LIVE_DAILY_BUDGET || 400), memory: memoryApi, outlook: outlookNow, warm: (sym, get) => desk.warm(sym, get), runlog, paper, price: () => lastCandle()?.close ?? null, brain, backtest, backtests: Object.fromEntries(SYMBOL_IDS.filter((id) => id !== 'XAUUSD').flatMap((id) => { const b = backtestOf(id); return b ? [[id, b]] : []; })), board, wire: wire ? { list: wire.list, status: wire.status, events: () => { const t = Date.now(); return (news?.events() ?? []).filter((e) => e.impact !== 'low' && e.time > t - 30 * 60_000 && e.time < t + 7 * 86_400_000).filter((e, i, all) => all.findIndex((x) => Math.round(x.time / 60_000) === Math.round(e.time / 60_000) && x.title === e.title && x.country === e.country) === i).slice(0, 80); } } : undefined, bot: botApi, botAdmins: (env.BOT_ADMINS ?? (allowedList.includes('*') ? '' : allowedList.join(','))).split(',').map((x) => x.trim().toLowerCase()).filter(Boolean), ai, webRoot: env.WEB_ROOT ? resolve(env.WEB_ROOT) : resolve(here, '../../web/dist'), history, login, sso, billing, alerts });
createServer((req, res) => void app(req, res)).listen(port, host, () => {
  log(`Fidxtrade on http://${host}:${port}  live data: ${provider || goldFromGecko ? 'on' : 'off (demo only)'}  gold ticks: ${goldHub ? 'Finnhub' : tokenHub ? 'PAX Gold (Binance), anchored to spot' : 'off'}  gold: ${goldFromGecko ? 'CoinGecko (PAX Gold)' : provider ? `Twelve Data${gecko ? ', CoinGecko if it fails' : ''}` : 'none'}  login: ${login || sso ? `required${sso ? ' (Bwenge account)' : ''}${login ? ' (password)' : ''}` : 'NONE - anyone can open this'}`);
  log(`credits: ${billing ? 'AI answers are charged to each Bwenge account' : 'off (AI is free for everyone who can sign in)'}`);
  log(`autopilot: ${autopilot.status().enabled ? `on (max ${autopilot.status().cap} runs a day; AUTOPILOT=off turns it off)` : 'off'}`);
  log(`AI analyst: ${ai ? `on (${env.AI_MODEL || 'claude-sonnet-5-5'})` : 'off (needs ANTHROPIC_API_KEY)'}`);
  log(`alerts: scanner ${scanner ? 'on' : 'off (needs TWELVEDATA_API_KEY)'}  push: ${pushSender ? 'on' : 'off (needs VAPID keys)'}  email: ${mail ? `on, sent from ${mailConfig(env).from} (${emailTo.length} owner address${emailTo.length === 1 ? '' : 'es'}, plus each person's own for alerts)` : 'off (needs RESEND_API_KEY or SMTP_HOST)'}  events: ${kinds.join(',')}`);
  if (board) { log(`markets: ${SYMBOL_IDS.filter(watched).length} watched, data-plan markets every ${boardMinutes} minutes`); setTimeout(() => void board.tick(), 12_000); setInterval(() => void board.tick(), 20_000); }
  scanner?.start(); goldHub?.start(); btcHub?.start(); if (tokenHub) { tokenHub.start(); measureGoldGap(); setInterval(measureGoldGap, 20_000).unref?.(); }
  if (backtest) setTimeout(() => void backtest.refresh(), 20_000);
  if (btcBacktest) setTimeout(() => void btcBacktest.refresh(), 150_000); // after gold, so the data vendor's per-minute limit is respected
  // The learning loop, every 10 minutes: a new weekly brief when the week turns over (and a refresh now and then), and the edge table once a week from a full-year backtest.
  let edging = false, remembering = false, moving = false;
  const learn = () => {
    const t = Date.now(), st = store.load(), sets = scanner?.allSets();
    if (sets?.H1?.length && sets.D1?.length && (!st.brief || st.brief.weekStart !== weekStartOf(t) || t - st.brief.builtAt > 3 * 3_600_000)) { store.patch({ brief: buildBrief(sets, (st.run?.trends ?? {}) as Record<string, string>, news?.events() ?? [], t) }); log('weekly brief updated'); }
    if (backtest && !remembering && backtest.status().state === 'ready' && backtest.status().days >= 60 && (memory.size() === 0 || t - memory.info().builtAt > 7 * 86_400_000)) { remembering = true; backtest.run({ days: 365, strategies: 'both', exit: 'managed' }).then((r) => memory.rebuild(backtest.all?.() ?? [], r.replay)).then((n) => log(`signal memory built: ${n} setups`)).catch((e) => log(`signal memory failed: ${(e as Error).message}`)).finally(() => { remembering = false; }); }
    if (backtest && !moving && backtest.status().state === 'ready' && backtest.status().days >= 60 && (moves.size() === 0 || t - moves.info().builtAt > 6 * 3_600_000)) { moving = true; const first = moves.size() === 0; void moves.rebuildBars(backtest.all?.() ?? [], first ? {} : { since: moves.latest(), keep: true }).then((n) => { moves.evaluate(); log(`move book ${first ? 'built' : 'topped up'}: ${n} possible entries`); train('XAUUSD', true); }).catch((e) => log(`move book failed: ${(e as Error).message}`)).finally(() => { moving = false; }); }
    { const live = (st.run?.log ?? []).filter((l) => l.source === 'live'); let added = 0; for (const l of live) if (sets && memory.addLive(sets, l.signal)) added++; if (added) log(`signal memory: ${added} finished live signal${added > 1 ? 's' : ''} learned`); }
    if (backtest && !edging && backtest.status().state === 'ready' && backtest.status().days >= 60 && (!st.edge || t - st.edge.builtAt > 7 * 86_400_000 || (board && !board.hasRecord('XAUUSD')))) { edging = true; backtest.run({ days: 365, strategies: 'both', exit: 'managed' }).then((r) => { store.patch({ edge: buildEdge(r, Date.now()) }); board?.setRecord('XAUUSD', recordOf(r, Date.now())); log('edge table updated'); }).catch((e) => log(`edge table failed: ${(e as Error).message}`)).finally(() => { edging = false; }); }
  };
  // The same learning for bitcoin from its own year of history: signal memory, move book and edge table.
  let btcBusy = false;
  const learnBtc = () => {
    try { refreshBtcBrief(); } catch (e) { log(`bitcoin weekly brief failed: ${(e as Error).message}`); }
    const bt = btcBacktest; if (!bt || btcBusy || bt.status().state !== 'ready' || bt.status().days < 60) return; const t = Date.now();
    const memoryDue = btcMemory.size() === 0 || t - btcMemory.info().builtAt > 7 * 86_400_000, movesDue = btcMoves.size() === 0 || t - btcMoves.info().builtAt > 6 * 3_600_000, edgeDue = !btcEdge || t - btcEdge.builtAt > 7 * 86_400_000;
    if (!memoryDue && !movesDue && !edgeDue) return; btcBusy = true;
    void (async () => {
      try {
        if (memoryDue || edgeDue) { const r = await bt.run({ days: 365, strategies: 'both', exit: 'managed' });
          if (memoryDue) log(`bitcoin signal memory built: ${await btcMemory.rebuild(bt.all?.() ?? [], r.replay)} setups`);
          if (edgeDue) { btcEdge = buildEdge(r, Date.now()); btcEdge.text = btcEdge.text.replace('EDGE TABLE', 'BITCOIN EDGE TABLE'); try { writeFileSync(resolve(dataDir, 'edge-btc.json'), JSON.stringify(btcEdge)); } catch { /* kept in memory */ } log('bitcoin edge table updated'); } }
        if (movesDue) { const first = btcMoves.size() === 0; const n = await btcMoves.rebuildBars(bt.all?.() ?? [], first ? {} : { since: btcMoves.latest(), keep: true }); btcMoves.evaluate(); log(`bitcoin move book ${first ? 'built' : 'topped up'}: ${n} possible entries`); train('BTCUSD', true); }
      } catch (e) { log(`bitcoin learning failed: ${(e as Error).message}`); } finally { btcBusy = false; }
    })();
  };
  setInterval(learnBtc, 60_000); // checks every minute (cheap: every step is guarded), so the models train as soon as the history is in
  setTimeout(learn, 45_000); setInterval(learn, 60_000); setInterval(paperTick, 30_000); setTimeout(() => { for (const m of BOT_MARKETS) train(m); void botTick(); }, 20_000); setInterval(() => void botTick(), 30_000); setTimeout(() => void rebuildMissed(), 60_000); setInterval(() => void rebuildMissed(), 3_600_000); setInterval(() => void otherMarkets(), Math.max(60, Number(env.PAPER_POLL_SECONDS || 180)) * 1000); setInterval(() => void autopilot.tick(), 60_000);
});
