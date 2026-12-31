import { createBookFeed } from './book.js';
import { createServer } from 'node:http';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { marketIn, buildAllTimeframes, fromBroker, releaseOf, isOpenFor, isSymbolId, marketOf, newsMatters, priceText, specOf, SYMBOLS, SYMBOL_IDS, type SymbolId } from '@bwenge/data';
import { createCandleStore } from './candleStore.js';
import { createCtrader } from './ctrader.js';
import { createBroker, type BrokerNow } from './broker.js';
import type { Order } from './orders.js';
import { createMarketData } from './marketData.js';
import { TrendDesk, readMoves } from './trendDesk.js';
import { createMovement, readMovement, studyApart } from './movementDesk.js';
import { IfaBrain, ifaText } from './ifaBrain.js';
import { DEFAULT_BOT, MODEL_RULES, decide, gate, verdictOf, type BotConfig, type MarketView } from './bot.js';
import type { Outlook } from './predict.js';
import { DEFAULT_SETTINGS, parseSettings, isActive, setsAt, validateOrder, stepRun, FRAME_NAME, type Frame, type CheckedPlan, type RunState } from '@bwenge/core';
import type { Candle, CandleSet, Timeframe } from '@bwenge/engine';
import { DEFAULT_CONFIG, TF_MS, atr as atrOf, featureVector, lastClosedIndex, sessionsAt, technicalRead } from '@bwenge/engine';
import { Watches, describe as describeWatch, type Watch, type WatchInput, type WatchTf } from './watches.js';
import { Memory } from './memory.js';
import { Predictor } from './predict.js';
import { mailFromEnv, mailConfig } from './mail.js';
import { renderAlertEmail } from './emailTemplate.js';
import { createTickHub, hyperliquidProtocol, krakenProtocol, type TickFeed } from './ticks.js';
import { cardHtml, cardText, renderSnapshotSvg, setupRows, setupSteps, sideOf, svgToPng, type CardMail, type Setup, ALL_KINDS, DEFAULT_KINDS, createPushSender, createResendSender, createSmtpSender, cleanSubscription, type AlertKind, type MailSender } from '@bwenge/notify';
import { applyVerdict, cleanBreakout, FAST, judge, paced, plansFor, stale, type BreakoutPlan, type BreakView, type Verdict } from './breakout.js';
import { createPendingDesk, type Setup as StopSetup, type Where } from './pending.js';
import { createApp, type BotAsk, type AlertsApi, type BotApi, type ChartsApi, type PaperApi } from './app.js';
import { RunLog } from './runlog.js';
import { createChatLearn } from './chatLearn.js';
import { createPlanTalk, type Planned, type Say } from './planTalk.js';
import { planNow } from './replan.js'; import { createMailConfirm } from './mailConfirm.js';
import { createDrawn } from './drawnPositions.js';
import { createDayReport } from './dayReport.js';
import { createMarketMind } from './marketMind.js';
import { createStanding } from './standing.js';
import { STOPS, createRisk } from './riskDesk.js';
import { betOf, betTold, riskCase, riskState } from './riskMind.js';
import { FORECAST_MODELS } from './forecastModels.js';
import { METHODS } from './methods.js';
import { forAccount } from './thesis.js';
import { createThesisDesk } from './thesisDesk.js';
import { BREAK } from './paper.js';
import { setsOf as candleSets } from './marketLab.js';
import { PaperBook, replayPlan, statsOf, symbolOf, type PaperOrder } from './paper.js';
import { TradeJournal, alignmentOf, contextOf, sessionOf } from './lessons.js';
import { Learning, lessonOf } from './learning.js';
import { BASE_EXITS, CHAMPION } from './shadow.js';
import { Autopilot } from './autopilot.js';
import { collectFacts, reviewByRules, dayOf } from './review.js';
import { marketStatus, statusFor } from '@bwenge/data';
import { createAnalyst, type PersonApi } from './ai.js';
import { PersonMemory, isFailed, snapLine } from './personMemory.js';
import { createBilling } from './billing.js';
import { anyTimeframe, btMarketOf, createBacktestService, runBacktestWorker } from './btHistory.js';
import type { BacktestApi } from './btHistory.js';
import { normalizeParams } from './backtester.js';
import { createNews, goldEvents } from './news.js';
import { createWire } from './wire.js';
import { createBoard, recordOf } from './board.js';
import { createRadar } from './radar.js';
import { cautionOf, NORMAL } from './caution.js';
import { buildBrief, weekStartOf, type Brief } from './brief.js';
import { buildEdge, type Edge } from './edge.js';
import { untilText } from '@bwenge/data';
import { Scanner } from './scanner.js';
import { createAccess } from './access.js';
import { createAdmin } from './admin.js';
import { createAds, PLACE_TEXT, type Ad } from './ads.js';
import { createAccounts } from './accounts.js';
import { createControl } from './control.js';
import { createGoogle } from './google.js';
import { createPay, usd, type Order as Bill } from './pay.js';
import { createLite } from './lite.js';
import { createModels, skill } from './models.js';
import { createClaude } from './claude.js';
import { PLAN_SYSTEM } from './liteAgent.js';
import { createMacro } from './macro.js';
import { createPictures } from './pictures.js';
import { createNewsReader } from './newsread.js';
import { createNewsMind, plainWords, priceAt } from './newsMind.js';
import { createNewsRoom } from './newsRoom.js';
import { causeRows, createMailAlerts, moveTitle, type Note } from './mailAlerts.js';
import { JsonStore } from './store.js';

/** The commit this server was built from, put in by build.mjs. */
declare const __VERSION__: string;
const env = process.env, here = dirname(fileURLToPath(import.meta.url));
const port = Number(env.PORT ?? 5180), host = env.HOST ?? '127.0.0.1';
/** Every price comes from public feeds: no data vendor, no account, no key. LIVE_DATA=off runs the demo only. KRAKEN_DATA=on adds Kraken's currency pairs, once Kraken has agreed to it in writing. */
const market = env.LIVE_DATA === 'off' ? undefined : createMarketData({ kraken: env.KRAKEN_DATA === 'on' });
const bgProvider = market?.later;
const log = (m: string) => console.log(`[${new Date().toISOString().slice(0, 19)}] ${m}`);
const boardRef: { m15?: (id: SymbolId) => Candle[] } = {}; // set once the board below exists
/** Every market's candles in memory, kept current by the stream: charts open at once on any timeframe. */
const candleStore = market ? createCandleStore({ ids: market.ids.filter((id) => market.sourceOf(id) === 'hyperliquid'), history: (timeframe, limit, symbol) => market.later.history({ symbol, timeframe, limit }), deep15: (id) => boardRef.m15?.(id) ?? [], file: resolve(env.TRADER_DATA || resolve(here, '../../../data'), 'candles.json'), log }) : undefined;
const fetchCandles = (lane: 'now' | 'later') => (market ? (timeframe: Timeframe, limit: number, symbol: SymbolId = 'XAUUSD'): Promise<Candle[]> => { const held = limit <= 500 ? candleStore?.get(symbol, timeframe, limit) : null; return held ? Promise.resolve(held) : market[lane].history({ symbol, timeframe, limit }); } : undefined);
const history = fetchCandles('now');
/** Background fetches: they wait behind anything a person is waiting for. */
const bgHistory = fetchCandles('later');
const login = env.TRADER_PASSWORD ? { user: env.TRADER_USER || 'trader', password: env.TRADER_PASSWORD } : undefined;
const adminMade = createAdmin(env.ADMIN_EMAIL, env.ADMIN_PASSWORD), admin = typeof adminMade === 'object' ? adminMade : undefined; if (typeof adminMade === 'string') { console.error(adminMade); process.exit(1); }
const ssoSecret = env.TRADER_SSO_SECRET?.trim() ?? '';
const allowedList = (env.TRADER_ALLOWED_EMAILS ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
const sso = ssoSecret.length >= 32 ? { secret: ssoSecret, allowed: (!allowedList.length || allowedList.includes('*') ? '*' : allowedList) as string[] | '*', loginUrl: env.BWENGE_SSO_URL || `https://www.bwenge.space/api/auth/trader-sso?to=${encodeURIComponent((env.PUBLIC_URL || 'https://trader.bwenge.space').replace(/\/$/, ''))}` } : undefined;
if (!login && !sso && !admin && env.TRADER_ALLOW_OPEN !== '1') { console.error('Refusing to start without a sign-in: anyone could use the site and your AI quota.\nSet ADMIN_EMAIL and ADMIN_PASSWORD, or TRADER_PASSWORD, or TRADER_SSO_SECRET with TRADER_ALLOWED_EMAILS (or TRADER_ALLOW_OPEN=1 to open it on purpose).'); process.exit(1); }
const baseUrl = (env.PUBLIC_URL || 'https://trader.bwenge.space').replace(/\/$/, ''), keep = (name: string) => resolve(env.TRADER_DATA || resolve(here, '../../../data'), name);
/** People: one account each, however they sign in. */
const accounts = login || sso || admin ? createAccounts({ file: keep('accounts.json'), log: (m) => log(m) }) : undefined, bwengeId = (u: string) => (accounts ? accounts.bwengeOf(u) : u);
const googleLogin = env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim() ? createGoogle({ id: env.GOOGLE_CLIENT_ID.trim(), secret: env.GOOGLE_CLIENT_SECRET.trim(), back: `${baseUrl}/login/google/back` }) : undefined;
/** Money in: plans and ads. */
const pay = createPay({ file: keep('payments.json'), base: baseUrl, log: (m) => log(m), onPaid: (x) => paidMail(x), ...(env.FLW_SECRET_KEY?.trim() ? { flutterwave: { secret: env.FLW_SECRET_KEY.trim(), ...(env.FLW_SECRET_HASH?.trim() ? { hash: env.FLW_SECRET_HASH.trim() } : {}) } } : {}), ...(env.BINANCE_PAY_KEY?.trim() && env.BINANCE_PAY_SECRET?.trim() ? { binance: { key: env.BINANCE_PAY_KEY.trim(), secret: env.BINANCE_PAY_SECRET.trim() } } : {}) });
/** Only someone with a Bwenge account behind them has Bwenge credits. */
const billing = ((b) => b && { check: async (u: string) => { const id = bwengeId(u); return id ? b.check(id) : { ok: false as const, status: 402, error: 'No Bwenge account.' }; }, charge: async (u: string, x: Parameters<typeof b.charge>[1]) => { const id = bwengeId(u); return id ? b.charge(id, x) : null; }, me: async (u: string) => { const id = bwengeId(u); return id ? b.me(id) : null; } })(sso && env.TRADER_BILLING !== 'off' ? createBilling({ secret: ssoSecret, baseUrl: env.BWENGE_INTERNAL_URL || 'https://www.bwenge.space', renewUrl: env.BWENGE_RENEW_URL?.trim() || undefined }) : undefined);
/** Free uses, plans and people's own AI keys. */
/** The admin's switches, notice, free uses, costs and log. */
const control = createControl({ file: keep('control.json'), log: (m) => log(m) });
const access = createAccess({ file: keep('access.json'), free: control.free, ...(billing ? { billing } : {}), ...(accounts && env.TRADER_BILLING !== 'off' ? { member: pay.member } : {}), linked: (u) => !!bwengeId(u), upgradeUrl: env.BWENGE_UPGRADE_URL?.trim() || 'https://www.bwenge.space/upgrade', log: (m) => log(m) });
const ads = createAds({ file: resolve(env.TRADER_DATA || resolve(here, '../../../data'), 'ads.json') });
/** A device whose person may not see this signal ('' = any they have not opened). A device from before accounts belongs to the owner. */
const shutFor = (sub: unknown, signalId = '') => { const u = (sub as { user?: string }).user; return !!u && !access.sees(u, signalId); };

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
const wire = env.TRADER_NEWS === 'off' ? undefined : createWire({ log, everyMs: Math.max(20, Number(env.NEWS_SECONDS || 60)) * 1000 });
if (wire) { void wire.refresh(); setInterval(() => wire.touch(), 5_000); }
/** The official figures behind the big releases, from the US Bureau of Labor Statistics. Free, and it needs no key. */
const macro = news ? createMacro({ file: keep('figures.json'), log, due: () => news.events().flatMap((e) => { const id = releaseOf(e.title, e.country)?.series; return id ? [{ at: e.time, id }] : []; }) }) : undefined; if (macro) { macro.touch(); setInterval(() => macro.touch(), 30_000); }
const pictures = wire && env.NEWS_PICTURES !== 'off' ? createPictures({ find: (id) => wire.source(id) }) : undefined;
/** The free AI's spare time, for the server's own work. A person's question always goes first. */
const spare = (system: string, text: string, max: number, schema?: object) => lite!.pick({ system, messages: [{ role: 'user', text }], max, ...(schema ? { schema } : {}), background: true }).then((r) => r.text);
const thinks = !!env.LITE_URL?.trim() && env.NEWS_MIND !== 'off';
/** Reads the headlines for their effect on prices: the free AI day and night, or the paid one only while somebody has the news open. */
const paidReads = !!env.ANTHROPIC_API_KEY?.trim() && env.NEWS_AI_CALLS !== '0';
const reads = wire && (paidReads || thinks) ? createNewsReader({ ...(thinks ? { think: spare, ready: () => !!lite?.ready() } : {}), ...(paidReads ? { ai: createClaude({ apiKey: env.ANTHROPIC_API_KEY!.trim(), model: env.NEWS_AI_MODEL?.trim() || 'claude-haiku-5-5', ...(env.ANTHROPIC_BASE_URL ? { baseUrl: env.ANTHROPIC_BASE_URL } : {}), log }) } : {}), list: () => wire.all(), perDay: Math.max(0, Number(env.NEWS_AI_CALLS || 24)), log }) : undefined; if (reads && thinks) setInterval(() => void reads.step(), 10_000);
const extraNews = (sym = 'XAUUSD') => { if (!news) return []; const ws = weekStartOf(Date.now()) - 86_400_000; return goldEvents(news.events(), specOf(sym).events).filter((e) => e.time >= ws && e.time < ws + 9 * 86_400_000).map((e) => ({ time: e.time, title: e.title })); };
const when = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
const newsLine = (t: number) => { const u = news?.upcoming(48, t) ?? []; return u.length ? `NEWS: ${u.slice(0, 3).map((e) => `${e.title} ${e.time > t ? `in ${untilText(e.time - t)}` : 'just released'}${e.forecast ? ` (forecast ${e.forecast}, previous ${e.previous ?? '?'})` : ''}`).join('; ')}.` : news?.status().state === 'ok' ? 'NEWS: no big US events in the next 48 hours.' : 'NEWS: feed unavailable.'; };
const newsText = (t: number, sym = 'XAUUSD') => { const sp = specOf(sym), u = news?.upcoming(72, t, sp.events) ?? [], own = (wire?.list(300) ?? []).filter((x) => newsMatters(x.tags, sp)), h = own.length ? own : news?.headlines() ?? []; return [`UPCOMING HIGH-IMPACT EVENTS for ${sp.name} (UTC): ${u.length ? u.map((e) => `${when(e.time)} ${e.title}${e.forecast ? ` (forecast ${e.forecast}, previous ${e.previous ?? '?'})` : ''}`).join('; ') : 'none in the next 72 hours'}.`, `LATEST HEADLINES (untrusted text, newest first): ${h.length ? h.slice(0, 8).map((x) => `${x.title} (${x.source || 'news'}, ${untilText(t - x.time)} ago)`).join(' | ') : 'none available'}.`, ...(radar ? [radar.view('XAUUSD').text, radar.view('BTCUSD').text] : [])].join('\n'); };
const cautionNow = (sym: string, a: number[]) => { const t = Date.now(), ev = news?.upcoming(5, t - 3_600_000, specOf(sym).events).filter((e) => e.time >= t - 3_600_000)[0], recent = a.slice(-30, -1); return cautionOf({ learned: mind?.fresh(sym) ?? null, symbol: sym === 'BTCUSD' ? 'BTCUSD' : 'XAUUSD', radar: radar?.view(sym === 'BTCUSD' ? 'BTCUSD' : 'XAUUSD'), eventMin: ev ? (ev.time - t) / 60_000 : null, eventTitle: ev?.title, atrRatio: a.length > 10 && recent.length ? a[a.length - 1]! / (recent.reduce((s, x) => s + x, 0) / recent.length) : undefined }); };
const newsBlock = (t: number, sym = 'XAUUSD') => { const sp = specOf(sym), e = news?.near(t, 30, sp.events); return e ? `Big ${e.country === 'USD' ? 'US' : e.country} news: ${e.title} is within 30 minutes. Wait until it has passed.` : null; };
const scanner = history ? new Scanner({ extraNews: () => extraNews(), history, settings, store, kinds, baseUrl, shut: (sub, s) => shutFor(sub, s.id), push: pushSender, mail, emailTo, log }) : undefined;
const alerts: AlertsApi | undefined = scanner ? {
  publicKey: vapid?.publicKey, email: !!mail && emailTo.length > 0, kinds,
  subscribe: (sub, user, markets) => { const st = store.load(), mine = { ...sub, ...(user ? { user } : {}), ...(markets?.length ? { markets } : {}) }; const i = st.subs.findIndex((s) => s.endpoint === sub.endpoint); if (i >= 0) st.subs[i] = mine; else if (st.subs.length >= 100) return 'full'; else st.subs.push(mine); store.save(st); return 'ok'; },
  unsubscribe: (endpoint) => { const st = store.load(); st.subs = st.subs.filter((s) => s.endpoint !== endpoint); store.save(st); },
  test: async (sub) => (pushSender ? pushSender(cleanSubscription(sub)!, { title: 'Fidxtrade test alert', body: 'Alerts are working on this device.', tag: 'bwenge-test', url: baseUrl }) : 'error'),
  snapshot: (token) => scanner.snapshotByToken(token),
} : undefined;

/** Live prices: one socket for every market, a second one for Kraken's pairs when they are on. */
const hubFor = (source: 'hyperliquid' | 'kraken') => { const ids = (market?.ids ?? []).filter((id) => market!.sourceOf(id) === source); return ids.length ? { ids, hub: createTickHub({ protocol: source === 'kraken' ? krakenProtocol : hyperliquidProtocol, symbols: Object.fromEntries(ids.map((id) => [id, specOf(id).vendor[source]!])), isOpen: isOpenFor, log, ...(source === 'hyperliquid' && candleStore ? { onMinute: candleStore.onMinute, onLine: candleStore.onLine } : {}) }) } : undefined; };
const hubs = [hubFor('hyperliquid'), hubFor('kraken')].filter((h) => !!h);
const ticks: Record<string, TickFeed> | undefined = hubs.length ? Object.fromEntries(hubs.flatMap(({ ids, hub }) => ids.map((id) => [id, hub.feed(id)]))) : undefined;
const memory = new Memory(resolve(env.TRADER_DATA || resolve(here, '../../../data'), 'memory.json'));
/** Every possible buy and sell on past candles, with the reason and what happened next. */
const dataBase = env.TRADER_DATA || resolve(here, '../../../data');
const moves = new Memory(resolve(dataBase, 'moves.json'), specOf('XAUUSD').spread);
/** Bitcoin keeps its own history, signal memory, move book and edge table (its spread is charged to every stored outcome), unless TRADER_BTC_HISTORY=off. */
const btcOn = !!market && env.TRADER_BTC_HISTORY !== 'off', btcSpec = specOf('BTCUSD');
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
let planTalk: ReturnType<typeof createPlanTalk> | undefined;
const profileOf = (user: string, sym: string): string | undefined => {
  const notes = people.notes(user), c = people.count(user), plans = planTalk?.view(user, sym) ?? ''; if (!notes.length && !c.charts && !plans) return undefined;
  const recent = people.list(user, { symbol: sym, limit: 4 }), failed = people.list(user, { show: 'failed', limit: 3 }).filter((f) => isFailed(f) && !recent.some((r) => r.id === f.id));
  return [plans ? `THEIR PLAN NOW (paper):\n${plans}` : '', notes.length ? `NOTES they asked you to keep:\n${notes.map((n) => `- ${n.text}`).join('\n')}` : '', c.charts ? `RECORD: ${c.charts} charts kept (${c.wins} won, ${c.failed} failed or refused).` : '', recent.length ? `LATEST on ${specOf(sym).name}:\n${recent.map(snapLine).join('\n')}` : '', failed.length ? `RECENT FAILURES:\n${failed.map(snapLine).join('\n')}` : ''].filter(Boolean).join('\n');
};
const personApi: PersonApi = {
  plans: (u, sym) => planTalk?.view(u, sym) ?? '', first: (u, on) => planTalk?.quiet(u, !on),
  profile: profileOf,
  notes: (u) => people.notes(u).map((n) => n.text), forget: (u, t) => people.forget(u, t),
  remember: (u, t, topic) => (people.remember(u, t, topic) ? `KEPT: "${t.slice(0, 120)}". It is used in every future answer for this person.` : 'Already kept (or too short).'),
  charts: (u, f) => { const list = people.list(u, { ...f, limit: 12 }); return list.length ? `${list.length} chart${list.length > 1 ? 's' : ''} (newest first):\n${list.map(snapLine).join('\n')}` : `No ${f.show === 'all' ? '' : `${f.show} `}charts kept${f.symbol ? ` for ${specOf(f.symbol).name}` : ''}${f.q ? ` matching "${f.q}"` : ''} yet.`; },
  talks: (u, q) => { const t = people.searchTalks(u, q, 5); return t.length ? t.map((x) => `- ${new Date(x.at).toISOString().slice(0, 16).replace('T', ' ')} UTC (${specOf(x.symbol).short}) Q: ${x.question.slice(0, 160)}\n  A: ${x.answer.slice(0, 360)}`).join('\n') : 'No earlier conversation matches.'; },
};
/** What news really does to prices, learned day and night: see newsMind.ts. */
const mind = wire && market && env.NEWS_MIND !== 'off' ? createNewsMind({
  file: resolve(dataBase, 'news-mind.json'), ids: SYMBOL_IDS.filter((id) => !!market.sourceOf(id)), stories: () => wire.all(), events: () => news?.events() ?? [], ...(reads ? { reads: reads.done } : {}), reading: () => thinks && !!lite?.ready(), ...(thinks ? { think: spare } : {}), log,
  bars: (id) => { const c = candleStore?.get(id, 'M5', 600); if (c?.length) return { c, ms: TF_MS.M5 }; const d = deepM15(id); return d.length ? { c: d, ms: TF_MS.M15 } : null; }, deep: (id) => { const d = deepM15(id); return d.length ? { c: d, ms: TF_MS.M15 } : null; },
  onMove: (m) => void mailAlerts?.moved(m), searches: Math.max(0, Number(env.NEWS_SEARCHES || 80)),
}) : undefined;
/** Every story of two weeks, so a person can ask about any of them. */
const newsBars = (id: SymbolId) => { const d = deepM15(id); return d.length ? { c: d, ms: TF_MS.M15 } : null; };
const newsRoom = wire ? createNewsRoom({ file: resolve(dataBase, 'news-read.json'), ...(reads ? { read: reads.of } : {}), ...(mind ? { effect: mind.effect, search: (w: string) => mind.search(plainWords(w), '7d', true) } : {}), since: (id, at) => { const b = newsBars(id), was = b && priceAt(b.c, b.ms, at), is = ticks?.[id]?.latest()?.price ?? b?.c.at(-1)?.close; return was && is ? ((is - was) / was) * 100 : null; } }) : undefined;
if (newsRoom && wire) { const read = () => newsRoom.take(wire.all()); read(); setInterval(read, 20_000); setInterval(() => newsRoom.save(), 120_000); }
const deepM15 = (id: SymbolId): Candle[] => (id === 'XAUUSD' ? scanner?.allSets()?.M15 : board?.sets(id)?.M15) ?? [];
/** The AI's own watch: a side on every market, on paper, worked out all day so the answer is ready when someone asks. See standing.ts. */
const standing = history && bgHistory && env.OWN_WATCH !== 'off' ? createStanding({
  file: resolve(dataBase, 'standing.json'), log, ids: () => SYMBOL_IDS.filter(watched), sets: (sym) => setsOf(sym as SymbolId), open: (sym) => statusFor(sym as SymbolId, Date.now()).open, news: (sym) => mind?.fresh(sym as SymbolId)?.label ?? null,
  days: async (sym) => { const c = await bgHistory('D1', 420, sym as SymbolId); return sym === 'XAUUSD' ? c.filter((x) => ![0, 6].includes(new Date(x.time).getUTCDay())) : c; },
}) : undefined;
if (standing) { setTimeout(() => void standing.tick(), 150_000); setInterval(() => void standing.tick(), 5 * 60_000); }
/** The movement specialist: how far each coin may go in the next day, and a paper call when it is sure of the way. It places no orders. See movement.ts. */
const movement = (() => { const model = readMovement(resolve(here, '../brain/movement.json')); if (!market || !model || env.MOVEMENT === 'off') return undefined; return createMovement({ file: resolve(dataBase, 'movement.json'), model, coins: SYMBOL_IDS.filter((s) => market.archive.has(s)), candles: (symbol, timeframe, limit) => market.archive.history({ symbol, timeframe, to: Date.now(), limit }), name: (s) => specOf(s as SymbolId).name, price: (s, n) => priceText(s as SymbolId, n), study: studyApart(resolve(here, 'movementWorker.mjs')), log, onLearn: (l) => models.note({ id: 'movement', score: l.score, base: l.base, n: l.n, better: !!l.model }) }); })();
if (movement) { setTimeout(() => void movement.tick(), 60_000); setInterval(() => void movement.tick(), 60_000); }
const analyst = createAnalyst({ getFix: (q) => chatLearn.fix(q), ...(newsRoom ? { news: newsRoom } : {}), getPrice: (sym) => { const x = ticks?.[sym]?.latest(); return x && Date.now() - x.at < 300_000 ? x.price : undefined; }, getRisk: (q) => { const bet = betOf(q); if (bet) return betTold(bet, risk.alike); const m = marketIn(q); return (m && riskCase(q, specOf(m).name, risk.book().filter((x) => x.symbol === m).at(-1) ?? null)) || riskState(risk.view()); }, ...(history ? { getState: async (sym: SymbolId) => { const s = await states.told(sym), m = movement?.told(sym); return m ? { fact: `${s.fact}\nFrom your movement model: ${m}`, say: `${s.say}\n\n${m}` } : s; }, ...(standing ? { getWatch: (sym: SymbolId, price?: number) => { const t = standing.told(sym, price), r = t && risk.told(sym, ['strong', 'weak']); return t && r ? { ...t, fact: `${t.fact}\n- ${r}`, say: `${t.say}\n\n${r}` } : t; }, getWatchAll: () => standing.practice() } : {}), getDecision: (sym: SymbolId, u: string, frame?: Frame) => decisionFor(u, sym, frame), getFacts: (sym: SymbolId, u: string, chart?: Timeframe) => factsFor(u, sym, chart), getNear: () => (decisions?.board() ?? []).flatMap((x) => (x.tested && x.frame && x.decision === 'wait' && x.price && Date.now() - (x.at ?? 0) < 3_600_000 ? x.legs.map((l) => ({ name: x.name, side: l.side, level: l.entry.toFixed(specOf(x.symbol).decimals), frame: x.frame!, far: Math.abs(l.entry - x.price!) / (Math.abs(l.entry - l.stop) || 1) })) : [])).sort((a, b) => a.far - b.far).filter((x, i, all) => all.findIndex((y) => y.name === x.name) === i), getBreaks: () => (decisions?.board() ?? []).flatMap((x) => (x.tested && x.frame && (x.decision === 'buy' || x.decision === 'sell') && Date.now() - (x.at ?? 0) < 3_600_000 ? [{ symbol: x.symbol, name: x.name, decision: x.decision, frame: x.frame }] : [])) } : {}), ...(mind ? { getWhy: mind.why, getNewsFacts: mind.facts, lookup: mind.lookup } : {}), person: personApi, getIfa: async (sym) => { if (!ifa) return undefined; const idea = await ifaIdea(sym as SymbolId), v = ifa.view(sym); return v ? ifaText(sym as SymbolId, v, idea) : 'The pattern brain needs more candles of this market.'; }, getBot: () => botText(), ensureData: (sym) => desk.warm(sym as SymbolId), dataNote: (sym) => [desk.note(sym), market ? 'DATA SOURCE: live public order books (Hyperliquid). Stocks, indices, metals, oil and currencies there are contracts that follow the real price, so levels can differ slightly from a broker.' : undefined].filter(Boolean).join('\n') || undefined, setAutoTrade: (u, p) => { book.setAuto(u, p); const f = book.account(u).autoFollow; log(`auto-trade for ${u}: engine ${f.engine ? 'on' : 'off'}, ai ${f.ai ? 'on' : 'off'}`); return `DONE. Auto-trading for this person's paper account: engine signals ${f.engine ? 'ON (gold and bitcoin signals are entered the moment they appear)' : 'OFF'}; AI plans ${f.ai ? 'ON (each accepted plan becomes an order at once)' : 'OFF'}. Risk ${book.account(u).riskPercent}% per trade.`; }, getAccount: (u) => { const mine = journal.forUser(u, 6).filter((e) => !book.account(u).orders.some((o) => o.id === e.id)); return `${book.describe(u, priceOf)}${mine.length ? `\nAlso in the trade memory (rebuilt from earlier plans):\n${mine.map((e) => `- ${specOf(e.symbol).short} ${e.direction} ${e.entry}, stop ${e.stop}: ${e.why}`).join('\n')}` : ''}`; }, getLessons: (sym) => journal.lessons(sym, ctxNow(sym)), memoryWarn: (sym, dir, why) => journal.warnFor(sym, dir, ctxNow(sym, why)), apiKey: env.ANTHROPIC_API_KEY?.trim() || 'none', model: env.AI_MODEL, baseUrl: env.ANTHROPIC_BASE_URL, getRun: (sym) => desk.run(sym), dailyLimit: Number(env.AI_DAILY_LIMIT || 300), getTechnical: (sym) => { const sets = desk.sets(sym); return sets ? technicalRead(standing?.full(sym ?? 'XAUUSD', sets) ?? sets, Date.now(), specOf(sym).decimals)?.text : undefined; }, getTechLine: (sym) => { const sets = desk.sets(sym), t = sets ? technicalRead(sets, Date.now(), specOf(sym).decimals) : null; return t ? `TECH: bias ${t.bias.label} (${t.bias.score}), regime ${t.regime}${t.invalidation !== null ? `, invalidation ${t.invalidation}` : ''}.` : undefined; }, getBrief: (sym) => briefOf(sym)?.text, getEdge: (sym) => (!sym || sym === 'XAUUSD' ? store.load().edge?.text : sym === 'BTCUSD' ? btcEdge?.text : undefined), getRecall: (sym) => recallNow((sym as SymbolId) ?? 'XAUUSD')?.text, getRecallLine: (sym) => recallNow((sym as SymbolId) ?? 'XAUUSD')?.line, getBoard: (sees) => board?.text(sees), getNews: (sym) => newsText(Date.now(), sym), getNewsLine: newsLine, newsBlock, getCandles: (tf, sym) => (sym && sym !== 'XAUUSD' ? desk.sets(sym)?.[tf] ?? [] : scanner?.latest(tf) ?? []), getBars: (sym, tf) => (history ? history(tf, 300, sym) : Promise.resolve([])), runBacktest: (p, sym) => { const bt = backtestOf(sym); return bt ? bt.run(p) : Promise.reject(new Error('Backtests for this market need the live data key on this server.')); }, multiMarket: btcOn });
/** The small model on this machine (deploy/setup-lite.sh). Left out, everything is as before. */
const lite = env.LITE_URL?.trim() ? createLite({ url: env.LITE_URL.trim(), ...(env.LITE_KEY?.trim() ? { key: env.LITE_KEY.trim() } : {}), room: Number(env.LITE_ROOM) || undefined, words: Number(env.LITE_WORDS) || undefined, slots: Number(env.LITE_SLOTS) || undefined, perDay: Number(env.LITE_PER_DAY) || undefined, warm: [PLAN_SYSTEM], log }) : undefined;
/** Our own AI, when this server has a key. Without one, `analyst` still answers people who brought theirs. */
const ai = env.ANTHROPIC_API_KEY?.trim() ? analyst : undefined;
const backtest = bgProvider ? createBacktestService({ provider: bgProvider, chunk: 5000, pauseMs: 1000, file: resolve(env.TRADER_DATA || resolve(here, '../../../data'), 'xauusd-m15.csv'), workerFile: resolve(here, 'btWorker.mjs'), log }) : undefined;
const btcBacktest = btcOn && bgProvider ? createBacktestService({ provider: bgProvider, symbol: 'BTCUSD', file: resolve(dataBase, 'btcusd-m15.csv'), workerFile: resolve(here, 'btWorker.mjs'), log, chunk: 5000, pauseMs: 1000 }) : undefined;
/** Every market on one board, each checked on every closed 15-minute candle. */
const watched = (id: SymbolId) => !!market?.sourceOf(id);
const workerFile = resolve(here, 'btWorker.mjs');
const board = bgHistory && env.BOARD !== 'off' ? createBoard({
  history: bgHistory, settings, symbols: SYMBOL_IDS.filter(watched), events: extraNews, file: resolve(dataBase, 'board.json'), log,
  // After a start, every chart comes first; the long histories for the signals' records follow.
  wait: () => !!candleStore && candleStore.ready() < candleStore.size && process.uptime() < 15 * 60,
  external: (id) => (id === 'XAUUSD' ? { run: store.load().run, sets: scanner?.allSets() } : null), livePrice: (id) => ticks?.[id]?.latest()?.price ?? null,
  measure: (id, own) => { const year = id === 'BTCUSD' ? btcBacktest?.all?.() ?? [] : [], c = year.length > own.length ? year : own; return runBacktestWorker(workerFile, c, { days: 365, strategies: 'both', exit: 'managed' }, btMarketOf(id, c[c.length - 1]?.close)); },
  onCandles: (id, c) => { book.advance(c, id); },
  onSignal: (id, s) => { const text = `${s.direction === 'long' ? 'Buy' : 'Sell'} ${specOf(id).name} ${priceText(id, s.entryPrice)}`, body = `Stop ${priceText(id, s.stopLoss)}, target ${priceText(id, s.takeProfits[0]!)}`; void (async () => { const st = store.load(); if (!pushSender) return; for (const sub of [...st.subs]) if ((sub as { markets?: string[] }).markets?.includes(id)) { const r = await pushSender(sub, { ...(shutFor(sub, s.id) ? { title: `New signal on ${specOf(id).name}`, body: 'Open Fidxtrade to see it.' } : { title: text, body }), tag: `bwenge-${s.id}`, url: `${baseUrl}/?symbol=${id}` }).catch(() => 'error' as const); if (r === 'gone') { st.subs.splice(st.subs.indexOf(sub), 1); store.save(st); } } })(); },
}) : undefined;
boardRef.m15 = board?.candles;
/** Backtests for a market: gold and bitcoin on their year of history, the others on the candles the board keeps (about 7 weeks of forex, 9 months of a stock). */
const backtestOf = (sym?: string): BacktestApi | undefined => {
  if (!sym || sym === 'XAUUSD') return backtest; if (sym === 'BTCUSD') return btcBacktest; if (!board || !watched(sym)) return undefined; const all = () => board.candles(sym);
  return {
    all, status: () => { const c = all(); return { state: c.length >= 700 ? 'ready' : 'downloading', candles: c.length, from: c[0]?.time ?? null, to: c.length ? c[c.length - 1]!.time + TF_MS.M15 : null, days: c.length ? Math.round((c[c.length - 1]!.time - c[0]!.time) / 86_400_000) : 0 }; },
    candles: (days) => { const c = all(), from = (c[c.length - 1]?.time ?? 0) - Math.min(120, Math.max(1, days)) * 86_400_000; return c.filter((x) => x.time >= from).map((x) => [x.time / 1000, x.open, x.high, x.low, x.close]); },
    run: async (p) => { const q = normalizeParams(p), c = all(); if (!q) throw new Error('Bad settings.'); if (c.length < 700) throw new Error(`${specOf(sym).name} history is still loading. Try again in a minute.`); return runBacktestWorker(workerFile, c, q, btMarketOf(sym, c[c.length - 1]!.close)); },
  };
};
const everyTf = (id: SymbolId, b: BacktestApi): BacktestApi => (market ? anyTimeframe(b, id, (tf) => market.deep(id, tf), workerFile, undefined, market.deepDays(id, 'M15')) : b);
// The markets people open are also kept in a small cache for the AI.
const deskCache = new Map<string, { at: number; sets: CandleSet; run?: RunState; note?: string }>(), deskLoading = new Map<string, Promise<void>>(), deskError = new Map<string, string>();
/** A market's freshest candles and engine view: loaded for someone looking at it, or from the board that watches every market. */
const newer = (symbol: string): { sets: CandleSet; run?: RunState } | undefined => { const d = deskCache.get(symbol), sets = board?.sets(symbol), run = board?.run(symbol); return sets && run && (sets.M15?.at(-1)?.time ?? 0) >= (d?.sets.M15?.at(-1)?.time ?? 0) && /* after a restart the board still holds the view it had before */ run.updatedAt + 2 * TF_MS.M15 > (d?.run?.updatedAt ?? 0) ? { sets, run } : d; };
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
    if (!run) return `NO MARKET DATA for ${specOf(symbol).name}: ${err ?? (history ? 'the first load has not finished yet' : 'live data is off on this server (LIVE_DATA=off)')}. It retries on its own.`;
    if (c?.note) return `DATA IS DELAYED: the live load failed (${err ?? 'unknown error'}), so this uses ${c.note}. Say so, and do not plan an entry from it.`;
    if (open && age !== null && age > 3 * TF_MS[entryTf]) return `DATA IS ${untilText(age)} OLD${err ? ` (last error: ${err})` : ''}. Say so, and do not plan an entry from it.`;
    return undefined;
  },
};
// Every AI run is written down, and every person gets a simulated account that follows the engine's signals and the agent's plans, on gold and bitcoin.
const dataDir = resolve(env.TRADER_DATA || resolve(here, '../../../data'));
/** The state of a market over its timeframes, with the chances that were tested. The big candles are built from hours, as they were in the test. */
const states = createMarketMind({
  file: resolve(dataDir, 'market-mind.json'), models: FORECAST_MODELS, log, open: (sym) => statusFor(sym as SymbolId, Date.now()).open, name: (sym) => specOf(sym as SymbolId).name, digits: (sym) => specOf(sym as SymbolId).decimals,
  sets: async (sym, later) => { const get = later ? bgHistory : history; if (!get) return {}; const work = (c: Candle[]) => (sym === 'XAUUSD' ? c.filter((x) => ![0, 6].includes(new Date(x.time).getUTCDay())) : c), [m, h] = await Promise.all([get('M15', 700, sym as SymbolId), get('H1', 1500, sym as SymbolId)]); return { ...candleSets(work(h)), M15: work(m) }; },
  news: (sym) => { const e = news?.upcoming(5, Date.now(), specOf(sym as SymbolId).events)[0], min = e ? Math.round((e.time - Date.now()) / 60_000) : 999, f = mind?.fresh(sym); return f ? `News is out (${f.label}), so this move may be the news and not the chart` : e && min <= 240 ? `${e.title} comes in ${min < 90 ? `${min} minutes` : `${Math.round(min / 60)} hours`}. It can undo all of this` : null; },
});
/** The decision on any market, and everything it rests on: see thesis.ts. */
const decisions = history ? createThesisDesk({
  file: resolve(dataDir, 'decisions.json'), methods: METHODS, log, open: (sym) => statusFor(sym as SymbolId, Date.now()).open, price: (sym) => { const x = ticks?.[sym as SymbolId]?.latest(); return x && Date.now() - x.at < 300_000 ? x.price : undefined; },
  candles: async (sym, tf, limit, later) => { const own = tf === 'D1' ? undefined : setsOf(sym as SymbolId)?.[tf], last = own?.at(-1); if (own && last && own.length >= Math.min(limit, 250) && Date.now() - last.time < 2 * TF_MS[tf]) return own.slice(-limit); const c = await (later && bgHistory ? bgHistory : history)(tf, limit, sym as SymbolId); return sym === 'XAUUSD' && tf !== 'M15' ? c.filter((x) => ![0, 6].includes(new Date(x.time).getUTCDay())) : c; },
  around: (sym) => {
    const id = sym as SymbolId, sp = specOf(id), t = Date.now(), e = news?.upcoming(24, t, sp.events)[0], fresh = mind?.fresh(id), g = ['stocks', 'crypto'].includes(sp.group) ? {} : macro?.figures() ?? {}, fig = ([['cpi_yy', 'US prices up', '% in a year'], ['jobless', 'US jobless', '%'], ['nfp', 'New US jobs', ' thousand']] as const).flatMap(([k, a, b]) => { const p = g[k]?.at(-1); return p ? [`${a} ${p.value}${b} (${p.month})`] : []; });
    return { news: (newsRoom?.top(id, 3) ?? []).map((x) => ({ title: x.title, source: x.source, time: x.time })), fresh: fresh ? { label: fresh.label, way: fresh.way } : null, event: e ? { title: e.title, time: e.time } : null, calendar: !!news?.events().length, figures: fig, chances: states.held(id)?.chances ?? null };
  },
  onNew: (sym, l, frame) => { const n = book.renew(sym, l, frame); if (n) log(`breakout ${sym}: ${n} paper orders follow the new ${FRAME_NAME[frame]} candle`); }, follow: () => book.following(),
}) : undefined;
const decisionFor = async (u: string, sym: SymbolId, frame?: Frame) => { const a = book.standing(u), thesis = forAccount(await decisions!.get(sym, false, frame), a); return { thesis, waiting: a.trades.some((x) => x.symbol === sym && x.status === 'pending' && x.broken && x.frame === thesis.frame) }; };
/** What every answer about a market reads: one set of facts, on the candles of the person's chart. */
const factsFor = async (u: string, sym: SymbolId, chart: Timeframe = 'M15') => {
  const a = book.standing(u), sp = specOf(sym), from = market?.sourceOf(sym) === 'kraken' ? 'Kraken' : 'Hyperliquid', r = await decisions!.facts(sym, chart, { source: sp.group === 'crypto' ? from : `${from}, a contract that follows the real price`, ...mind?.reported(sym) }, (t) => forAccount(t, a));
  return { facts: r.facts, thesis: r.thesis, waiting: a.trades.some((x) => x.symbol === sym && x.status === 'pending' && x.broken && x.frame === r.thesis?.frame) };
};
/** Places the orders of a decision on a demo account, and only there. */
const placeDecision = async (u: string, sym: SymbolId, seen?: number[], frame?: Frame): Promise<{ result: string; error?: string }> => {
  const { thesis: t, waiting } = await decisionFor(u, sym, frame); if (waiting) return { result: 'duplicate', error: 'These orders are waiting already.' }; if (!t.legs.length) return { result: 'none', error: t.why }; if (seen && (seen.length !== t.legs.length || t.legs.some((l, i) => l.entry !== seen[i]))) return { result: 'changed', error: 'The levels just changed. Look at the new ones.' };
  const r = book.breakout(u, sym, t.legs, ctxNow(sym), t.frame); return Array.isArray(r) ? { result: 'ok' } : { result: r, error: r === 'full' ? 'Too many open orders.' : r === 'busy' ? `The AI has orders or a trade on ${specOf(sym).name} already. One at a time.` : 'Your demo account is too small for this stop.' };
};
/** Looks at every market a method may trade, and enters for the people who let the AI trade their demo account by itself. */
const decideAll = async () => {
  await decisions?.round(async () => { for (const u of book.users()) { if (u === 'bot' || !book.account(u).autoFollow.ai || access.limited(u)) continue; for (const sym of [...decisions.traded].sort((a, b) => Number(decisions.held(a)?.decision === 'wait') - Number(decisions.held(b)?.decision === 'wait'))) { /* what breaks now goes before what waits */ const h = decisions.held(sym); if (!h?.legs.length) continue; /* it is worked out again before anything is placed */ const r = await placeDecision(u, sym).catch(() => null); if (r?.result === 'ok') log(`breakout ${sym}: orders on the demo account of one person`); if (r?.result === 'full') break; } } });
};
if (decisions && env.DECISIONS !== 'off') { setTimeout(() => void decideAll(), 90_000); setInterval(() => void decideAll(), 15 * 60_000); }
if (bgHistory) { setTimeout(() => void states.tick(), 60_000); setInterval(() => void states.tick(), 10 * 60_000); }
const runlog = new RunLog(resolve(dataDir, 'agent-runs.jsonl'));
/** Answers that went wrong wait here for the owner's right one. */
const chatLearn = createChatLearn({ file: resolve(dataDir, 'chat-lessons.json'), log });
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
/** The candles of a market as a picture, with the trade or the level it is about. Nothing when the server holds no candles yet. */
const chartOf = (sym: string, o: { setup?: Setup; level?: number; candles?: Candle[]; tf?: string } = {}): Uint8Array | undefined => { const c = o.candles?.length ? o.candles : candlesOf(sym); if (c.length < 10) return undefined; const sp = specOf(sym); return svgToPng(renderSnapshotSvg({ candles: c, ...(o.setup ? { signal: o.setup } : { market: { title: sp.name, note: o.tf ?? entryTf, digits: sp.decimals, ...(o.level !== undefined ? { level: o.level } : {}) } }) })) ?? undefined; };
const planSetup = (sym: string, p: { direction: 'long' | 'short'; entry: number; stop: number; targets: readonly number[]; rr: number }, at: number): Setup => ({ symbol: sym, direction: p.direction, entryPrice: p.entry, stopLoss: p.stop, takeProfits: p.targets, riskReward: p.rr, time: at, timeframe: entryTf, digits: specOf(sym).decimals });
type OwnerMail = Omit<CardMail, 'chart'> & { png?: Uint8Array; /** When the title alone says too little in an inbox. */ subject?: string };
/** Every email to the owner, in the one card design. */
const mailTo = async (to: string[], { png, subject, ...m }: OwnerMail, stop?: string) => { if (!mail || !to.length) return false; const card: CardMail = { ...m, chart: !!png, link: m.link ?? { text: 'Open Fidxtrade', url: baseUrl } }; return mail({ to, subject: (subject ?? m.title).slice(0, 120), text: cardText(card), html: cardHtml(card), ...(png ? { png } : {}), ...(stop ? { stop } : {}) }).catch(() => false); };
const mailOwner = (m: OwnerMail) => mailTo(emailTo, m);
/** How a paper trade ended, as an email. */
const endedMail = (setup: Setup, outcome: string, r: number | null | undefined, why: string, png?: Uint8Array): OwnerMail => ({ title: outcome === 'sl' ? 'Stop hit' : outcome === 'tp' ? 'Target hit' : 'Not filled', subject: `${outcome === 'sl' ? 'Stop hit' : outcome === 'tp' ? 'Target hit' : 'Not filled'}: ${sideOf(setup)}`, sub: `${sideOf(setup, specOf(setup.symbol).name)}. Paper account`, ladder: setupSteps(setup), ...(typeof r === 'number' ? { big: `${r > 0 ? '+' : ''}${r}R`.replace('-', '\u2212') } : {}), tone: outcome === 'sl' ? 'down' : outcome === 'tp' ? 'up' : 'plain', rows: setupRows(setup), ...(why ? { words: why } : {}), png });
/** Push to the devices of the person the trade belongs to (all devices for the shared autopilot account), and email the owner about their own trades. */
const notifyUser = async (user: string, title: string, body: string, tag: string, card?: OwnerMail) => {
  const st = store.load(), mine = st.subs.filter((s) => user === 'system' || user === 'bot' || s.user === user || (!s.user && (user === 'owner' || user === 'local')));
  if (pushSender) for (const sub of mine) { if ((user === 'bot' || user === 'system') && shutFor(sub)) continue; // the bot's trades are signals too
    const r = await pushSender(sub, { title, body, tag, url: baseUrl }).catch(() => 'error' as const); if (r === 'gone') st.subs.splice(st.subs.indexOf(sub), 1); }
  if (card && (user === 'owner' || user === 'local' || user === 'system')) await mailOwner(card);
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
  remember(user, o); if (user === 'bot') recordLesson(o); if (user === 'bot' && o.tag === 'ifa') ifa?.ended(symbolOf(o), o.id, o.signal.direction, o.outcome === 'tp' || o.outcome === 'sl' || o.outcome === 'timeout' ? o.rNet ?? NaN : NaN); if (user === 'bot') botNote(symbolOf(o), `${o.tag ?? 'bot'}: ${o.signal.direction === 'long' ? 'buy' : 'sell'} ${o.signal.entryPrice} closed ${o.outcome === 'tp' ? 'at the target' : o.outcome === 'sl' ? 'at the stop' : o.outcome === 'timeout' ? 'on time' : o.outcome}, ${o.rNet}R ($${o.pnl}). ${o.why ?? ''}`); const sp = specOf(symbolOf(o)), dir = o.signal.direction === 'long' ? 'buy' : 'sell';
  const head = o.outcome === 'tp' ? `won ${o.rNet}R` : o.outcome === 'sl' ? `FAILED: stopped out ${o.rNet}R` : o.outcome === 'timeout' ? `closed on time ${o.rNet}R` : 'FAILED: never filled';
  log(`paper ${user}: ${sp.short} ${dir} ${o.signal.entryPrice} ${head}`);
  void notifyUser(user, `Fidxtrade · ${sp.short} ${dir} ${o.signal.entryPrice} ${head}`, (o.why ?? '').slice(0, 280), `paper-${o.id}`, o.outcome !== 'tp' && o.outcome !== 'timeout' && user !== 'bot' ? endedMail({ ...o.signal, symbol: symbolOf(o) }, o.outcome ?? '', o.rNet, o.why ?? '', chartOf(symbolOf(o), { setup: { ...o.signal, symbol: symbolOf(o) } })) : undefined);
  // The owner has had the email about a loss above. Everybody else, and a win, goes by their own switch.
  if (user !== 'bot' && user !== 'system' && o.outcome && o.outcome !== 'cancelled' && o.outcome !== 'manual' && !((user === 'owner' || user === 'local') && o.outcome !== 'tp' && o.outcome !== 'timeout')) planMail(user, symbolOf(o), () => { const s = { ...o.signal, symbol: symbolOf(o) }; return endedMail(s, o.outcome!, o.rNet, o.why ?? '', chartOf(symbolOf(o), { setup: s })); });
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
const book = new PaperBook(resolve(dataDir, 'paper.json'), { spread: settings.spread, slippage: 0.1, onClose, onOpen, onExit, onRefused, onRefuse: (u, text) => void notifyUser(u, 'Fidxtrade · order not opened', text, `refused-${Date.now()}`, { title: 'Order not opened', rows: [{ label: 'Account', value: 'Paper' }], words: text }) });
// Finished trades from before the memory existed are learned once.
{ let n = 0; for (const u of book.users()) for (const o of book.account(u).orders) if (o.status === 'closed' && o.outcome && o.outcome !== 'cancelled' && !journal.has(o.id) && remember(u, o)) n++; if (n) log(`trade memory: ${n} earlier trade${n > 1 ? 's' : ''} learned`); }
/** Longs and shorts people draw on the chart: followed, ended at the stop or the target, and kept. */
/** The newest candles there are, with the one that is being made: from the stream, or fetched while the stream is not ready. */
const justNow = new Map<string, { at: number; c: Candle[] }>(), streamed = (sym: string) => candleStore?.get(sym as SymbolId, entryTf, 200) ?? [];
const freshOf = (sym: string): Candle[] => { const b = streamed(sym); if (b.length) return b; const a = candlesOf(sym), f = justNow.get(sym)?.c ?? []; return f.length && f.at(-1)!.time >= (a.at(-1)?.time ?? 0) ? f : a; };
const freshen = async (sym: string) => { if (!bgHistory || streamed(sym).length || Date.now() - (justNow.get(sym)?.at ?? 0) < 15_000 || !statusFor(sym as SymbolId, Date.now()).open) return; try {
  // History may hold closed candles only: the one that is being made is put together from minutes.
  const get = history ?? bgHistory, [c, m] = await Promise.all([get(entryTf, 100, sym as SymbolId), get('M1', 30, sym as SymbolId)]), from = (c.at(-1)?.time ?? 0) + barMs, now = m.filter((x) => x.time >= from); justNow.set(sym, { at: Date.now(), c: now.length ? [...c, { time: Math.floor(now[0]!.time / barMs) * barMs, open: now[0]!.open, high: Math.max(...now.map((x) => x.high)), low: Math.min(...now.map((x) => x.low)), close: now.at(-1)!.close, volume: now.reduce((n, x) => n + (x.volume ?? 0), 0) }] : c });
} catch { /* the next look tries again */ } };
const drawn = createDrawn({ file: resolve(dataDir, 'drawn.json'), candles: freshOf, barMs, log, onEnd: (u, d, e) => {
  const sp = specOf(d.symbol), how = e.how === 'target' ? `reached the target, +${e.r}R` : e.how === 'stop' ? `hit the stop, ${e.r}R` : `taken off by you at ${e.r > 0 ? '+' : ''}${e.r}R`, title = `The ${d.side} you drew on ${sp.name} ${how}`;
  people.add({ user: u, kind: 'exit', symbol: d.symbol as SymbolId, tf: entryTf, price: priceOf(d.symbol), title, candles: candlesOf(d.symbol), trade: { orderId: `drawn-${d.id}`, direction: d.side, entry: d.entry, stop: d.stop, target: d.target, time: d.at, source: 'drawn', outcome: e.how === 'target' ? 'tp' : e.how === 'stop' ? 'sl' : 'manual', r: e.r } });
  if (e.how === 'removed') return; const text = `${title}. I took it off the chart and kept it in Memory.`; people.talk(u, { symbol: d.symbol as SymbolId, question: '', answer: text, chat: true, first: true }); void notifyUser(u, `Fidxtrade · ${sp.name}`, text, `drawn-${d.id}`);
} });
setInterval(() => void Promise.all(drawn.symbols().map(freshen)).then(() => drawn.tick()), 20_000);
/** What somebody planned: the orders that wait or are open, and the last plan of the AI when no order follows it. */
const plansOf = (u: string): Planned[] => {
  const a = book.account(u), out: Planned[] = a.orders.filter((x) => (x.status === 'pending' || x.status === 'open') && x.source !== 'bot').map((x) => { const sym = symbolOf(x), long = x.signal.direction === 'long'; return { id: x.id, symbol: sym, name: specOf(sym).name, side: long ? 'long' as const : 'short' as const, entry: x.signal.entryPrice, stop: x.signal.stopLoss, target: x.signal.takeProfits[0]!, state: x.status === 'open' ? 'open' as const : 'waiting' as const, ...(x.stop ? { breakout: true } : {}), at: x.createdAt }; });
  const l = a.lastPlan, p = l?.plan; if (l && p && Date.now() - l.at < 3 * 86_400_000 && !a.orders.some((x) => x.createdAt >= l.at - 60_000 && x.signal.direction === p.direction && Math.abs(x.signal.entryPrice - p.entry) < 1e-9)) { const sym = l.symbol ?? 'XAUUSD'; out.push({ id: `plan-${l.at}`, symbol: sym, name: specOf(sym).name, side: p.direction, entry: p.entry, stop: p.stop, target: p.targets[0]!, state: 'idea', at: l.at }); }
  for (const d of drawn.of(u)) out.push({ id: `drawn-${d.id}`, symbol: d.symbol, name: specOf(d.symbol).name, side: d.side, entry: d.entry, stop: d.stop, target: d.target, state: d.state, drawn: true, ...(d.breakout ? { breakout: true } : {}), at: d.made });
  return out;
};
/** The AI follows those plans and writes first, in the chat and on the phone. */
planTalk = createPlanTalk({ price: (sym) => (statusFor(sym as SymbolId, Date.now()).open ? livePrice(sym) : null), ready: (sym) => !desk.note(sym), next: (sym) => planNow({ run: desk.run(sym), candles: candlesOf(sym), hours: setsOf(sym as SymbolId)?.H1, digits: specOf(sym).decimals, cost: specOf(sym).spread + specOf(sym).slippage, open: statusFor(sym as SymbolId, Date.now()).open, blocked: newsBlock(Date.now(), sym as SymbolId) ?? (desk.note(sym) ? 'My picture of this market is not fresh enough to plan on.' : undefined) }), keep: (u, sym, plan) => book.setPlan(u, sym, plan, plan ? ctxNow(sym, plan.reason) : undefined), bias: (sym) => (desk.note(sym) ? undefined : desk.run(sym)?.bias) as 'up' | 'down' | 'range' | undefined, name: (sym) => specOf(sym).name, shift: (sym) => states.held(sym)?.state.shift ?? null, file: resolve(dataDir, 'plantalk.json'), users: () => [...new Set([...book.users(), ...drawn.users()])].filter(keepsMemory), ...(mind ? { news: (sym: string) => mind.fresh(sym) } : {}), plans: plansOf, candles: candlesOf, ...(bgHistory ? { history: (sym) => bgHistory('M15', 3000, sym as SymbolId) } : {}), barMs, digits: (sym) => specOf(sym).decimals, log, speak: (u, p, w) => {
  people.talk(u, { symbol: p.symbol as SymbolId, question: '', answer: w.text, chat: true, first: true }); if (w.loud) void notifyUser(u, `Fidxtrade · ${p.name}`, (w.note ?? w.text.replace(/\*\*[^]*?\n\n/, '')).replace(/\s+/g, ' ').slice(0, 280), `plan-${p.id}`);
  if (['reach', 'change', 'new', 'flip', 'in'].includes(w.key)) planMail(u, p.symbol as SymbolId, () => planCard(u, p, w));
} });
/** The markets of plans, looked at as soon as a candle can have closed. Orders keep their own, slower round. */
let feeding = false; const feedPlans = async () => { if (feeding || !planTalk) return; feeding = true; try { for (const sym of planTalk.symbols()) { if (!isOpenFor(sym, Date.now())) continue; try { if (sym !== 'XAUUSD') await refreshFeed(sym); if (desk.note(sym)) await desk.warm(sym as SymbolId); } catch (e) { log(`plan feed ${sym} failed: ${(e as Error).message}`); } } } finally { feeding = false; } };
setInterval(() => { void feedPlans(); planTalk?.tick(); }, 20_000); setInterval(() => { for (const sym of book.watching()) { const x = ticks?.[sym]?.latest(); if (x && Date.now() - x.at < 60_000) try { book.live(sym, x.price, barMs); } catch (e) { log(`paper price ${sym}: ${(e as Error).message}`); } } }, 500); setInterval(() => planTalk?.reach(), 5_000);
/** Demo trades people confirm from the email. It is given the paper account, and no way to a broker. */
const confirm = createMailConfirm({ file: resolve(dataDir, 'mail-offers.json'), baseUrl, log, price: (sym) => livePrice(sym), closed: (u) => !!accounts?.closed(u), paper: (u, x) => paper.order(u, { ...x, from: 'ai', symbol: x.symbol as SymbolId }), taken: (f) => { const l = book.account(f.user).lastPlan; if (l && l.plan.entry === f.entry && (l.symbol ?? 'XAUUSD') === f.symbol) book.setPlan(f.user, f.symbol, null); people.talk(f.user, { symbol: f.symbol as SymbolId, question: '', answer: `You confirmed the ${f.name} ${f.side === 'long' ? 'buy' : 'sell'} from your email. It is on your demo account, with the stop at ${f.stop.toFixed(f.digits)} and the target at ${f.target.toFixed(f.digits)}.`, chat: true, first: true }); } });
/** An email to somebody about their own plan or trade, when they switched those on. */
function planMail(u: string, sym: SymbolId, card: () => OwnerMail) { void mailAlerts?.plan(u, sym, card); }
function planCard(u: string, p: Planned, w: Say): OwnerMail {
  // After a change the new plan is the one that counts, and it is the one that is kept.
  const l = book.account(u).lastPlan, now = (w.key === 'change' || w.key === 'new') && l && (l.symbol ?? 'XAUUSD') === p.symbol && p.state === 'idea' ? { side: l.plan.direction, entry: l.plan.entry, stop: l.plan.stop, target: l.plan.targets[0]! } : p, none = w.key === 'change' && (now as unknown) === p, sp = specOf(p.symbol), words = w.text.replace(/\*\*(?:Buy|Sell) [^\n]+\n(?:- [^\n]+\n?)+/g, '').replace(/^\*\*[^*]+\*\*\s*/, '').replace(/\*\*/g, '').replace(/ ?Say "do it"[^\n]*/g, '').replace(/Nothing is open yet\./, 'Nothing is open yet. Confirm it and it opens on your demo account.').trim();
  const setup = planSetup(p.symbol, { direction: now.side, entry: now.entry, stop: now.stop, targets: [now.target], rr: Math.abs(now.target - now.entry) / Math.max(1e-9, Math.abs(now.entry - now.stop)) }, Date.now()), title = w.key === 'reach' ? `${sp.name} is at your entry` : w.key === 'change' ? (none ? `${sp.name} plan is off` : `${sp.name} plan changed`) : w.key === 'new' ? `New ${sp.name} entry` : w.key === 'in' ? `Your ${sp.name} trade is open` : `${sp.name} turned against you`;
  return { title, subject: w.key === 'reach' ? `Confirm? ${sideOf(setup, sp.name)} at ${priceText(sp.id, now.entry)}` : title, tone: now.side === 'long' ? 'up' : 'down', sub: `${none ? 'Was: ' : ''}${sideOf(setup, sp.name)}. Demo account`, ladder: setupSteps(setup), rows: [...setupRows(setup), ...(w.key === 'reach' ? [{ label: 'Why', value: l?.plan.reason ?? '' }].filter((x) => x.value) : [])], words, png: chartOf(p.symbol, { setup }), link: w.key === 'reach' ? { text: 'Confirm on demo', url: confirm.link({ user: u, symbol: p.symbol, name: sp.name, side: now.side, entry: now.entry, stop: now.stop, target: now.target, digits: sp.decimals }) } : { text: 'Open the chart', url: `${baseUrl}/?symbol=${sp.id}` } };
}
/** Hours and days that orders were measured with, while a market's own history still loads. */
const orderBars = new Map<string, { at: number; sets: Partial<Record<'H1' | 'D1', Candle[]>> }>();
const paper: PaperApi = {
  snapshot: (u) => book.snapshot(u, livePrice),
  follow: (u, id) => {
    const gold = store.load().run?.log.find((x) => x.signal.id === id)?.signal, hit = gold ? { symbol: 'XAUUSD', signal: gold } : board?.find(id) ?? [...deskCache].flatMap(([symbol, d]) => (d.run?.log ?? []).filter((x) => x.signal.id === id).map((x) => ({ symbol, signal: x.signal })))[0], c = hit && lastCandleOf(hit.symbol); if (!hit || !c) return 'nodata'; if (!isActive(hit.signal)) return 'closed';
    const r = book.follow(u, 'engine', hit.signal, c.time, ctxNow(hit.symbol, hit.signal.reasons[0])); return typeof r === 'string' ? r : 'ok'; },
  followPlan: (u, seen) => { if (seen && !book.isLastPlan(u, seen)) return 'changed'; const sym = book.lastPlanSymbol(u); const r = book.followLastPlan(u, lastCandleOf(sym), entryTf, barMs); return typeof r === 'string' ? r : 'ok'; },
  cancel: (u, id) => { const o = book.account(u).orders.find((x) => x.id === id), ok = book.cancel(u, id, livePrice); if (ok && o && o.status === 'closed' && o.outcome === 'manual') remember(u, o); return ok; },
  order: async (u, req) => {
    // An order needs the price of now, the last candles, and the usual size of an hour and a day. The rest of the market's history loads behind it: nobody waits for that.
    const sym = req.symbol ?? 'XAUUSD', had = orderBars.get(sym), sized = had && Date.now() - had.at < 3_600_000 ? had.sets : {}; if (sym !== 'XAUUSD') { const c = lastCandleOf(sym), rest = () => void desk.warm(sym).catch(() => {}).then(() => refreshFeed(sym)).catch(() => {}); if (!!c && Date.now() - c.time < 3_600_000 && candlesOf(sym).length > 14 && (['H1', 'D1'] as const).every((f) => setsOf(sym)?.[f]?.length || sized[f])) rest(); else { if (history) await Promise.allSettled([history(entryTf, 100, sym).then((x) => { feed.set(sym, { at: Date.now(), c: x }); book.advance(x, sym); }), ...(['H1', 'D1'] as const).filter((f) => !setsOf(sym)?.[f]?.length).map(async (f) => { sized[f] = await history(f, 60, sym); })]); orderBars.set(sym, { at: Date.now(), sets: sized }); rest(); } }
    const t = Date.now(), live = ticks?.[sym]?.latest()?.price, c = lastCandleOf(sym); if (!c) return { result: 'nodata', error: 'No market data yet.' }; const a = atrOf(candlesOf(sym), 14), atr = a.length ? a[a.length - 1]! : c.close * 0.0015;
    const wide = Math.max(0, ...(['H1', 'D1'] as const).map((f) => { const x = setsOf(sym)?.[f] ?? sized[f] ?? []; return x.length > 14 ? atrOf(x, 14).at(-1)! : 0; }));
    const v = validateOrder(req, { price: live ?? c.close, atr, ...(wide ? { hour: wide } : {}), digits: specOf(sym).decimals, open: statusFor(sym, t).open, minRR: req.from === 'ai' ? 1.5 : 0 }); const what = `Your ${req.from === 'ai' ? 'confirmed AI' : 'manual'} ${specOf(sym).name} ${req.direction === 'short' ? 'sell' : 'buy'} order`; if (!v.ok) { book.noteRefusal(u, `${what} was refused: ${v.error}`); return { result: 'invalid', error: v.error }; }
    if (req.from === 'ai') {
      // Confirming the same idea again would only double the loss when it is wrong.
      const twice = book.twice(u, sym, v.order); if (twice === 'same') return { result: 'ok' }; if (twice) { book.noteRefusal(u, `${what} was refused: ${twice}`); return { result: 'busy', error: twice }; }
    }
    if (v.order.wait) { const r = book.waitFor(u, { ...v.order, source: req.from === 'ai' ? 'ai' : 'manual', symbol: sym }, c, entryTf, barMs, ctxNow(sym)); if (typeof r !== 'string' || r === 'duplicate') return { result: 'ok' }; /* the same order is waiting already */ const error = r === 'full' ? 'Too many open orders.' : 'That size risks more than 5% of the account.'; book.noteRefusal(u, `${what} was refused: ${error}`); return { result: r, error }; }
    const r = book.openMarket(u, { source: req.from === 'ai' ? 'ai' : 'manual', direction: v.order.direction, lots: v.order.lots, entry: v.order.entry, stop: v.order.stop, target: v.order.target, rr: v.order.rr, symbol: sym, ...(live !== undefined ? { inside: Math.floor(t / barMs) * barMs } : {}) }, c.time, ctxNow(sym)); if (typeof r !== 'string') { ifaHear(u, sym); return { result: 'ok' }; } const error = r === 'full' ? 'Too many open orders.' : 'That size risks more than 5% of the account.'; book.noteRefusal(u, `${what} was refused: ${error}`); return { result: r, error };
  }, ...(decisions ? { decision: decisionFor, decide: placeDecision, decisions: () => ({ markets: decisions.board(), turns: decisions.turns(undefined, 30) }) } : {}), auto: (u, p) => book.setAuto(u, p), teach: (u, on) => book.setTeach(u, on), reset: (u) => book.reset(u), onAiPlan: (u, plan, sym = 'XAUUSD') => { book.aiPlan(u, plan, lastCandleOf(sym), entryTf, barMs, sym, ctxNow(sym, plan.reason)); },
};
/** Auto-follow: every person with engine auto-follow on gets each new live engine signal of that market as a paper order (the bot account trades for itself). */
const followEngine = (sym: string, run: RunState, time: number) => {
  for (const u of book.users()) { if (u === 'bot') continue; const a = book.account(u); if (!a.autoFollow.engine || access.limited(u)) continue; for (const l of run.log) if (l.source === 'live' && isActive(l.signal) && l.signal.time >= a.createdAt - barMs && !a.orders.some((o) => o.signal.id === l.signal.id)) book.follow(u, 'engine', l.signal, time, ctxNow(sym as SymbolId, l.signal.reasons[0])); }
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
        if (e && e.outcome !== 'tp' && failed++ < 3) await notifyUser(r.user, `Fidxtrade · ${specOf(sym).short} ${plan.direction === 'long' ? 'buy' : 'sell'} ${plan.entry} ${e.outcome === 'sl' ? `FAILED ${e.r}R` : 'never filled'} (recorded)`, e.why.slice(0, 280), `rebuilt-${e.id}`, endedMail(planSetup(sym, plan, r.at), e.outcome, e.r, e.why, chartOf(sym, { setup: planSetup(sym, plan, r.at) })));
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
  const want = new Set<string>(); for (const u of book.users()) for (const o of book.account(u).orders) if ((o.status === 'pending' || o.status === 'open') && symbolOf(o) !== 'XAUUSD') want.add(symbolOf(o)); for (const sym of drawn.symbols()) if (sym !== 'XAUUSD') want.add(sym);
  for (const sym of want) { try { await refreshFeed(sym); } catch (e) { log(`paper feed ${sym} failed: ${(e as Error).message}`); } }
};

// ── The AI bot: trains a model per market and trades a demo account by itself (paper money only). ──
interface BotState { /** Since when real orders follow the risk manager. */ ruled?: number; setups: StopSetup[]; /** The account at the broker that real money uses. */ where?: Where; lastBreak: Record<string, number>; config: BotConfig; lastBar: Record<string, number>; activity: Array<{ at: number; symbol: string; text: string; /** About the owner's own broker account: shown to them alone. */ own?: boolean }>; lastSkip: Record<string, string> }
// A person's own MetaTrader 5: it sends in what it sees, and takes the live signals of the markets it has.
const broker = createBroker({ onOrder: (u, x, a) => { log(`order ${x.id} ${x.do} ${x.real ? 'real' : 'demo'}: ${x.state}`); receipt(u, x, a); }, file: resolve(dataDir, 'broker.json'), calls: (u) => (board?.rows() ?? []).flatMap((r) => (r.signal && r.open && access.sees(u, r.signal.id) ? [{ id: r.signal.id, symbol: r.id, name: specOf(r.id).name, long: r.signal.direction === 'long', entry: r.signal.entry, stop: r.signal.stop, target: r.signal.targets[0]!, ref: r.price }] : [])) });
/** Accounts at brokers with cTrader, by signing in there. Needs an app at cTrader: see deploy/README.md. */
const ctrader = env.CTRADER_CLIENT_ID?.trim() && env.CTRADER_CLIENT_SECRET?.trim() ? createCtrader({ id: env.CTRADER_CLIENT_ID.trim(), secret: env.CTRADER_CLIENT_SECRET.trim(), back: `${baseUrl}/broker/ctrader/back`, file: resolve(dataDir, 'ctrader.json'), broker, log }) : undefined;
const botFile = resolve(dataDir, 'bot.json');
/** The learning loop: lessons from every finished trade (real and shadow), the rulebook, the tournament of variants and the diary. BOT_LEARNING=off keeps the champion and the rules fixed (lessons are still written). */
const learning = new Learning(resolve(dataDir, 'learning.json'));
const learnOn = env.BOT_LEARNING !== 'off';
const champion = () => (learnOn ? learning.champion() : CHAMPION);
let bot: BotState = { setups: [], lastBreak: {}, config: { ...DEFAULT_BOT }, lastBar: {}, activity: [], lastSkip: {} };
try { const j = JSON.parse(readFileSync(botFile, 'utf8')) as Partial<BotState>; bot = { setups: Array.isArray(j.setups) ? j.setups : [], ...(j.where ? { where: j.where } : {}), ...(typeof j.ruled === 'number' ? { ruled: j.ruled } : {}), lastBreak: j.lastBreak ?? {}, config: { ...DEFAULT_BOT, ...j.config, stops: cleanBreakout(j.config?.stops), brains: { ...DEFAULT_BOT.brains, ...j.config?.brains } }, lastBar: j.lastBar ?? {}, activity: Array.isArray(j.activity) ? j.activity : [], lastSkip: j.lastSkip ?? {} }; } catch { /* first start */ }
if (env.BOT === 'off') bot.config.on = false;
const saveBot = () => { try { const tmp = `${botFile}.tmp`; writeFileSync(tmp, JSON.stringify(bot), { mode: 0o600 }); renameSync(tmp, botFile); } catch { /* kept in memory */ } };
const botNote = (symbol: string, text: string, own = bot.config.mode === 'real') => { bot.activity = [...bot.activity, { at: Date.now(), symbol, text: text.slice(0, 300), ...(own ? { own } : {}) }].slice(-120); saveBot(); };
{ const a = book.account('bot'); if (a.autoFollow.engine || a.autoFollow.ai) book.setAuto('bot', { engine: false, ai: false }); } // the bot decides itself; it never auto-copies
const BOT_MARKETS: SymbolId[] = btcOn ? ['XAUUSD', 'BTCUSD'] : ['XAUUSD'];
const lastOutlook: Record<string, { at: number; outlook: Outlook | null }> = {};
/** Trains (or retrains) a market's model on its move book. Cheap when nothing changed; `force` refits now. Returns false when there is too little data. */
const train = (sym: string, force = false) => { const { moves } = booksOf(sym); if (moves.size() < 400) return false; const t0 = Date.now(), before = predictors[sym]!.info()?.trainedAt; const live = learnOn ? learning.liveRecords(3, sym) : []; predictors[sym]!.fit(live.length ? [...moves.all(), ...live] : moves.all(), force ? `force:${t0}` : `${moves.size()}:${moves.info().builtAt}:${live.length}`); const after = predictors[sym]!.info(); if (after && after.trainedAt !== before) log(`model ${sym} trained on ${after.samples} entries in ${Date.now() - t0} ms (buy ${after.quality.buy.verdict}, sell ${after.quality.sell.verdict})`); if (after && after.trainedAt !== before) { models.note({ id: `price:${sym}`, score: skill(after.quality), base: 0.5, n: after.samples, better: false }); } return true; };
/** The IFA brain, from the file next to the server. The site runs the same without it. */
const ifa = (() => { const file = resolve(here, '../brain/ifa-brain.bin'); if (env.IFA_BRAIN === 'off' || !existsSync(file)) return null; try { const b = new IfaBrain({ file, workerFile: resolve(here, 'ifaWorker.mjs'), dir: dataDir, log, onLearn: (s) => ifaStep(s) }); log(`IFA brain ready: ${(b.about.parameters / 1e6).toFixed(1)} million parameters`); return b; } catch (e) { log(`IFA brain failed: ${(e as Error).message}`); return null; } })();
/** The longest run of 15-minute candles of a market: the stored year and the latest ones. */
const ifaCandles = (sym: string, recent: Candle[]): Candle[] => { const stored = (sym === 'BTCUSD' ? btcBacktest : backtest)?.all?.() ?? [], from = recent[0]?.time ?? Infinity; return [...stored.filter((c) => c.time < from), ...recent]; };
/** Fifteen-minute candles of any market, enough for one thought. */
const ifaBars = async (sym: SymbolId): Promise<Candle[]> => { const c = history ? await history('M15', 1500, sym) : []; return ifaCandles(sym, c.filter((x) => x.time + 900_000 <= Date.now())); };
/** People's paper trades show it where to look. It keeps the market and the candle, never who; at most 20 a day from one person, so nobody steers it alone. */
const ifaToday = { day: 0, n: new Map<string, number>() }, ifaHear = (user: string, sym: SymbolId) => { if (!ifa || book.account(user).teach === false) return; const day = Math.floor(Date.now() / 86_400_000); if (ifaToday.day !== day) { ifaToday.day = day; ifaToday.n.clear(); } const n = ifaToday.n.get(user) ?? 0; if (n >= 20) return; ifaToday.n.set(user, n + 1); ifa.heard(sym, Date.now()); void ifaBars(sym).then((c) => ifa.learn(sym, c)).catch((e) => log(`IFA brain ${sym} could not learn: ${(e as Error).message}`)); };
/** What it would draw on this market now. One thought for each new candle, shared by everyone who looks. */
const ifaTried = new Map<string, number>(), ifaIdea = async (sym: SymbolId) => { if (!ifa || !statusFor(sym, Date.now()).open) return null; const slot = Math.floor(Date.now() / 900_000); if (ifaTried.get(sym) !== slot) { ifaTried.set(sym, slot); try { await ifa.look(sym, await ifaBars(sym)); } catch (e) { log(`IFA brain ${sym}: ${(e as Error).message}`); } } return ifa.idea(sym); };
/** Every market gets its lesson once a day, one every twenty minutes, whoever looks: the brain learns on the server without anybody asking. IFA_LEARN=off stops it. */
const ifaRound = async () => {
  if (!ifa || !bgHistory || env.IFA_LEARN === 'off') return; const due = SYMBOL_IDS.filter((s) => market!.sourceOf(s) && !(BOT_MARKETS as string[]).includes(s)).map((s) => [s, Math.max(ifa.info(s).learnedAt, ifaTaught.get(s) ?? 0)] as const).filter(([, t]) => Date.now() - t > 86_400_000).sort((a, b) => a[1] - b[1])[0]; if (!due) return;
  const [s] = due; ifaTaught.set(s, Date.now()); try { const c = (await bgHistory('M15', 1500, s)).filter((x) => x.time + 900_000 <= Date.now()); await ifa.learn(s, ifaCandles(s, c)); } catch (e) { log(`IFA brain ${s} could not learn: ${(e as Error).message}`); }
}, ifaTaught = new Map<string, number>();
const ifaLook = async (sym: string, m15: Candle[]): Promise<MarketView['ifa']> => { if (!ifa || !bot.config.brains.ifa) return undefined; try { const c = ifaCandles(sym, m15), v = await ifa.look(sym, c); void ifa.learn(sym, c).catch((e) => log(`IFA brain ${sym} could not learn: ${(e as Error).message}`)); return v ?? `Needs more candle history (${c.length} so far).`; } catch (e) { return `Could not think: ${(e as Error).message}`; } };
/** The trend brain: weeks-long moves of the coins, in a paper book of its own. The site runs the same without its file. */
const trend = (() => { const model = readMoves(resolve(here, '../brain/trend.json')); if (!market || !model || env.TREND_BRAIN === 'off') return null; return new TrendDesk({ file: resolve(dataDir, 'trend.json'), model, candles: (symbol, timeframe, limit) => market.archive.history({ symbol, timeframe, to: Date.now(), limit }), on: () => bot.config.on && bot.config.brains.trend, note: (s, text) => { botNote(s, text, false); log(`bot ${text}`); }, log, onLearn: (l, n) => models.note({ id: 'trend', score: l.score, base: l.plain, n, better: !!l.w }) }); })();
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
const todayR = () => { const day = new Date().toISOString().slice(0, 10); return book.account('bot').orders.filter((o) => o.status === 'closed' && o.closedAt && new Date(o.closedAt).toISOString().slice(0, 10) === day).reduce((a, o) => a + (o.rNet ?? 0) * (o.stop?.part ?? 1), 0); };
// ── The bot's second way in: buy stops and sell stops outside a quiet range. Same bot, same views, same limits; breakout.ts decides and pending.ts carries out. ──
const stopsDesk = createPendingDesk({ book, broker, setups: bot.setups, save: saveBot, real: () => env.REAL_MONEY !== 'off', note: botNote, tell: (title, body, tag, user) => void notifyUser(user ?? 'bot', title, body, tag), hold: (d, mine, x) => risk.hold(d, mine, x) });
/** One set of fixed rules over every trade the AI takes by itself: on paper now, and in front of the bot's real orders once it has passed and the owner said yes. See risk.ts. */
const risk = createRisk({ file: resolve(dataBase, 'risk.json'), log, feed: () => [...(standing?.calls() ?? []).map((c) => ({ id: `watch:${c.symbol}:${c.at}`, way: c.strength, symbol: c.symbol, side: c.side, at: c.at, ...(c.end !== undefined && c.r !== undefined ? { end: c.end, r: c.r } : {}) })),
  ...book.account('bot').orders.flatMap((x) => { const at = x.stop ? x.stop.filledAt : x.createdAt; return at && (x.status === 'open' || (x.status === 'closed' && x.outcome !== 'expired' && x.rNet !== undefined)) ? [{ id: `bot:${x.id}`, way: x.stop ? STOPS : `bot-${x.tag ?? 'other'}`, symbol: symbolOf(x), side: x.signal.direction, at, ...(x.status === 'closed' ? { end: x.closedAt ?? at, r: x.rNet! } : {}) }] : []; })],
  days: (s) => { const x = setsOf(s as SymbolId); return x ? (standing?.full(s, x) ?? x).D1 : undefined; }, kin: (a, b) => specOf(a).group === specOf(b).group, real: () => stopsDesk.results(), switch: { get: () => bot.ruled ?? null, set: (at) => { if (at === null) delete bot.ruled; else bot.ruled = at; saveBot(); } }, market: (s) => specOf(s).name, name: (w) => ({ strong: 'Own trades, strong', weak: 'Own trades, weak', [STOPS]: 'Bot, buy and sell stops', 'bot-model': 'Bot, model', 'bot-engine': 'Bot, engine', 'bot-ifa': 'Bot, patterns' })[w] ?? 'Bot, other' });
const riskTick = () => { try { risk.tick(); } catch (e) { log(`risk manager: ${(e as Error).message}`); } }; setTimeout(riskTick, 20_000); setInterval(riskTick, 60_000);
const riskText = () => { const v = risk.view(), one = (r: typeof v.with) => `${r.n} closed trades, ${r.gain.toFixed(1)}% in all, deepest fall ${r.drop.toFixed(1)}%`; return `Risk manager (fixed rules, on paper${v.real.on ? ', and in front of real orders' : ''}): ${v.rules.trade}% a trade, ${v.rules.bet}% for trades that move together, stops at ${v.rules.day}% lost in a day or ${v.rules.week}% in a week. With the rules: ${one(v.with)}. Without: ${one(v.without)}.`; };
for (const m of BOT_MARKETS) ticks?.[m]?.subscribe((t) => stopsDesk.tick(m, t.price, t.at, t.spread));
const livePrice = (sym: string): number | null => ticks?.[sym]?.latest()?.price ?? priceOf(sym), botR = () => (bot.config.mode === 'real' ? stopsDesk.todayR() : todayR());
/** The AI's word on a setup, from the service the app already uses. It can only refuse a plan or make it smaller, and has a number of questions a day. */
const stopsAi = env.ANTHROPIC_API_KEY?.trim() && env.BOT_AI_CALLS !== '0' ? createClaude({ apiKey: env.ANTHROPIC_API_KEY.trim(), model: env.BOT_AI_MODEL?.trim() || 'claude-haiku-5-5', ...(env.ANTHROPIC_BASE_URL ? { baseUrl: env.ANTHROPIC_BASE_URL } : {}), log }) : undefined;
const aiUse = { day: '', n: 0 };
const word = async (plans: BreakoutPlan[], v: BreakView, minutes: number) => {
  const day = new Date().toISOString().slice(0, 10); if (aiUse.day !== day) Object.assign(aiUse, { day, n: 0 }); if (!stopsAi || aiUse.n >= Number(env.BOT_AI_CALLS || 48)) return null; aiUse.n++;
  const c = ctxNow(v.symbol), o = v.outlook, facts = [`Session: ${c.session ?? sessionOf(v.now)}. Trend: ${c.bias ?? 'unclear'}. Market type: ${c.regime ?? 'unclear'}.`, ...(o ? [`Model: buy ${Math.round(o.buy.chance * 100)}% (usually ${Math.round(o.buy.base * 100)}%), sell ${Math.round(o.sell.chance * 100)}% (usually ${Math.round(o.sell.base * 100)}%); on newer data it is ${o.quality.buy.verdict} for buys, ${o.quality.sell.verdict} for sells.`] : []), ...(v.caution?.reasons.length ? [`Care: ${v.caution.reasons.join(', ')}.`] : []), `Last closes: ${v.candles.slice(-12).map((x) => x.close).join(', ')}.`];
  try { return await judge(stopsAi, plans, facts, minutes, AbortSignal.timeout(25_000)); } catch (e) { log(`bot judge failed: ${(e as Error).message}`); return null; }
};
const stopsView = (sym: string): { v: BreakView; block: string | null; open: boolean; problem?: string } | string => {
  const cfg = paced(bot.config.stops), t = Date.now(), ms = TF_MS[cfg.tf], spec = specOf(sym), candles = (candleStore?.get(sym, cfg.tf, 200) ?? botSets(sym)?.[cfg.tf] ?? []).filter((c) => c.time + ms <= t).slice(-200), tick = ticks?.[sym]?.latest(), last = candles.at(-1); if (!last) return `No ${cfg.tf} candles yet.`;
  const a = atrOf(candles, 14), q = bot.config.mode === 'real' && bot.where ? broker.price(bot.where.user, bot.where.account, sym) : null, care = cautionNow(sym, a);
  return { open: statusFor(sym, t).open, ...(sym === 'XAUUSD' && desk.note(sym) ? { problem: desk.note(sym)! } : {}), block: cfg.news ? newsBlock(t) : null, v: { symbol: sym, price: tick?.price ?? last.close, spread: q ? q.ask - q.bid : Math.max(spec.spread, tick?.spread ?? 0), candles, now: t, caution: cfg.news ? care : NORMAL, outlook: lastOutlook[sym]?.outlook ?? null,
    blocked: (side) => { const held = cfg.pace === 'fast' ? stopsDesk.side(sym, bot.config.mode) : null; if (held && held !== side) return `a ${held} is open`; const dir = side === 'buy' ? 'long' as const : 'short' as const, ctx = ctxNow(sym); if (learnOn && champion().useRules) { const b = learning.check({ direction: dir, session: ctx.session ?? sessionOf(t), regime: ctx.regime, align: alignmentOf(dir, ctx), symbol: sym }).block; if (b) return `learned rule, ${b.text}`; } return journal.warnFor(sym, dir, ctx); } } };
};
const stopsSkip = (sym: string, text: string) => { const key = `${sym}:stops`; if (bot.lastSkip[key] !== text) { bot.lastSkip[key] = text; botNote(sym, text); } return text; };
/** Fast orders come every few minutes. The AI reads the market once an hour, and its word on the direction holds until the next time. */
const heldWord: Record<string, { at: number; v: Verdict | null }> = {};
const hourly = async (plans: BreakoutPlan[], v: BreakView): Promise<Verdict | null> => { const h = heldWord[v.symbol]; if (h && Date.now() - h.at < 3_600_000) return h.v; const w = await word(plans, v, plans.length ? 60 : 0), held = w && { ...w, pick: 0, minutes: null }; heldWord[v.symbol] = { at: Date.now(), v: held }; return held; };
/** Looks at one market once per closed candle of the chosen timeframe. Waiting orders are judged again, and a new setup is placed when there is one. */
const lookStops = async (sym: string, force = false): Promise<string> => {
  const cfg = { ...bot.config, stops: paced(bot.config.stops) }, fast = cfg.stops.pace === 'fast', x = stopsView(sym); if (typeof x === 'string') return x; const { v, block } = x, end = v.candles.at(-1)!.time, key = `${sym}:${cfg.stops.tf}`; if (!force && bot.lastBreak[key] === end) return 'Waiting for the next candle.'; bot.lastBreak[key] = end;
  const off = stale(v, cfg.stops, block); if (off && stopsDesk.waiting(cfg.mode, sym)) stopsDesk.cancel(cfg.mode, off, sym);
  const no = gate({ symbol: sym, open: x.open, dataProblem: x.problem, newsBlock: block }, cfg, botR()); if (no) return stopsSkip(sym, no); if (stopsDesk.full(sym, cfg.mode, fast ? FAST.open : 1)) return 'Orders are already placed on this market.';
  if (cfg.mode === 'real') { const w = bot.where, d = w ? broker.bot(w.user, w.account) : null; if (!d?.can) return stopsSkip(sym, d?.why ?? 'The account is not connected.'); }
  const plans = plansFor(v, cfg.stops); if ('skip' in plans) return stopsSkip(sym, plans.skip); if (stopsDesk.used(plans[0]!.id, cfg.mode)) return 'This range was already used.';
  const was = JSON.stringify(bot.config), said = await (fast ? hourly(plans, v) : word(plans, v, cfg.stops.minutes)); if (JSON.stringify(bot.config) !== was) return 'The settings changed. Looking again at the next candle.';
  const plan = applyVerdict(plans, said, Date.now()); if ('skip' in plan) return stopsSkip(sym, plan.skip); const price = livePrice(sym) ?? v.price; if (price > plan.ref.high + plan.buffer || price < plan.ref.low - plan.buffer) return stopsSkip(sym, 'The price left the range while the bot was thinking.');
  book.account('bot').riskPercent = cfg.riskPercent; const r = stopsDesk.open(plan, { mode: cfg.mode, percent: cfg.riskPercent, ...(cfg.stops.size === 'lots' ? { lots: cfg.stops.lots[sym] ?? 0.01 } : {}), maxPending: cfg.stops.maxPending, ...(fast ? { stack: FAST.open } : {}), maxSpread: cfg.stops.maxSpread[sym] ?? specOf(sym).maxSpread, price, ...(bot.where ? { where: bot.where } : {}), ctx: ctxNow(sym, plan.why) });
  if (typeof r === 'string') return stopsSkip(sym, r); delete bot.lastSkip[`${sym}:stops`]; saveBot(); return 'Placed.';
};
let stopsBusy = false;
const stopsTick = async () => { stopsDesk.sync(); if (bot.config.mode === 'real' && bot.where) for (const m of BOT_MARKETS) broker.price(bot.where.user, bot.where.account, m); if (stopsBusy || !bot.config.on || bot.config.entry !== 'stops') return; stopsBusy = true; try { for (const m of BOT_MARKETS) try { await lookStops(m); } catch (e) { log(`bot stops ${m} failed: ${(e as Error).message}`); } } finally { stopsBusy = false; } };
/** The settings that are more than a number: the way in, the account, and what happens to the orders that wait. Nothing is ever moved from one account to the other. */
const botSwitch = (p: BotAsk, user: string | null): { error: string; waiting?: number; open?: number } | null => {
  const cfg = bot.config, entry = p.entry ?? cfg.entry, mode = p.mode ?? cfg.mode, hold = { waiting: stopsDesk.waiting(cfg.mode), open: stopsDesk.opened(cfg.mode) }; if (mode === 'real' && entry !== 'stops') return { error: 'Real money works with buy stop and sell stop. Market entry stays on paper money.' };
  const id = p.account ?? (bot.where?.user === user ? bot.where?.account : undefined), move = mode !== cfg.mode || (mode === 'real' && !!id && id !== bot.where?.account), leave = entry !== cfg.entry && hold.waiting > 0;
  if (!move && !leave) { bot.config.entry = entry; return null; } if (p.confirm !== true) return { error: 'Confirm the switch first.', ...hold };
  let where: Where | undefined; if (mode === 'real') {
    if (!user || !id) return { error: 'Choose an account first.' }; const d = broker.bot(user, id); if (!d) return { error: 'That account is not connected.' }; if (!d.can) return { error: d.why }; if (!d.demo && env.REAL_MONEY === 'off') return { error: 'Real accounts are not open on this server.' }; if (!d.demo && !d.agreed) return { error: 'Read and accept the risk of real money first.' };
    where = { user, account: id, label: `${d.broker || d.server} ···${d.login}`, demo: d.demo, currency: d.currency };
  }
  const n = stopsDesk.cancel(cfg.mode, move ? 'The account was switched.' : 'The way in was changed.'); bot.config = { ...cfg, entry, mode }; if (where) bot.where = where;
  // The new account starts at the next closed candle, never with what was already on the table.
  for (const m of BOT_MARKETS) { const x = stopsView(m); if (typeof x !== 'string') bot.lastBreak[`${m}:${paced(cfg.stops).tf}`] = x.v.candles.at(-1)!.time; }
  botNote('XAUUSD', `${move ? `Now on ${mode === 'paper' ? 'paper money' : where!.demo ? `the MetaTrader demo ${where!.label}` : `real money, ${where!.label}`}.` : `Way in: ${entry === 'stops' ? 'buy stop and sell stop' : 'market'}.`}${n ? ` ${n} waiting order${n > 1 ? 's were' : ' was'} cancelled.` : ''}${hold.open ? ` ${hold.open} open trade${hold.open > 1 ? 's stay' : ' stays'} where ${hold.open > 1 ? 'they are' : 'it is'}, with stop and target.` : ''}`, mode === 'real' || cfg.mode === 'real'); return null;
};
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
        const view: MarketView = { symbol: sym, price: last.close, atr: a.length ? a[a.length - 1]! : 0, open: statusFor(sym, Date.now()).open, dataProblem, newsBlock: newsBlock(Date.now()), caution: cautionNow(sym, a), outlook, modelNote: modelNote(sym), ifa: await ifaLook(sym, m15), engineSignal: engineSignal ? { ...engineSignal, symbol: sym } : undefined };
        // What the learning loop does on every closed candle: finish yesterday's shadow trades, open today's, and let the rulebook speak before the real demo trade.
        const ctx0 = ctxNow(sym), vec = read ? featureVector(read, sessionsAt(t, DEFAULT_CONFIG.sessions)) : undefined, condOf = (dir: 'long' | 'short') => ({ direction: dir, session: ctx0.session ?? sessionOf(t), regime: ctx0.regime, align: alignmentOf(dir, ctx0), symbol: sym });
        learning.advanceShadows(sym, last);
        if (view.atr > 0 && !view.dataProblem && view.open) learning.openShadows({ symbol: sym, price: last.close, atr: view.atr, time: last.time, outlook, ctx: { session: ctx0.session ?? sessionOf(t), regime: ctx0.regime, bias: ctx0.bias }, align: (dir) => alignmentOf(dir, ctx0), vec, rules: (dir) => learning.check(condOf(dir)) });
        const learned = { champion: champion(), sizeMult: (dir: 'long' | 'short') => (learnOn && champion().useRules ? learning.check(condOf(dir)).mult : 1) };
        const ruleSkip = (dir: 'long' | 'short') => { if (!learnOn || !champion().useRules) return null; const b = learning.check(condOf(dir)).block; return b ? `Learned rule: ${b.text}` : null; };
        for (const d of bot.config.entry !== 'market' ? [] : decide(view, bot.config, book.account('bot').orders.filter((o) => symbolOf(o) === sym), todayR(), (dir, why) => ruleSkip(dir) ?? journal.warnFor(sym, dir, ctxNow(sym, why)), learned)) {
          const key = `${sym}:${d.brain}`;
          if ('skip' in d) { if (bot.lastSkip[key] !== d.skip) { bot.lastSkip[key] = d.skip; botNote(sym, `${d.brain === 'all' ? '' : `${d.brain}: `}${d.skip}`); } continue; }
          delete bot.lastSkip[key]; const ctx = ctxNow(sym, d.why);
          book.account('bot').riskPercent = bot.config.riskPercent * (d.mult); const r = d.brain !== 'engine' ? book.openMarket('bot', { source: 'bot', direction: d.direction, entry: d.entry, stop: d.stop, target: d.target, rr: d.rr, symbol: sym, tag: d.brain, maxBars: d.maxBars, why: d.why }, last.time, ctx) : book.follow('bot', 'bot', d.signal, last.time, ctx, 'engine');
          book.account('bot').riskPercent = bot.config.riskPercent;
          if (typeof r === 'string') { botNote(sym, `${d.brain}: could not open (${r === 'full' ? 'too many open trades' : r === 'too_big' ? 'the stop is too far for the account size' : r}).`); continue; }
          if (d.brain === 'model' && vec) learning.rememberVec(r.id, vec); if (d.brain === 'ifa') ifa?.took(sym, r.id);
          const dir = r.signal.direction === 'long' ? 'BUY' : 'SELL', text = `${dir} ${r.signal.entryPrice} · stop ${r.signal.stopLoss} · target ${r.signal.takeProfits[0]} (${r.signal.riskReward}R)${r.status === 'pending' ? ', waiting for the entry' : ''}`;
          botNote(sym, `${d.brain}: opened ${text}. ${d.why}`); log(`bot ${sym} ${d.brain}: ${text}`);
          void notifyUser('bot', `Fidxtrade bot · ${spec.short} ${text}`, d.why.slice(0, 200), `bot-${r.id}`);
        }
        saveBot();
      } catch (e) { log(`bot ${sym} failed: ${(e as Error).message}`); }
    }
    // Once per tick: keep the rulebook current, compare the variants (every six hours), and write yesterday's diary when the day has changed.
    try {
      learning.refreshRulesIfStale(); const events = learning.runTournament(); for (const e of events) { botNote('XAUUSD', e.text); log(`learning: ${e.text}`); if (e.kind === 'promoted') void notifyUser('bot', 'Fidxtrade bot · new champion', e.text.slice(0, 240), `bot-champion-${e.at}`); }
      const diary = learning.maybeDiary(); if (diary) { botNote('XAUUSD', `What I learned (${diary.day}): ${diary.headline}`); void notifyUser('bot', `Fidxtrade bot · what I learned (${diary.day})`, diary.lines.slice(0, 3).join(' ').slice(0, 240), `bot-diary-${diary.day}`); }
    } catch (e) { log(`learning failed: ${(e as Error).message}`); }
  } finally { botBusy = false; }
};
const botStatus = (user: string | null = null) => {
  const snap = book.snapshot('bot', livePrice), orders = book.account('bot').orders, byTag = (t: string) => statsOf(orders.filter((o) => o.tag === t)), bySym = (s: string) => statsOf(orders.filter((o) => symbolOf(o) === s));
  const w = bot.where, d = w && user ? broker.bot(w.user, w.account) : null, real = bot.config.mode === 'real';
  return { config: bot.config, markets: BOT_MARKETS, account: snap, stops: { setups: real && !user ? [] : stopsDesk.view(bot.config.mode, livePrice), other: user ? { waiting: stopsDesk.waiting(real ? 'paper' : 'real'), open: stopsDesk.opened(real ? 'paper' : 'real') } : null, ai: !!stopsAi },
    ...(user && w ? { real: { account: w.account, label: w.label, demo: w.demo, live: !!d?.live, can: !!d?.can, why: d?.why ?? 'The account is not connected.', ...(d ? { balance: d.balance, equity: d.equity, free: d.free } : {}), score: { ...stopsDesk.score(w.account), currency: w.currency }, todayR: stopsDesk.todayR() } } : {}), verdict: verdictOf(snap.score.all, snap.balance, snap.start), todayR: Math.round(todayR() * 100) / 100,
    byBrain: { model: byTag('model'), engine: byTag('engine'), ifa: byTag('ifa'), stops: byTag('stops') }, byMarket: Object.fromEntries(BOT_MARKETS.map((m) => [m, bySym(m)])),
    models: Object.fromEntries(BOT_MARKETS.map((m) => [m, { info: predictors[m]!.info(), note: modelNote(m), outlook: lastOutlook[m] ?? null, rules: MODEL_RULES }])), ...(trend ? { trend: trend.status() } : {}), ...(ifa ? { ifa: Object.fromEntries(BOT_MARKETS.map((m) => { const v = ifa.view(m); return [m, { ...ifa.info(m), now: v && { at: v.at, buy: v.outlook.buy, sell: v.outlook.sell, sees: v.sees } }]; })) } : {}),
    activity: bot.activity.filter((x) => user || !x.own).slice(-40).reverse(), learning: { on: learnOn, ...learning.summary() } };
};
/** What the bot has learned, in a few lines for the agent. */
const learningText = () => {
  const l = learning.summary(), top = [...l.variants].filter((v) => v.stat.n >= 10).sort((a, b) => b.stat.avgR - a.stat.avgR)[0], lastDiary = l.diary[0];
  return [`LEARNING (${learnOn ? 'on' : 'off'}): ${l.lessons} lessons so far (${l.taught} teach the model). Champion: ${l.champion.stopAtr} ATR stop, ${l.champion.rr}R target, up to ${l.champion.maxBars} candles${l.championStat.n ? `; its real trades ${l.championStat.n}, ${l.championStat.avgR}R each on average` : ''}.`,
    l.rules.length ? `Rulebook: ${l.rules.slice(0, 5).map((r) => r.text).join(' ')}` : 'Rulebook: no rule has enough evidence yet.', top ? `Best challenger so far: ${top.label} (${top.stat.n} trades, ${top.stat.avgR}R each).` : '', lastDiary ? `Latest diary (${lastDiary.day}): ${lastDiary.headline} ${lastDiary.lines.slice(0, 2).join(' ')}` : ''].filter(Boolean).join(' ');
};
const botText = () => { const s = botStatus(), a = s.account; return [`AI BOT (demo money, trades by itself; ${s.config.on ? 'ON' : 'OFF'}): balance ${a.balance}, equity ${a.equity}, started with ${a.start}. ${s.verdict}`, ...(s.config.entry === 'stops' ? [`Way in: buy stop and sell stop outside a quiet range, on ${s.config.mode === 'real' ? 'the owner\'s own broker account (their business, do not describe it)' : 'paper money'}.`] : []), `Model brain: ${s.byBrain.model.trades} trades, avg ${s.byBrain.model.avgR}R. Engine brain: ${s.byBrain.engine.trades} trades, avg ${s.byBrain.engine.avgR}R. Today ${s.todayR}R.`, `Open: ${a.open.map((o) => `${specOf(symbolOf(o)).short} ${o.tag} ${o.signal.direction} ${o.signal.entryPrice} (stop ${o.signal.stopLoss}, target ${o.signal.takeProfits[0]}${o.floatingR !== null ? `, now ${o.floatingR}R` : ''})`).join('; ') || 'none'}.`, `Models: ${BOT_MARKETS.map((m) => { const i = s.models[m]!.info; return i ? `${specOf(m).name} trained on ${i.samples} entries, buy ${i.quality.buy.verdict}, sell ${i.quality.sell.verdict}` : `${specOf(m).name}: ${s.models[m]!.note ?? 'not trained'}`; }).join('; ')}.`, ...(ifa ? [`IFA brain: ${s.byBrain.ifa.trades} trades, avg ${s.byBrain.ifa.avgR}R. ${BOT_MARKETS.map((m) => { const i = ifa.info(m), v = ifa.view(m); return `${specOf(m).name}: learned from ${i.moments} candles, buy ${i.quality?.buy.verdict ?? 'not judged'}, sell ${i.quality?.sell.verdict ?? 'not judged'}${v ? `, now buy ${v.outlook.buy.chance} sell ${v.outlook.sell.chance}${v.sees.length ? `, sees ${v.sees.join(', ')}` : ''}` : ''}`; }).join('; ')}.`] : []), ...(s.trend ? [`Trend brain (its own $${s.trend.start} of paper money, buys coins that point up over 1, 4 and 13 weeks): ${s.trend.equity === null ? 'no price right now' : `equity ${s.trend.equity}, just holding the same coins ${s.trend.hold ?? 'unknown'}`} after ${s.trend.days} days. Holds ${s.trend.coins.filter((c) => 'value' in c).map((c) => c.symbol).join(', ') || 'nothing'}. Usual move of the next week: ${s.trend.coins.filter((c) => c.week !== null).map((c) => `${c.symbol} ${(c.week! * 100).toFixed(0)}%`).join(', ') || 'not known yet'}.`] : []), `Latest: ${s.activity.slice(0, 5).map((x) => `${specOf(x.symbol).short} ${x.text}`).join(' | ')}`, riskText(), learningText()].join('\n'); };
const botApi: BotApi = {
  status: botStatus,
  control: (p, user) => { const pace = p.stops && cleanBreakout(p.stops, bot.config.stops).pace; if (pace === 'fast' && bot.config.stops.pace !== 'fast' && (p.mode ?? bot.config.mode) === 'real' && p.confirm !== true) return { error: 'Confirm fast orders with real money first.' }; const no = botSwitch(p, user); if (no) return no; if (pace && pace !== bot.config.stops.pace) stopsDesk.cancel(bot.config.mode, 'The pace was changed.'); if (p.stops) bot.config.stops = cleanBreakout(p.stops, bot.config.stops); if (p.on === false) for (const m of ['paper', 'real'] as const) stopsDesk.cancel(m, 'The bot was switched off.'); if (typeof p.on === 'boolean') bot.config.on = p.on; if (Number.isFinite(p.riskPercent)) bot.config.riskPercent = Math.min(2, Math.max(0.25, Number(p.riskPercent))); if (Number.isFinite(p.dailyLossR)) bot.config.dailyLossR = Math.min(10, Math.max(1, Number(p.dailyLossR))); if (p.brains) for (const k of ['model', 'engine', 'ifa', 'trend'] as const) if (typeof p.brains[k] === 'boolean') bot.config.brains[k] = p.brains[k]!; botNote('XAUUSD', `Settings changed: ${bot.config.on ? 'on' : 'off'}, risk ${bot.config.riskPercent}% per trade, daily stop -${bot.config.dailyLossR}R, brains ${Object.entries(bot.config.brains).filter(([, v]) => v).map(([k]) => k).join(' + ') || 'none'}.`); return botStatus(user); },
  look: async (user) => { if (!bot.config.on || bot.config.entry !== 'stops') return { error: 'Turn the bot on with buy stop and sell stop first.' }; const said: Record<string, string> = {}; for (const m of BOT_MARKETS) said[m] = await lookStops(m, true); return { said, ...botStatus(user) }; },
  drop: (user) => { stopsDesk.cancel(bot.config.mode, 'You took it off.'); return botStatus(user); },
  fund: (amount) => { if (!Number.isFinite(amount) || amount < 100 || amount > 10_000_000) return { ok: false, error: 'Give an amount between 100 and 10,000,000.' }; stopsDesk.forget('paper'); book.reset('bot', Math.round(amount)); book.setAuto('bot', { engine: false, ai: false }); bot.lastBar = {}; botNote('XAUUSD', `New demo account funded with $${Math.round(amount).toLocaleString('en-US')}. Earlier bot trades were cleared.`); return { ok: true }; },
  train: () => { const out: Record<string, unknown> = {}; for (const m of BOT_MARKETS) { const ok = train(m, true); out[m] = ok ? predictors[m]!.info() : { note: modelNote(m) }; } botNote('XAUUSD', `Models retrained now: ${BOT_MARKETS.map((m) => (out[m] as { samples?: number }).samples ? `${specOf(m).name} on ${(out[m] as { samples: number }).samples} entries` : `${specOf(m).name} not yet (${modelNote(m)})`).join('; ')}.`); bot.lastBar = {}; return out; },
};
// The agent on its own (within a daily budget) and the evening review. Everything it says is pushed to subscribed devices; plans go to a shared "system" paper account, which becomes a public track record.
const broadcast = async (title: string, body: string, tag: string, card?: OwnerMail, trade = false) => {
  const st = store.load(); let sent = 0;
  if (pushSender) for (const sub of [...st.subs]) { if (trade && shutFor(sub)) continue; const r = await pushSender(sub, { title, body, tag, url: baseUrl }).catch(() => 'error' as const); if (r === 'ok') sent++; else if (r === 'gone') st.subs.splice(st.subs.indexOf(sub), 1); }
  if (card) await mailOwner(card);
  store.save(); return sent;
};
const autopilot = new Autopilot({
  now: Date.now, enabled: (!!ai || !!lite) && !!scanner && env.AUTOPILOT !== 'off', maxPerDay: Math.max(1, Number(env.AUTOPILOT_MAX_PER_DAY || 6)), marketOpen: (t) => marketStatus(t).open, events: () => news?.events() ?? [], run: () => store.load().run,
  state: { get: () => store.load().autopilot, set: (a) => store.patch({ autopilot: a }) }, log,
  fire: async (trig) => {
    const t0 = Date.now(); const price = lastCandle()?.close ?? null;
    try {
      const small = () => { if (!lite?.ready()) throw new Error('no AI is answering'); return analyst.lite(lite, trig.question, [], 'XAUUSD', 'autopilot', { jobs: [{ tool: 'signal_now', input: {} }, { tool: 'plan_trade', input: {} }, { tool: 'technical_read', input: {} }, ...(mind ? [{ tool: 'why_move', input: { symbol: 'XAUUSD' } }] : []), { tool: 'news_brief', input: {} }] }); };
      const r = ai && Date.now() >= mainRest.until ? await ai.agent(trig.question, [], 'autopilot').catch((e) => { if (lite?.ready()) return small(); throw e; }) : await small();
      runlog.add({ at: t0, kind: 'agent', user: 'system', question: `${trig.label}: ${trig.question}`.slice(0, 500), market: 'open', price, steps: r.steps ?? [], trace: r.trace ?? [], answer: r.answer.slice(0, 900), plan: r.plan ? { direction: r.plan.direction, entry: r.plan.entry, stop: r.plan.stop, targets: r.plan.targets, rr: r.plan.rr } : null, marks: r.drawings?.length ?? 0, usage: r.usage, ms: Date.now() - t0 });
      if (r.plan) { book.aiPlan('system', r.plan, lastCandle(), entryTf, barMs, 'XAUUSD', ctxNow('XAUUSD', r.plan.reason)); await broadcast(`Fidxtrade agent · ${trig.label}`, `${r.plan.direction === 'long' ? 'BUY' : 'SELL'} ${r.plan.entry} · stop ${r.plan.stop} · target ${r.plan.targets[0]} (${r.plan.rr}R). ${r.answer.split(/(?<=[.!?])\s/)[0] ?? ''}`.slice(0, 220), 'bwenge-agent', undefined, true); }
      log(`autopilot: ${trig.label} done${r.plan ? ' (plan made)' : ''}`);
    } catch (e) { runlog.add({ at: t0, kind: 'agent', user: 'system', question: `${trig.label}: ${trig.question}`.slice(0, 500), market: 'open', price, steps: [], trace: [], answer: '', plan: null, marks: 0, ms: Date.now() - t0, error: (e as Error).message.slice(0, 200) }); throw e; }
  },
  reviewDone: (day) => !!store.load().reviews?.some((r) => r.day === day),
  review: async (day) => {
    const st = store.load(), orders = book.users().flatMap((u) => book.account(u).orders);
    const facts = collectFacts({ day, run: st.run, orders, runs: runlog.all(), events: news?.events() ?? [], brief: st.brief, edge: st.edge });
    const byRules = () => ({ answer: reviewByRules(facts), unverified: [] as string[] }), r = ai && Date.now() >= mainRest.until ? await ai.review(facts).catch(byRules) : byRules();
    store.patch({ reviews: [...(st.reviews ?? []), { day, at: Date.now(), text: r.answer, facts, unverified: r.unverified }].slice(-30) }); log(`evening review written for ${day}`);
    await broadcast('Fidxtrade evening review', r.answer.replace(/\s+/g, ' ').slice(0, 200), 'bwenge-review', { title: `Evening review, ${utc(Date.parse(`${day}T12:00:00Z`)).split(',')[0]}`, words: r.answer.replace(/\*\*/g, ''), png: chartOf('XAUUSD') });
  },
});
// Levels the agent was asked to watch: checked here every 15 seconds while the market is open, with no one at the screen. Only symbols that have an active alert cost any data calls.
const watches = new Watches(resolve(dataDir, 'watches.json'));
const watchCache = new Map<string, { at: number; c: Candle[] }>(); let watchBusy = false, recheckDay = '', recheckUsed = 0;
const watchCandles = async (symbol: SymbolId, tf: WatchTf, run = false) => { const have = candleStore?.get(symbol, tf, 400); if (have?.length) return have; const k = `${symbol}:${tf}:${run}`, hit = watchCache.get(k); if (hit && Date.now() - hit.at < 25_000) return hit.c; if (!history) return []; const c = await history(tf, run ? 400 : 3, symbol); watchCache.set(k, { at: Date.now(), c }); return c; };
/** An alert goes by email to the person who set it, and to nobody else (no push, no other address). The owner's own alerts use ALERT_EMAIL_TO. */
const utc = (t: number) => `${new Date(t).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' })}, ${new Date(t).toISOString().slice(11, 16)} UTC`;
const emailWatcher = async (w: Watch, kind: 'alert' | 'recheck', headline: string, price: number | null, note?: string) => {
  const to = w.email ? [w.email] : emailTo; if (!mail || to.length === 0) { log(`alert for ${w.symbol} could not be emailed (${mail ? 'no address for this person' : 'no mail service set up'})`); return false; }
  const nameOf = specOf(w.symbol).name;
  const rows: Array<[string, string]> = [['Alert set', utc(w.createdAt)], ['Triggered', utc(Date.now())]];
  const png = chartOf(w.symbol, { candles: await watchCandles(w.symbol as SymbolId, w.tf, true).catch(() => []), tf: w.tf, ...(['above', 'below', 'close_above', 'close_below'].includes(w.kind) ? { level: w.price } : {}) });
  const sponsor = w.email && control.on('ads') && access.view(w.user).ads ? ads.next('email') : null;
  const m = renderAlertEmail({ kind, symbol: w.symbol, headline, price, note, url: baseUrl, sub: `${nameOf}, ${w.symbol}`, ...(sponsor ? { ad: { by: sponsor.by, line: sponsor.line, url: `${baseUrl}/go/ad/${sponsor.id}` } } : {}), rows, digits: specOf(w.symbol).decimals, tone: kind === 'recheck' ? 'plain' : w.kind.endsWith('above') ? 'up' : w.kind.endsWith('below') ? 'down' : 'plain', chart: !!png });
  return mail({ to, subject: m.subject, text: m.text, html: m.html, ...(png ? { png } : {}) }).catch(() => false);
};
const fireWatch = async (w: Watch, price: number | null) => {
  const what = describeWatch(w); log(`alert fired: ${what} (price ${price})`);
  await emailWatcher(w, 'alert', what.charAt(0).toUpperCase() + what.slice(1), price, w.note);
  const day = new Date().toISOString().slice(0, 10); if (day !== recheckDay) { recheckDay = day; recheckUsed = 0; }
  if (!w.recheck || (!ai && !lite?.ready()) || recheckUsed >= Math.max(0, Number(env.WATCH_RECHECK_PER_DAY ?? 4))) return; recheckUsed++; const t0 = Date.now();
  try {
    const ask = `An alert you set just fired: ${what} (price ${price}). Re-read the market now. In at most two sentences say what changed and whether a setup exists. Do not set another alert unless there is a clear next level.`, small = () => analyst.lite(lite!, ask, [], w.symbol, 'watch', { sees: (id) => access.sees(w.user, id) });
    const r = ai && Date.now() >= mainRest.until ? await ai.agent(ask, [], 'watch', w.symbol).catch((e) => { if (lite?.ready()) return small(); throw e; }) : lite?.ready() ? await small() : await ai!.agent(ask, [], 'watch', w.symbol);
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
        const closed: WatchInput['closed'] = {}; for (const tf of watches.tfsFor(symbol)) { const run = watches.needsRun(symbol, tf), c = await watchCandles(symbol, tf, run), i = lastClosedIndex(c, tf, now); if (i >= 0) closed[tf] = { time: c[i]!.time + TF_MS[tf], close: c[i]!.close, ...(run ? { closes: c.slice(0, i + 1).map((x) => x.close), candles: c.slice(0, i + 1) } : {}) }; }
        let price: number | null = ticks?.[symbol]?.latest()?.price ?? null; if (price === null) price = (await watchCandles(symbol, 'M5')).at(-1)?.close ?? null;
        for (const w of watches.check(symbol, { price, closed, data: (s, tf) => { const id = s ? s.split(':').pop()!.toUpperCase().replace(/USDT$/, 'USD') : symbol, t = ({ '1': 'M1', '5': 'M5', '15': 'M15', '60': 'H1', '240': 'H4', D: 'D1', '1D': 'D1' } as Record<string, Timeframe>)[tf]; return t && isSymbolId(id) ? candleStore?.get(id, t, 400) ?? null : null; } })) await fireWatch(w, price);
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
  chat: (u, after) => people.chat(u, after), newChat: (u) => people.newChat(u),
  forget: (u, t) => people.forget(u, t), drawn: async (u, sym, list, gone) => { if (list.length) await freshen(sym); return drawn.sync(u, sym, list, gone); },
  answered: (u, sym, kind, question, r) => {
    if (!r.answer && !r.plan) return; people.talk(u, { symbol: sym, question: question || kind, answer: r.answer ?? '', ...(kind === 'chat' || kind === 'agent' ? { chat: true } : {}) });
    if (kind === 'explain' || (!r.plan && !r.drawings?.length)) return; // only answers that drew or planned something are kept as charts
    const first = (r.answer ?? '').replace(/\s+/g, ' ').split(/(?<=[.!?])\s/)[0]?.slice(0, 140) ?? '';
    people.add({ user: u, kind: 'analysis', symbol: sym, tf: entryTf, price: priceOf(sym), title: `${specOf(sym).short} AI ${kind === 'analyse' ? 'analysis' : 'answer'}${r.verdict ? ` · ${r.verdict}` : ''}: ${first}`, question, why: (r.answer ?? '').slice(0, 400), candles: candlesOf(sym), drawings: r.drawings ?? [], plan: r.plan ? { direction: r.plan.direction, entry: r.plan.entry, stop: r.plan.stop, targets: [...r.plan.targets], rr: r.plan.rr } : null });
  },
};
/** A receipt for each order MetaTrader carried out, to the person who confirmed it. */
const receipt = (user: string, x: Order, a: BrokerNow & { via?: 'ctrader' }) => {
  if (x.bot || x.state !== 'done' || x.do === 'change' || !x.filled) return; const id = fromBroker(x.name), digits = id ? specOf(id).decimals : 5, f = (n: number) => n.toFixed(digits), open = x.do === 'open', name = id ? specOf(id).name : x.name, far = Math.abs(x.filled - x.sl) || 1;
  const card: OwnerMail = { title: open ? (x.long ? 'Bought' : 'Sold') : 'Closed', subject: `${open ? (x.long ? 'Bought' : 'Sold') : 'Closed'} ${x.lots} ${x.name} at ${f(x.filled)}`, big: f(x.filled), sub: `${x.lots} lots of ${name}. ${x.real ? 'Real money' : 'Demo'}`,
    ...(open ? { ladder: [{ label: 'Entry', price: x.filled, text: f(x.filled) }, { label: 'Stop', price: x.sl, text: f(x.sl), tone: 'down' as const }, ...(x.tp ? [{ label: 'Target', price: x.tp, text: f(x.tp), more: `${(Math.abs(x.tp - x.filled) / far).toFixed(1)}R`, tone: 'up' as const }] : [])] } : {}),
    rows: [...(open ? [{ label: 'You lose at the stop', value: `about ${x.risk.toFixed(2)} ${a.currency}` }] : []), { label: 'Account', value: `${a.broker || a.server}, ends in ${a.login}` }, { label: 'Time', value: utc(Date.now()) }], line: `You confirmed this order in Fidxtrade. ${a.via ? 'cTrader' : 'MetaTrader'} has the final figures.`, foot: a.via ? 'Not you? Disconnect the account in Fidxtrade and change your password there.' : 'Not you? Set AllowTrading to false in the add-on, then disconnect it in Fidxtrade.' };
  void mailTo(x.to ? [x.to] : user === 'owner' || user === 'local' ? emailTo : [], card);
};
/** Letters about ad space: to the owner when someone asks, to the sponsor when the owner says yes and when it starts. */
const adMail = (what: 'asked' | 'agreed' | 'started', a: Ad) => {
  const where = PLACE_TEXT[a.place][0], rows = [{ label: 'Where', value: where }, { label: 'Line', value: `${a.by}: ${a.line}` }, { label: 'Link', value: a.url }, { label: 'Weeks', value: String(a.weeks ?? 1) }], price = usd(a.price ?? 0), business = true;
  if (what === 'asked') return void mailOwner({ title: 'New ad request', subject: `New ad request: ${a.by}, ${price}`, big: price, sub: a.contact, rows, words: 'Say yes or remove it on your desk.', link: { text: 'Open the desk', url: `${baseUrl}/admin` }, business }); if (!a.contact) return;
  void mailTo([a.contact], what === 'agreed' ? { title: 'We said yes', subject: `Your ad on Fidxtrade: ${price}`, big: price, sub: `${a.by}, ${a.weeks} ${a.weeks === 1 ? 'week' : 'weeks'}`, words: 'Your ad starts when the payment arrives.', rows, link: { text: 'Pay', url: `${baseUrl}/pay/ad/${a.id}` }, business } : { title: 'Your ad is live', sub: `Until ${utc(a.until ?? Date.now())}`, rows, business });
};
const dayText = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }), WAYS = { card: 'Card', momo: 'Mobile money', binance: 'Binance Pay', hand: 'Transfer' };
/** The money arrived: an ad starts by itself, a plan is already running. The payer gets a receipt and the owner a note. */
function paidMail(x: Bill) {
  if (x.ad) { const a = ads.start(x.ad); if (typeof a === 'string') log(`ad payment ${x.ref} came for an ad that does not wait for one`); else adMail('started', a); }
  const until = x.plan ? pay.member(x.user)?.until : undefined, rows = [{ label: 'For', value: x.name }, { label: 'Paid with', value: WAYS[x.by] }, { label: 'Reference', value: x.ref }, ...(until ? [{ label: 'Runs until', value: dayText(until) }] : [])], business = true;
  if (x.email) void mailTo([x.email], { title: 'Payment received', subject: `Receipt: ${x.name}, ${usd(x.usd)}`, big: usd(x.usd), rows, line: x.plan ? 'Your plan stops on that day. It does not renew by itself.' : undefined, business });
  void mailOwner({ title: 'Money in', subject: `${usd(x.usd)} from ${x.email || 'a person'}`, big: usd(x.usd), sub: x.email, rows, link: { text: 'Open the desk', url: `${baseUrl}/admin` }, business });
}
/** The six digits. The code is in the subject too, so a phone shows it without opening the letter. */
const sendCode = (email: string, code: string) => mailTo([email], { title: 'Your code', subject: `${code} is your Fidxtrade code`, big: `${code.slice(0, 3)} ${code.slice(3)}`, words: 'Type it on the page where you asked for it. It works once, for 10 minutes.\n\nNobody from Fidxtrade will ever ask you for this code.', foot: 'Not you? Leave it. Nobody can come in without the code.', business: true });
let sweeping = false; setInterval(() => { if (!sweeping) { sweeping = true; void pay.sweep().catch(() => {}).finally(() => { sweeping = false; }); } }, 60_000);
/** Plans end by themselves, so people are told three days before. */
setInterval(() => { for (const m of pay.ending()) { const a = accounts?.get(m.user); if (a) void mailTo([a.email], { title: `${m.plan.name} ends soon`, sub: dayText(m.until), words: 'Your charts, alerts and paper account stay. To keep the plan, pay for another month or year. The days you have left are added.', link: { text: 'Keep my plan', url: `${baseUrl}/?plans` }, business: true }); } }, 30 * 60_000);
/** A lesson of the pattern brain, for the owner's page. */
function ifaStep(s: string, at?: number) { const i = ifa!.info(s); models.note({ id: `patterns:${s}`, score: skill(i.quality), base: 0.5, n: i.moments, better: i.learned.buy || i.learned.sell, ...(at ? { at } : {}) }); }
/** How often the news reader named the right way, once a day. */
function newsStep() { const n = mind!.status(); if (n.judged) models.note({ id: 'news', score: n.score, base: 0.5, n: n.judged, better: false }); }
const CHECK = 'Which way is gold going now?';
/** Every model for the owner: does it answer, and does it get better. */
const dayReport = createDayReport({
  file: resolve(dataDir, 'days.json'), log, markets: () => SYMBOL_IDS.filter((s) => market?.sourceOf(s)).map((s) => ({ symbol: s, name: specOf(s).name, main: s === 'XAUUSD' || s === 'BTCUSD', candles: [candlesOf(s), boardRef.m15?.(s) ?? []].sort((a, b) => b.length - a.length)[0]! })),
  moves: () => (mind?.moves(100, 3 * 86_400_000) ?? []).map((m) => ({ symbol: m.symbol, at: m.at, size: m.size, why: m.cause ? m.cause.why || m.cause.title : null })), news: () => { const n = mind?.status(); return n ? { stories: n.stories, measured: n.measured, effects: mind!.lessons(5) } : null; },
  steps: () => models.steps(), runs: () => runlog.all(), candles: () => (planTalk?.odds() ?? []).map((x) => ({ name: specOf(x.symbol).name, n: x.n, right: x.right })), name: (id) => ({ patterns: 'Patterns', trend: 'Trend', price: 'Price', news: 'News' })[id] ?? id,
  ended: () => [...book.users().flatMap((u) => book.account(u).orders.filter((x) => x.status === 'closed' && x.closedAt && x.rNet !== undefined && x.outcome !== 'expired').map((x) => ({ at: x.closedAt!, r: x.rNet!, who: u === 'bot' ? 'bot' as const : 'people' as const }))), ...drawn.ended().map((e) => ({ at: e.at, r: e.r, who: 'drawn' as const }))],
});
setTimeout(() => dayReport.tick(), 90_000); setInterval(() => dayReport.tick(), 5 * 60_000);
const models = createModels({ ...(standing ? { own: () => standing.record() } : {}), risk: () => risk.view(), ...(movement ? { moves: () => movement.record() } : {}), chances: () => states.record(), days: () => dayReport.view(),
  mails: !!mail && emailTo.length > 0,
  file: resolve(dataDir, 'models.json'), log, runs: () => runlog.all(), name: { lite: 'Qwen3.5, on this server', ...(ai ? { main: env.AI_MODEL || 'Your API key' } : {}) }, live: () => (lite ? lite.view() : null),
  ask: { ...(lite ? { lite: async (onText: (t: string) => void) => (await analyst.lite(lite, CHECK, [], 'XAUUSD', 'check', { onText })).answer } : {}), ...(ai ? { main: async (onText: (t: string) => void) => (await ai.chat(CHECK, [], 'check', 'XAUUSD', { onText })).answer } : {}) },
  brains: () => [
    ...(ifa ? [(() => { const all = SYMBOL_IDS.filter((s) => market?.sourceOf(s)).map((s) => ({ s, i: ifa.info(s) })), seen = all.filter((x) => x.i.learnedAt), sum = (f: (x: (typeof all)[number]) => number) => all.reduce((a, x) => a + f(x), 0), v = seen.flatMap((x) => skill(x.i.quality) ?? []); return { id: 'patterns', on: env.IFA_LEARN !== 'off', size: ifa.about.parameters + sum((x) => x.i.grown), grown: sum((x) => x.i.grown), n: sum((x) => x.i.moments), at: Math.max(0, ...all.map((x) => x.i.learnedAt)), score: v.length ? v.reduce((a, b) => a + b, 0) / v.length : null, base: 0.5, markets: all.map((x) => ({ symbol: x.s, n: x.i.moments, at: x.i.learnedAt, score: skill(x.i.quality) })) }; })()] : []),
    ...(movement ? [{ id: 'movement', on: true, ...movement.info() }] : []),
    ...(trend ? [(() => { const m = trend.status().model; return { id: 'trend', on: true, n: m.samples, at: m.tried || m.trainedAt, score: m.score, base: m.plain }; })()] : []),
    (() => { const m = BOT_MARKETS.map((s) => { const i = predictors[s]!.info(); return { symbol: s as string, n: i?.samples ?? 0, at: i?.trainedAt ?? 0, score: skill(i?.quality), ...(i ? {} : { note: modelNote(s) }) }; }), v = m.flatMap((x) => x.score ?? []); return { id: 'price', on: true, n: m.reduce((a, x) => a + x.n, 0), at: Math.max(...m.map((x) => x.at)), score: v.length ? v.reduce((a, b) => a + b, 0) / v.length : null, base: 0.5, markets: m }; })(),
    ...(mind ? [(() => { const n = mind.status(); return { id: 'news', on: true, n: n.stories, at: n.at, score: n.score, base: 0.5, markets: n.markets }; })()] : []),
  ],
  rules: () => { const l = learning.summary(); return { on: learnOn, lessons: l.lessons, rules: l.rules.length, tested: l.variants.length, best: `${l.champion.stopAtr} ATR stop, ${l.champion.rr}R target`, events: l.events.map((e) => ({ at: e.at, text: e.text })) }; },
  onChange: (ok, why) => { log(`lite: ${ok ? 'answers again' : `does not answer, ${why}`}`); void mailOwner({ title: ok ? 'The free AI is back' : 'The free AI stopped answering', subject: ok ? 'The free AI answers again' : 'The free AI stopped answering', words: ok ? 'It answered its check just now.' : `Two checks in a row failed: ${why}\n\nOn the server, "systemctl status fidx-lite" says why.`, link: { text: 'Open Models', url: `${baseUrl}/admin#models` } }); },
});
/** When the main AI may be asked again after it failed, and what was wrong with it. */
const mainRest = { until: 0, why: null as string | null };
if (ifa) for (const s of SYMBOL_IDS) { const i = ifa.info(s); if (i.learnedAt) ifaStep(s, i.learnedAt); }
if (lite) { setTimeout(() => void models.tick(), 60_000); setInterval(() => void models.tick(), 600_000); }
/** Emails people switched on: new signals, and why a market moved far. The owner's gold signals already come from the scanner. */
const signalNote = (n: Note): OwnerMail => {
  if (n.kind === 'plan') return n.card as OwnerMail;
  if (n.kind === 'move') { const m = n.move, sp = specOf(m.symbol); return { title: moveTitle(m), subject: `${moveTitle(m)} in an hour`, tone: m.pct > 0 ? 'up' : 'down', sub: `${priceText(m.symbol, m.from)} to ${priceText(m.symbol, m.to)}, ${utc(m.at)}`, words: m.cause ? m.cause.why : 'No clear reason in the news. That happens often.', rows: causeRows(m), png: chartOf(sp.id, { candles: candleStore?.get(sp.id, 'M15', 120) ?? botSets(sp.id)?.M15, tf: 'M15' }), link: { text: 'Open the chart', url: `${baseUrl}/?symbol=${sp.id}` } }; }
  const s = n.row.signal!, sp = specOf(n.row.id), rec = n.row.record, setup: Setup = { ...s.full, symbol: sp.id }, link = { text: 'Open the chart', url: `${baseUrl}/?symbol=${sp.id}` }; if (!n.open) return { title: `New signal on ${sp.name}`, sub: 'Open Fidxtrade to see it.', link };
  return { title: `${s.direction === 'long' ? 'Buy' : 'Sell'} ${sp.name}`, subject: `${sideOf(setup, sp.name)} at ${priceText(sp.id, s.entry)}`, tone: s.direction === 'long' ? 'up' : 'down', sub: `New signal, ${utc(s.time)}`, ladder: setupSteps(setup), rows: [...setupRows(setup), { label: 'Why', value: s.reason }, ...(rec ? [{ label: 'Past signals here', value: `${rec.trades}, ${Math.round(rec.winRate * 100)}% won`, more: `${rec.avgR > 0 ? '+' : ''}${rec.avgR.toFixed(2)}R each` }] : []), ...(n.news ? [{ label: 'News', value: n.news }] : [])], png: chartOf(sp.id, { setup, candles: candleStore?.get(sp.id, 'M15', 120) ?? botSets(sp.id)?.M15 }), link };
};
const mailAlerts = mail && board ? createMailAlerts({ file: resolve(dataDir, 'mail-alerts.json'), rows: () => board.rows(), sees: access.sees, closed: (u) => !!accounts?.closed(u), skip: (e, id) => id === 'XAUUSD' && !!scanner && emailTo.some((x) => x.toLowerCase() === e), news: (id) => { const m = mind?.moves(20, 12 * 3_600_000).find((x) => x.symbol === id && x.cause); return m ? m.cause!.why : null; }, baseUrl, perDay: Math.max(1, Number(env.MAIL_ALERTS_PER_DAY || 10)), log,
  send: async (to, n, stop) => mailTo([to], { ...signalNote(n), foot: `You switched these emails on. Stop them: ${stop}` }, stop) }) : undefined;
if (mailAlerts) setInterval(() => void mailAlerts.tick(), 30_000);
if (mind) { setTimeout(() => void mind.tick(), 90_000); setInterval(() => void mind.tick(), 60_000); setInterval(newsStep, 3_600_000); setTimeout(newsStep, 120_000); }
/** What is switched on, for the owner's desk. */
const liteHealth = () => { const l = models.last('lite'), name = 'Free AI'; if (!lite) return { name, state: ai ? 'off' as const : 'warn' as const, note: `${ai ? '' : 'Nobody without a key gets an answer. '}On the server run: bash bwenge-trader/deploy/update.sh lite` }; return !lite.ready() || l?.ok === false ? { name, state: 'warn' as const, note: l?.ok === false ? l.text : 'It is not running' } : { name, state: 'on' as const, note: l ? `Last answer took ${Math.max(1, Math.round(l.ms / 1000))} s` : 'Running' }; };
const health = () => {
  const c = pay.desk().companies, on = (name: string, ok: boolean, yes: string, no: string, warn = false) => ({ name, state: ok ? (warn ? 'warn' as const : 'on' as const) : 'off' as const, note: ok ? yes : no });
  return [on('Prices', !!market, `${market?.ids.length ?? 0} markets, live`, 'LIVE_DATA is off'), on('AI', !!ai, mainRest.why ? `${mainRest.why}. ${lite?.ready() ? 'The free AI answers instead' : 'Nobody without a key gets an answer'}` : 'Answers people without a key of their own', 'Set ANTHROPIC_API_KEY', !!mainRest.why), liteHealth(), on('News pictures', !!pictures, 'On', 'Off'), on('Email', !!mail, mailConfig(env).from, 'Set RESEND_API_KEY'), on('Google sign-in', !!googleLogin, 'On', 'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET'), on('cTrader', !!ctrader, ctrader?.up ? 'Connected' : 'Connects when someone signs in', 'Set CTRADER_CLIENT_ID and CTRADER_CLIENT_SECRET'), on('Bwenge sign-in', !!sso, 'On', 'Set TRADER_SSO_SECRET'), on('Phone alerts', !!pushSender, 'On', 'Set the VAPID keys'),
    on('Cards', c.flutterwave !== 'off', c.flutterwave === 'on' ? 'Flutterwave' : c.flutterwave === 'test' ? 'Test key: only you can see it' : 'Set FLW_SECRET_HASH for quicker confirmation', 'Set FLW_SECRET_KEY', c.flutterwave !== 'on'), on('Binance Pay', c.binance === 'on', 'On', 'Set BINANCE_PAY_KEY and BINANCE_PAY_SECRET')];
};
/** The first letter a person gets. Someone who already used the site before these letters existed does not need one. */
const welcome = (user: string, email: string) => { if (!mail || !access.greet(user) || runlog.all().some((r) => r.user === user)) return; void mailTo([email], { title: 'Welcome to Fidxtrade', sub: 'Your account is ready.', words: 'Live charts, price alerts and a paper account are free. So are one AI answer and one live signal.\n\nStart on paper. Move to real money only when your own results say so.', link: { text: 'Open your charts', url: baseUrl } }); };
const OLD_HOSTS = ['trader.bwenge.space', 'www.fidxtrade.com'], mainHost = new URL(baseUrl).host;
const app = createApp({ version: __VERSION__, chatLearn, models, risk: (on, confirm) => risk.real(on, confirm), mainRest, ...(mind ? { mind } : {}), confirm, ...(mailAlerts ? { mailAlerts, ownerEmail: emailTo[0] ?? '' } : {}), ...(lite ? { lite } : {}), ...(ifa ? { ifa: ifaIdea } : {}), control, onAd: adMail, ...(admin ? { admin } : {}), ...(accounts ? { accounts } : {}), ...(googleLogin ? { google: googleLogin } : {}), ...(mail ? { sendCode } : {}), pay, health, business: { name: env.BUSINESS_NAME?.trim() || 'Fidxtrade', ...(env.CONTACT_EMAIL?.trim() ? { contact: env.CONTACT_EMAIL.trim() } : {}) }, ...(macro ? { macro } : {}), ...(pictures ? { pictures } : {}), ...(reads ? { reads } : {}), onSignIn: welcome, realMoney: env.REAL_MONEY === 'all' || env.REAL_MONEY === 'off' ? env.REAL_MONEY : 'owner', ...(ctrader ? { ctrader } : {}), ...(mainHost === 'fidxtrade.com' ? { mainUrl: baseUrl, oldHosts: OLD_HOSTS } : {}), broker, access, ads, aiOwn: analyst, ...(candleStore ? { held: candleStore.get } : {}), cacheFile: resolve(dataBase, 'history-cache.json'), keepFresh: !!history, older: market ? (tf, symbol, before) => market.past(symbol, tf, before) : undefined, charts, canEmail: (e) => !!mail && (e ? true : emailTo.length > 0), watches, ticks, ...(market ? { book: createBookFeed({ log }) } : {}), liveTtlMs: Math.max(5, Number(env.LIVE_TTL_SECONDS || 10)) * 1000, liveDailyBudget: Number(env.LIVE_DAILY_BUDGET || 20_000), memory: memoryApi, outlook: outlookNow, warm: (sym, get) => desk.warm(sym, get), runlog, paper, price: () => lastCandle()?.close ?? null, brain, backtest: backtest && everyTf('XAUUSD', backtest), backtests: Object.fromEntries(SYMBOL_IDS.filter((id) => id !== 'XAUUSD').flatMap((id) => { const b = backtestOf(id); return b ? [[id, everyTf(id, b)]] : []; })), board, wire: wire ? { list: wire.list, status: wire.status, events: () => { const t = Date.now(); return (news?.events() ?? []).filter((e) => e.impact !== 'low' && e.time > t - (releaseOf(e.title, e.country)?.rank === 1 ? 18 * 3_600_000 : 30 * 60_000) && e.time < t + 7 * 86_400_000).filter((e, i, all) => all.findIndex((x) => Math.round(x.time / 60_000) === Math.round(e.time / 60_000) && x.title === e.title && x.country === e.country) === i).slice(0, 80); } } : undefined, bot: botApi, botAdmins: (env.BOT_ADMINS ?? (allowedList.includes('*') ? '' : allowedList.join(','))).split(',').map((x) => x.trim().toLowerCase()).filter(Boolean), ai, webRoot: env.WEB_ROOT ? resolve(env.WEB_ROOT) : resolve(here, '../../web/dist'), history, login, sso, billing, alerts });
createServer((req, res) => void app(req, res)).listen(port, host, () => {
  log(`Fidxtrade on http://${host}:${port}  live data: ${market ? `${market.ids.length} markets from public feeds${env.KRAKEN_DATA === 'on' ? ' (Kraken on)' : ''}` : 'off (demo only)'}  login: ${login || sso ? `required${sso ? ' (Bwenge account)' : ''}${login ? ' (password)' : ''}` : 'NONE - anyone can open this'}`);
  log(`credits: ${billing ? 'AI answers are charged to each Bwenge account' : 'off (AI is free for everyone who can sign in)'}`);
  log(`free use: ${accounts && env.TRADER_BILLING !== 'off' ? 'one AI answer and one signal, then a plan or an own AI key' : 'no limits (credits are off)'}`);
  log(`autopilot: ${autopilot.status().enabled ? `on (max ${autopilot.status().cap} runs a day; AUTOPILOT=off turns it off)` : 'off'}`);
  log(`AI analyst: ${ai ? `on (${env.AI_MODEL || 'claude-sonnet-5-5'})` : 'off (needs ANTHROPIC_API_KEY)'}`);
  log(`alerts: scanner ${scanner ? 'on' : 'off (LIVE_DATA=off)'}  push: ${pushSender ? 'on' : 'off (needs VAPID keys)'}  email: ${mail ? `on, sent from ${mailConfig(env).from} (${emailTo.length} owner address${emailTo.length === 1 ? '' : 'es'}, plus each person's own for alerts)` : 'off (needs RESEND_API_KEY or SMTP_HOST)'}  events: ${kinds.join(',')}`);
  if (board) { log(`markets: ${SYMBOL_IDS.filter(watched).length} watched`); setTimeout(() => void board.tick(), 12_000); setInterval(() => void board.tick(), 20_000); }
  scanner?.start(); for (const { hub } of hubs) hub.start(); if (candleStore) setInterval(() => void candleStore.tick(), 5_000);
  if (backtest) setTimeout(() => void backtest.refresh(), 90_000);
  if (btcBacktest) setTimeout(() => void btcBacktest.refresh(), 120_000);
  // The learning loop, every 10 minutes: a new weekly brief when the week turns over (and a refresh now and then), and the edge table once a week from a full-year backtest.
  let edging = false, remembering = false, moving = false;
  const learn = () => {
    const t = Date.now(), st = store.load(), sets = scanner?.allSets();
    if (sets?.H1?.length && sets.D1?.length && (!st.brief || st.brief.weekStart !== weekStartOf(t) || t - st.brief.builtAt > 3 * 3_600_000)) { store.patch({ brief: buildBrief(sets, (st.run?.trends ?? {}) as Record<string, string>, news?.events() ?? [], t) }); log('weekly brief updated'); }
    if (backtest && !remembering && backtest.status().state === 'ready' && backtest.status().days >= 45 && (memory.size() === 0 || t - memory.info().builtAt > 7 * 86_400_000)) { remembering = true; backtest.run({ days: 365, strategies: 'both', exit: 'managed' }).then((r) => memory.rebuild(backtest.all?.() ?? [], r.replay)).then((n) => log(`signal memory built: ${n} setups`)).catch((e) => log(`signal memory failed: ${(e as Error).message}`)).finally(() => { remembering = false; }); }
    if (backtest && !moving && backtest.status().state === 'ready' && backtest.status().days >= 45 && (moves.size() === 0 || t - moves.info().builtAt > 6 * 3_600_000)) { moving = true; const first = moves.size() === 0; void moves.rebuildBars(backtest.all?.() ?? [], first ? {} : { since: moves.latest(), keep: true }).then((n) => { moves.evaluate(); log(`move book ${first ? 'built' : 'topped up'}: ${n} possible entries`); train('XAUUSD', true); }).catch((e) => log(`move book failed: ${(e as Error).message}`)).finally(() => { moving = false; }); }
    { const live = (st.run?.log ?? []).filter((l) => l.source === 'live'); let added = 0; for (const l of live) if (sets && memory.addLive(sets, l.signal)) added++; if (added) log(`signal memory: ${added} finished live signal${added > 1 ? 's' : ''} learned`); }
    if (backtest && !edging && backtest.status().state === 'ready' && backtest.status().days >= 45 && (!st.edge || t - st.edge.builtAt > 7 * 86_400_000 || (board && !board.hasRecord('XAUUSD')))) { edging = true; backtest.run({ days: 365, strategies: 'both', exit: 'managed' }).then((r) => { store.patch({ edge: buildEdge(r, Date.now()) }); board?.setRecord('XAUUSD', recordOf(r, Date.now())); log('edge table updated'); }).catch((e) => log(`edge table failed: ${(e as Error).message}`)).finally(() => { edging = false; }); }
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
  setTimeout(learn, 45_000); setInterval(learn, 60_000); setInterval(paperTick, 30_000); setTimeout(() => { for (const m of BOT_MARKETS) train(m); void botTick(); }, 20_000); setInterval(() => void botTick(), 30_000); if (ifa) { setTimeout(() => void ifaRound(), 180_000); setInterval(() => void ifaRound(), 1_200_000); } if (trend) { setTimeout(() => void trend.tick(), 15_000); setInterval(() => void trend.tick(), 60_000); } setTimeout(() => setInterval(() => void stopsTick(), 3_000), 25_000); setTimeout(() => void rebuildMissed(), 60_000); setInterval(() => void rebuildMissed(), 3_600_000); setInterval(() => void otherMarkets(), Math.max(60, Number(env.PAPER_POLL_SECONDS || 180)) * 1000); setInterval(() => void autopilot.tick(), 60_000);
});
