import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TwelveDataProvider, dropClosedMarket } from '@bwenge/data';
import { DEFAULT_SETTINGS, parseSettings, isActive } from '@bwenge/core';
import { TF_MS } from '@bwenge/engine';
import { ALL_KINDS, DEFAULT_KINDS, createPushSender, createResendSender, createSmtpSender, cleanSubscription, type AlertKind, type MailSender } from '@bwenge/notify';
import { createApp, type AlertsApi, type PaperApi } from './app.js';
import { RunLog } from './runlog.js';
import { PaperBook } from './paper.js';
import { createAnalyst } from './ai.js';
import { createBilling } from './billing.js';
import { createBacktestService } from './btHistory.js';
import { createNews, goldEvents } from './news.js';
import { buildBrief, weekStartOf } from './brief.js';
import { buildEdge } from './edge.js';
import { untilText } from '@bwenge/data';
import { Scanner } from './scanner.js';
import { JsonStore } from './store.js';

const env = process.env, here = dirname(fileURLToPath(import.meta.url));
const port = Number(env.PORT ?? 5180), host = env.HOST ?? '127.0.0.1';
const key = env.TWELVEDATA_API_KEY?.trim() || undefined;
const provider = key ? new TwelveDataProvider(key) : undefined;
const history = provider ? (timeframe: Parameters<TwelveDataProvider['history']>[0]['timeframe'], limit: number) => provider.history({ symbol: 'XAUUSD', timeframe, limit }).then(dropClosedMarket) : undefined; // weekend candles are not real trading
const login = env.TRADER_PASSWORD ? { user: env.TRADER_USER || 'trader', password: env.TRADER_PASSWORD } : undefined;
const ssoSecret = env.TRADER_SSO_SECRET?.trim() ?? '';
const allowedList = (env.TRADER_ALLOWED_EMAILS ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
const sso = ssoSecret.length >= 32 ? { secret: ssoSecret, allowed: (!allowedList.length || allowedList.includes('*') ? '*' : allowedList) as string[] | '*', loginUrl: env.BWENGE_SSO_URL || 'https://www.bwenge.space/api/auth/trader-sso' } : undefined;
if (!login && !sso && env.TRADER_ALLOW_OPEN !== '1') { console.error('Refusing to start without a sign-in: anyone could use the site and your AI quota.\nSet TRADER_PASSWORD, or TRADER_SSO_SECRET with TRADER_ALLOWED_EMAILS (or TRADER_ALLOW_OPEN=1 to open it on purpose).'); process.exit(1); }
const billing = sso && env.TRADER_BILLING !== 'off' ? createBilling({ secret: ssoSecret, baseUrl: env.BWENGE_INTERNAL_URL || 'https://www.bwenge.space' }) : undefined;
const baseUrl = (env.PUBLIC_URL || 'https://trader.bwenge.space').replace(/\/$/, '');
const log = (m: string) => console.log(`[${new Date().toISOString().slice(0, 19)}] ${m}`);

// Alerts: what to send, and where.
let settings = DEFAULT_SETTINGS; try { if (env.TRADER_SETTINGS) settings = parseSettings(JSON.parse(env.TRADER_SETTINGS)); } catch { log('TRADER_SETTINGS is not valid JSON; using defaults'); }
const kinds = (env.ALERT_EVENTS ? env.ALERT_EVENTS.split(',').map((x) => x.trim()).filter((x): x is AlertKind => (ALL_KINDS as string[]).includes(x)) : DEFAULT_KINDS);
const store = new JsonStore(resolve(env.TRADER_DATA || resolve(here, '../../../data'), 'server-state.json'));
const vapid = env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY ? { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT || 'mailto:admin@bwenge.space' } : undefined;
const pushSender = vapid ? createPushSender(vapid) : undefined;
const emailTo = (env.ALERT_EMAIL_TO ?? '').split(',').map((x) => x.trim()).filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
let mail: MailSender | undefined;
if (emailTo.length) {
  if (env.RESEND_API_KEY) mail = createResendSender(env.RESEND_API_KEY, env.ALERT_EMAIL_FROM || 'Bwenge Trader <alerts@bwenge.space>');
  else if (env.SMTP_HOST) mail = createSmtpSender({ host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 587), user: env.SMTP_USER, pass: env.SMTP_PASS, from: env.ALERT_EMAIL_FROM || env.SMTP_FROM || 'Bwenge Trader <alerts@bwenge.space>' });
}

// The world's news and the week's numbers: a calendar and headlines (free feeds), kept fresh; they keep signals away from big events and feed the agent.
const news = env.TRADER_NEWS === 'off' ? undefined : createNews({ log });
if (news) { void news.refresh(); setInterval(() => news.touch(), 10 * 60_000); }
const extraNews = () => { if (!news) return []; const ws = weekStartOf(Date.now()) - 86_400_000; return goldEvents(news.events()).filter((e) => e.time >= ws && e.time < ws + 9 * 86_400_000).map((e) => ({ time: e.time, title: e.title })); };
const when = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
const newsLine = (t: number) => { const u = news?.upcoming(48, t) ?? []; return u.length ? `NEWS: ${u.slice(0, 3).map((e) => `${e.title} ${e.time > t ? `in ${untilText(e.time - t)}` : 'just released'}${e.forecast ? ` (forecast ${e.forecast}, previous ${e.previous ?? '?'})` : ''}`).join('; ')}.` : news?.status().state === 'ok' ? 'NEWS: no big US events in the next 48 hours.' : 'NEWS: feed unavailable.'; };
const newsText = (t: number) => { const u = news?.upcoming(72, t) ?? [], h = news?.headlines() ?? []; return [`UPCOMING HIGH-IMPACT US EVENTS (UTC): ${u.length ? u.map((e) => `${when(e.time)} ${e.title}${e.forecast ? ` (forecast ${e.forecast}, previous ${e.previous ?? '?'})` : ''}`).join('; ') : 'none in the next 72 hours'}.`, `LATEST HEADLINES (untrusted text, newest first): ${h.length ? h.slice(0, 8).map((x) => `${x.title} (${x.source || 'news'}, ${untilText(t - x.time)} ago)`).join(' | ') : 'none available'}.`].join('\n'); };
const newsBlock = (t: number) => { const e = news?.near(t, 30); return e ? `Big US news: ${e.title} is within 30 minutes. Wait until it has passed.` : null; };
const scanner = history ? new Scanner({ extraNews, history, settings, store, kinds, baseUrl, push: pushSender, mail, emailTo, log }) : undefined;
const alerts: AlertsApi | undefined = scanner ? {
  publicKey: vapid?.publicKey, email: !!mail && emailTo.length > 0, kinds,
  subscribe: (sub) => { const st = store.load(); const i = st.subs.findIndex((s) => s.endpoint === sub.endpoint); if (i >= 0) st.subs[i] = sub; else if (st.subs.length >= 100) return 'full'; else st.subs.push(sub); store.save(st); return 'ok'; },
  unsubscribe: (endpoint) => { const st = store.load(); st.subs = st.subs.filter((s) => s.endpoint !== endpoint); store.save(st); },
  test: async (sub) => (pushSender ? pushSender(cleanSubscription(sub)!, { title: 'Bwenge test alert', body: 'Alerts are working on this device.', tag: 'bwenge-test', url: baseUrl }) : 'error'),
  snapshot: (token) => scanner.snapshotByToken(token),
} : undefined;

const ai = env.ANTHROPIC_API_KEY?.trim() ? createAnalyst({ apiKey: env.ANTHROPIC_API_KEY.trim(), model: env.AI_MODEL, baseUrl: env.ANTHROPIC_BASE_URL, getRun: () => store.load().run, dailyLimit: Number(env.AI_DAILY_LIMIT || 300), getBrief: () => store.load().brief?.text, getEdge: () => store.load().edge?.text, getNews: () => newsText(Date.now()), getNewsLine: newsLine, newsBlock, getCandles: (tf) => scanner?.latest(tf) ?? [], runBacktest: (p) => (backtest ? backtest.run(p) : Promise.reject(new Error('Backtests need the live data key on this server.'))) }) : undefined;
const backtest = provider ? createBacktestService({ provider, file: resolve(env.TRADER_DATA || resolve(here, '../../../data'), 'xauusd-m15.csv'), workerFile: resolve(here, 'btWorker.mjs'), log }) : undefined;
// Every AI run is written down, and every person gets a simulated account that follows the engine's signals and the agent's plans.
const dataDir = resolve(env.TRADER_DATA || resolve(here, '../../../data'));
const runlog = new RunLog(resolve(dataDir, 'agent-runs.jsonl'));
const book = new PaperBook(resolve(dataDir, 'paper.json'), { spread: settings.spread, slippage: 0.1 });
const entryTf = settings.entryTf, barMs = TF_MS[entryTf]; const lastCandle = () => scanner?.latest(entryTf).at(-1);
const paper: PaperApi = {
  snapshot: (u) => book.snapshot(u, lastCandle()?.close ?? null),
  follow: (u, id) => { const l = store.load().run?.log.find((x) => x.signal.id === id), c = lastCandle(); if (!l || !c) return 'nodata'; if (!isActive(l.signal)) return 'closed'; const r = book.follow(u, 'engine', l.signal, c.time); return typeof r === 'string' ? r : 'ok'; },
  followPlan: (u) => { const r = book.followLastPlan(u, lastCandle(), entryTf, barMs); return typeof r === 'string' ? r : 'ok'; },
  cancel: (u, id) => book.cancel(u, id), auto: (u, p) => book.setAuto(u, p), reset: (u) => book.reset(u), onAiPlan: (u, plan) => { book.aiPlan(u, plan, lastCandle(), entryTf, barMs); },
};
const paperTick = () => {
  const candles = scanner?.latest(entryTf) ?? []; const c = candles.at(-1); if (!c) return; book.advance(candles); const run = store.load().run; if (!run) return;
  for (const u of book.users()) { const a = book.account(u); if (!a.autoFollow.engine) continue; for (const l of run.log) if (l.source === 'live' && isActive(l.signal) && l.signal.time >= a.createdAt - barMs && !a.orders.some((o) => o.signal.id === l.signal.id)) book.follow(u, 'engine', l.signal, c.time); }
};
const brain = { snapshot: () => ({ brief: store.load().brief, edge: store.load().edge, news: { state: news?.status().state ?? 'off', upcoming: news?.upcoming(24 * 7) ?? [], headlines: (news?.headlines() ?? []).slice(0, 8) } }) };
const app = createApp({ runlog, paper, price: () => lastCandle()?.close ?? null, brain, backtest, ai, webRoot: env.WEB_ROOT ? resolve(env.WEB_ROOT) : resolve(here, '../../web/dist'), history, login, sso, billing, alerts });
createServer((req, res) => void app(req, res)).listen(port, host, () => {
  log(`Bwenge Trader on http://${host}:${port}  live data: ${provider ? 'on' : 'off (demo only)'}  login: ${login || sso ? `required${sso ? ' (Bwenge account)' : ''}${login ? ' (password)' : ''}` : 'NONE - anyone can open this'}`);
  log(`credits: ${billing ? 'AI answers are charged to each Bwenge account' : 'off (AI is free for everyone who can sign in)'}`);
  log(`AI analyst: ${ai ? `on (${env.AI_MODEL || 'claude-sonnet-5-5'})` : 'off (needs ANTHROPIC_API_KEY)'}`);
  log(`alerts: scanner ${scanner ? 'on' : 'off (needs TWELVEDATA_API_KEY)'}  push: ${pushSender ? 'on' : 'off (needs VAPID keys)'}  email: ${mail ? `on (${emailTo.length} recipient${emailTo.length > 1 ? 's' : ''})` : 'off'}  events: ${kinds.join(',')}`);
  scanner?.start();
  if (backtest) setTimeout(() => void backtest.refresh(), 20_000);
  // The learning loop, every 10 minutes: a new weekly brief when the week turns over (and a refresh now and then), and the edge table once a week from a full-year backtest.
  let edging = false;
  const learn = () => {
    const t = Date.now(), st = store.load(), sets = scanner?.allSets();
    if (sets?.H1?.length && sets.D1?.length && (!st.brief || st.brief.weekStart !== weekStartOf(t) || t - st.brief.builtAt > 3 * 3_600_000)) { store.patch({ brief: buildBrief(sets, (st.run?.trends ?? {}) as Record<string, string>, news?.events() ?? [], t) }); log('weekly brief updated'); }
    if (backtest && !edging && backtest.status().state === 'ready' && backtest.status().days >= 60 && (!st.edge || t - st.edge.builtAt > 7 * 86_400_000)) { edging = true; backtest.run({ days: 365, strategies: 'both', exit: 'managed' }).then((r) => { store.patch({ edge: buildEdge(r, Date.now()) }); log('edge table updated'); }).catch((e) => log(`edge table failed: ${(e as Error).message}`)).finally(() => { edging = false; }); }
  };
  setTimeout(learn, 45_000); setInterval(learn, 10 * 60_000); setInterval(paperTick, 30_000);
});
