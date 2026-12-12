import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TwelveDataProvider, dropClosedMarket } from '@bwenge/data';
import { DEFAULT_SETTINGS, parseSettings } from '@bwenge/core';
import { ALL_KINDS, DEFAULT_KINDS, createPushSender, createResendSender, createSmtpSender, cleanSubscription, type AlertKind, type MailSender } from '@bwenge/notify';
import { createApp, type AlertsApi } from './app.js';
import { createAnalyst } from './ai.js';
import { createBilling } from './billing.js';
import { createBacktestService } from './btHistory.js';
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

const scanner = history ? new Scanner({ history, settings, store, kinds, baseUrl, push: pushSender, mail, emailTo, log }) : undefined;
const alerts: AlertsApi | undefined = scanner ? {
  publicKey: vapid?.publicKey, email: !!mail && emailTo.length > 0, kinds,
  subscribe: (sub) => { const st = store.load(); const i = st.subs.findIndex((s) => s.endpoint === sub.endpoint); if (i >= 0) st.subs[i] = sub; else if (st.subs.length >= 100) return 'full'; else st.subs.push(sub); store.save(st); return 'ok'; },
  unsubscribe: (endpoint) => { const st = store.load(); st.subs = st.subs.filter((s) => s.endpoint !== endpoint); store.save(st); },
  test: async (sub) => (pushSender ? pushSender(cleanSubscription(sub)!, { title: 'Bwenge test alert', body: 'Alerts are working on this device.', tag: 'bwenge-test', url: baseUrl }) : 'error'),
  snapshot: (token) => scanner.snapshotByToken(token),
} : undefined;

const ai = env.ANTHROPIC_API_KEY?.trim() ? createAnalyst({ apiKey: env.ANTHROPIC_API_KEY.trim(), model: env.AI_MODEL, baseUrl: env.ANTHROPIC_BASE_URL, getRun: () => store.load().run, dailyLimit: Number(env.AI_DAILY_LIMIT || 300), getCandles: (tf) => scanner?.latest(tf) ?? [], runBacktest: (p) => (backtest ? backtest.run(p) : Promise.reject(new Error('Backtests need the live data key on this server.'))) }) : undefined;
const backtest = provider ? createBacktestService({ provider, file: resolve(env.TRADER_DATA || resolve(here, '../../../data'), 'xauusd-m15.csv'), workerFile: resolve(here, 'btWorker.mjs'), log }) : undefined;
const app = createApp({ backtest, ai, webRoot: env.WEB_ROOT ? resolve(env.WEB_ROOT) : resolve(here, '../../web/dist'), history, login, sso, billing, alerts });
createServer((req, res) => void app(req, res)).listen(port, host, () => {
  log(`Bwenge Trader on http://${host}:${port}  live data: ${provider ? 'on' : 'off (demo only)'}  login: ${login || sso ? `required${sso ? ' (Bwenge account)' : ''}${login ? ' (password)' : ''}` : 'NONE - anyone can open this'}`);
  log(`credits: ${billing ? 'AI answers are charged to each Bwenge account' : 'off (AI is free for everyone who can sign in)'}`);
  log(`AI analyst: ${ai ? `on (${env.AI_MODEL || 'claude-sonnet-5-5'})` : 'off (needs ANTHROPIC_API_KEY)'}`);
  log(`alerts: scanner ${scanner ? 'on' : 'off (needs TWELVEDATA_API_KEY)'}  push: ${pushSender ? 'on' : 'off (needs VAPID keys)'}  email: ${mail ? `on (${emailTo.length} recipient${emailTo.length > 1 ? 's' : ''})` : 'off'}  events: ${kinds.join(',')}`);
  scanner?.start();
  if (backtest) setTimeout(() => void backtest.refresh(), 20_000);
});
