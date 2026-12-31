import { brotliCompressSync, constants as Z, gzipSync } from 'node:zlib';
import type { BookFeed } from './book.js';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { BoardRow } from './board.js';
import type { WireItem } from './wire.js';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { bucketOf, TF_MS, type Candle, type Timeframe } from '@bwenge/engine';
import { cleanSubscription, type PushSubscription, type SendResult } from '@bwenge/notify';
import type { BacktestApi } from './btHistory.js';
import type { Models } from './models.js';
import type { RunLog } from './runlog.js';
import type { ChatLearn } from './chatLearn.js';
import type { DrawnEnd, DrawnIn } from './drawnPositions.js';
import { recentTurns } from './talkMemory.js';
import type { ChartSnap, PersonNote, SnapFilter } from './personMemory.js';
import type { Drawing } from '@bwenge/engine';
import type { PaperSnapshot } from './paper.js';
import { isSymbolId, marketStatus, releaseOf, specOf, statusFor, type SymbolId } from '@bwenge/data';
import { viewLine, FRAMES, type Frame, type CheckedPlan, type WaitLeg } from '@bwenge/core';
import { BT_TFS, normalizeParams } from './backtester.js';
import type { Lite } from './lite.js';
import { AiError, ownBrain, type Analyst, type AiTurn } from './ai.js';
import { providerOf } from './providers.js';
import { PLACES, readAd, type Place } from './ads.js';
import { createDesk, type DeskOptions } from './desk.js';
import type { Admin } from './admin.js';
import { createFront, type FrontOptions } from './front.js';
import { page, tradePage, restPage, signPage } from './pages.js';
import type { Switch } from './control.js';
import { describe as describeWatch, Watches } from './watches.js';
import { screen } from './screener.js';

export type HistoryFn = (tf: Timeframe, limit: number, symbol?: SymbolId) => Promise<Candle[]>;
/** What the server offers for alerts; the scanner and the subscription list sit behind it. */
export interface AlertsApi {
  publicKey?: string; email: boolean; kinds: string[];
  subscribe(sub: PushSubscription, user?: string, markets?: string[]): 'ok' | 'full'; unsubscribe(endpoint: string): void; test(sub: PushSubscription): Promise<SendResult>;
  snapshot(token: string): Uint8Array | null;
}
/** Bwenge accounts pay for the AI with their own credits. The trader site never holds anyone's balance; the main site does. */
export interface Billing {
  check(userId: string): Promise<{ ok: true } | { ok: false; status: number; error: string; upgradeUrl?: string }>;
  charge(userId: string, usage: { model: string; input: number; output: number }): Promise<number | null>;
  me(userId: string): Promise<{ plan: string; wallet: number; dayUsed: number; dayLimit: number | null; /** What the plans cost, when the main site says so. */ plans?: Array<{ name: string; rwf: number }> } | null>;
}
export interface BrainApi { snapshot(symbol?: SymbolId): { brief?: import('./brief.js').Brief; edge?: import('./edge.js').Edge; review?: import('./review.js').Review; autopilot?: unknown; news: { state: string; upcoming: import('./news.js').CalEvent[]; headlines: import('./news.js').Headline[] } } }
/** The simulated account. Every call is for one person; nothing here can place a real order. */
/** Each person's chart memory (see personMemory.ts). */
export interface ChartsApi {
  list(user: string, f: SnapFilter): { charts: ChartSnap[]; count: { charts: number; failed: number; wins: number; notes: number; talks: number }; notes: PersonNote[] };
  get(user: string, id: string): ChartSnap | null;
  /** A chart the person saved: the server adds the candles itself; the page sends what it drew. */
  save(user: string, x: { symbol: SymbolId; drawings: Drawing[]; note?: string; title?: string; plan?: ChartSnap['plan'] }): ChartSnap | null;
  remove(user: string, id: string): boolean;
  remember(user: string, text: string): PersonNote | null;
  forget(user: string, text: string): number;
  /** Longs and shorts that are drawn on the chart: the server follows them and says which have ended. */ drawn?(user: string, symbol: SymbolId, list: DrawnIn[], gone: string[]): Promise<DrawnEnd[]>;
  /** The conversation so far, and starting a new one. What was said before stays in the memory. */ chat?(user: string, after?: number): Array<AiTurn & { at: number; first?: true }>; newChat?(user: string): void;
  /** Every AI answer: kept as a conversation, and as a chart when it drew or planned something. */
  answered(user: string, symbol: SymbolId, kind: string, question: string, r: { answer: string; drawings?: Drawing[]; plan?: ChartSnap['plan']; verdict?: string }): void;
}
const frameIn = (x: unknown): Frame | undefined => FRAMES.find((f) => f === x);
export interface PaperApi { /** The AI's decision on a market, for this person. */ decision?(user: string, symbol: SymbolId, frame?: Frame): Promise<{ thesis: import('@bwenge/core').Thesis; waiting: boolean }>; /** Places it on the demo account, if it is still the one they saw. */ decide?(user: string, symbol: SymbolId, seen?: number[], frame?: Frame): Promise<{ result: string; error?: string }>; decisions?(): { markets: unknown[]; turns: unknown[] }; snapshot(user: string): PaperSnapshot; follow(user: string, signalId: string): string; followPlan(user: string, /** The plan they were looking at. */ seen?: { symbol: SymbolId; entry: number }): string; cancel(user: string, id: string): boolean; order(user: string, req: { direction: 'long' | 'short'; lots?: number; stop: number; target?: number; entry?: number; pair?: WaitLeg; from?: 'ai' | 'manual'; symbol?: SymbolId }): Promise<{ result: string; error?: string }>; auto(user: string, p: { engine?: boolean; ai?: boolean }): void; /** May the AI learn from when this person trades? */ teach?(user: string, on: boolean): void; reset(user: string): void; onAiPlan(user: string, plan: CheckedPlan, symbol?: SymbolId): void }
/** What the owner may change on the bot. Moving to another account, or away from orders that wait, needs `confirm`. */
export interface BotAsk { on?: boolean; riskPercent?: number; dailyLossR?: number; brains?: { model?: boolean; engine?: boolean; ifa?: boolean; trend?: boolean }; entry?: 'market' | 'stops'; mode?: 'paper' | 'real'; account?: string; confirm?: boolean; stops?: unknown }
/** The AI bot. `user` is the owner who asks, or null for anyone else: what happens at the owner's broker is told to them alone. */
export interface BotApi { status(user?: string | null): object; control(p: BotAsk, user: string | null): object; /** Looks for a setup now. */ look(user: string | null): Promise<object>; /** Takes the waiting orders off. */ drop(user: string | null): object; fund(amount: number): { ok: boolean; error?: string }; train(): object }
/** The signal memory: how similar past setups ended, and a CSV of every stored signal. */
type MemInfo = { size: number; wins: number; builtAt: number; building: boolean; bySource?: Record<string, number> };
export interface MemoryApi { info(symbol?: SymbolId): MemInfo; evaluate(symbol?: SymbolId): import('./memory.js').Evaluation; csv(onlyWon: boolean, book?: 'signals' | 'moves', symbol?: SymbolId): string; /** The book of every possible buy and sell. */ moves?: { info(symbol?: SymbolId): MemInfo; evaluate(symbol?: SymbolId): import('./memory.js').Evaluation } }
export interface AppOptions {
  /** The IFA brain's idea for a market, or null. */
  /** How the models do, for the owner. */ models?: Models; /** Puts the bot's real orders under the risk manager, or takes them out. A sentence says why not. */ risk?: (on: boolean, confirm: boolean) => string | null;
  /** What /healthz says this is, so an update can be checked from outside. */ version?: string;
  ifa?: (symbol: SymbolId) => Promise<import('./ifaBrain.js').IfaIdea | null>;
  /** Where the candle cache is kept between restarts, so the chart is instant even right after one (the first answer is the saved candles; fresh ones follow). */
  cacheFile?: string;
  /** Keep the candles of the charts people have looked at lately fresh in the background, one request every few seconds, so opening the chart never waits for the data vendor. */
  keepFresh?: boolean; /** How often the background top-up looks (ms, default 8 000: one request each time) and how long a change waits before it is saved (ms, default 15 000). */ keepFreshMs?: number; cacheSaveMs?: number;
  /** Candles already in memory and current, or null. */ held?: (symbol: SymbolId, tf: Timeframe, limit: number) => Candle[] | null;
  /** Candles from before a moment, for someone scrolling back. */
  older?: (tf: Timeframe, symbol: SymbolId, before: number) => Promise<Candle[]>;
  /** Whether an alert can be emailed to this address (undefined = the owner's ALERT_EMAIL_TO list). False when no mail service is set up. */
  canEmail?: (email?: string) => boolean;
  /** Levels the agent was asked to watch. The server (index.ts) checks them and sends the alerts. */
  watches?: import('./watches.js').Watches;
  /** Real-time ticks per market. When flowing, that market's live candle moves on every tick. */
  ticks?: Partial<Record<SymbolId, import('./ticks.js').TickFeed>>;
  /** How long the forming candle is shared between viewers (ms, default 30 000) and how many vendor calls a day it may use (default 400, so the free plan keeps room for everything else). */
  liveTtlMs?: number; liveDailyBudget?: number;
  /** What the learned model expects now for a buy and a sell, with its honest test. Gold only. */
  outlook?: (symbol: SymbolId) => Promise<(import('./predict.js').Outlook & { asOf: number; price: number | null; moves: number }) | null> | (import('./predict.js').Outlook & { asOf: number; price: number | null; moves: number }) | null;
  memory?: MemoryApi;
  /** Each person's saved charts, notes and conversations. */ charts?: ChartsApi;
  /** Every AI run is written down here. */
  /** Loads the data the AI needs for a market other than gold (the scanner covers gold). */ warm?: (symbol: SymbolId, get: (tf: Timeframe) => Promise<Candle[]>) => Promise<void>;
  /** The person who runs the site, with a password of their own. */ admin?: Admin; /** The admin's switches, notice, costs and log. */ control?: import('./control.js').Control;
  /** The AI bot, and the emails allowed to control it (the owner's password login always can). */ bot?: BotApi; botAdmins?: string[];
  runlog?: RunLog; /** Learns from answers that went wrong. */ chatLearn?: ChatLearn; paper?: PaperApi; /** The latest price, for the run log. */ price?: () => number | null;
  /** Each person's own MetaTrader 5, through the add-on. */ broker?: import('./broker.js').BrokerApi; /** Signing in at cTrader, when the site has an app there. */ ctrader?: Pick<import('./ctrader.js').Ctrader, 'start' | 'finish' | 'status' | 'forget'>; /** Who may send orders to a real account. */ realMoney?: 'off' | 'owner' | 'all';
  /** The weekly brief, the edge table and the news, for the Brief tab. */
  brain?: BrainApi;
  /** Every market at a glance: price, change, live signal and measured record. */ board?: { rows(): BoardRow[] };
  /** Headlines as they arrive, and the calendar's coming events. */ wire?: { list(limit?: number): WireItem[]; status(): { at: number; feeds: number }; events(): Array<{ time: number; title: string; country: string; impact: string; forecast?: string; previous?: string }> };
  /** Demo trades confirmed from an email. */ confirm?: import('./mailConfirm.js').MailConfirm;
  /** Why markets moved and what news did to them. */ mind?: import('./newsMind.js').NewsMind; /** Emails people switch on for themselves. */ mailAlerts?: import('./mailAlerts.js').MailAlerts; /** Where the owner's own go: they sign in without an address. */ ownerEmail?: string;
  /** The numbers behind NFP, CPI and the like. */ macro?: import('./macro.js').Macro; /** The pictures of the stories. */ pictures?: import('./pictures.js').Pictures; /** What a headline may do to prices, by the AI. */ reads?: import('./newsread.js').NewsReader;
  /** People, signing in by email and Google, and money. */ accounts?: import('./accounts.js').Accounts; google?: FrontOptions['google']; sendCode?: FrontOptions['sendCode']; pay?: import('./pay.js').Pay; business?: FrontOptions['business']; health?: DeskOptions['health'];
  billing?: Billing; /** When our own AI may be asked again after it failed, and what was wrong. */ mainRest?: { until: number; why: string | null }; /** Free uses, plans and people's own AI keys. Undefined = everything is open. */ access?: import('./access.js').Access; /** Answers with a person's own key when the server has none of its own. */ /** A small model on our own server, free for everyone. Without it nothing changes. */ lite?: Lite; aiOwn?: Analyst; /** The sponsor's line. */ ads?: import('./ads.js').Ads; /** Told when a sponsor asks, and when the owner says yes. */ onAd?: (what: 'asked' | 'agreed' | 'started', ad: import('./ads.js').Ad) => void;
  /** Told each time someone comes in through their Bwenge account. */ onSignIn?: (user: string, email: string, fresh: boolean) => void;
  /** The site's main address. A page opened on an older address goes there; add-ons and devices set up earlier keep working where they are. */ mainUrl?: string; oldHosts?: string[];
  /** Real-history backtests. Undefined = no data key. */
  backtest?: BacktestApi; /** Backtests of other markets (bitcoin), when this server keeps their history. */ backtests?: Partial<Record<SymbolId, BacktestApi>>;
  /** The AI analyst. Undefined when no Anthropic key is set. */
  ai?: Analyst;
  alerts?: AlertsApi; /** The order book of the market someone is looking at. */ book?: BookFeed;
  webRoot: string;
  /** Fetches candles from the data vendor. Undefined = no key configured (live data off). */
  history?: HistoryFn;
  /** If set, the site asks for this password on a login page and then keeps a session cookie. HTTP Basic (user + password) also works, for scripts and curl. */
  login?: { user: string; password: string };
  /** Sign in with the main Bwenge account. The main site sends a short signed ticket; only the listed emails (or '*') get in. */
  sso?: { secret: string; allowed: string[] | '*'; loginUrl: string };
  now?: () => number;
  /** Requests per minute per visitor for /api routes. */
  ratePerMinute?: number;
}

const TFS = new Set<string>(['M1', 'M5', 'M15', 'H1', 'H4', 'D1']);
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.map': 'application/json', '.txt': 'text/plain; charset=utf-8' };
// Nothing from another site may run or show inside the app.
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const FETCH_LIMIT = 500;

/** How long a fetched candle list stays valid: until just after the next candle of that timeframe closes, so the vendor is asked at most once per candle. */
export const validUntil = (tf: Timeframe, fetchedAt: number, delayMs = 5000) => (Math.floor((fetchedAt - delayMs) / TF_MS[tf]) + 1) * TF_MS[tf] + delayMs;

const SESSION_MS = 30 * 86_400_000;
const digest = (s: string) => createHash('sha256').update(s).digest();
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

const packed = new Map<string, Buffer>();
/** Brotli for the app's own files (packed once and kept), gzip for answers that change every time: it is quicker to make. */
const packing = (accept: unknown, kept: boolean): 'br' | 'gzip' | null => { const a = String(accept ?? ''); return kept && /\bbr\b/.test(a) ? 'br' : /\bgzip\b/.test(a) ? 'gzip' : null; };
const pack = (how: 'br' | 'gzip', body: string | Buffer, kept: boolean) => (how === 'br' ? brotliCompressSync(body, { params: { [Z.BROTLI_PARAM_QUALITY]: 9 } }) : gzipSync(body, { level: kept ? 9 : 4 }));

/** The whole server as one request handler, so it can be run by Node's http server or called directly in tests. */
export function createApp(opts: AppOptions) {
  /** One market's order book and trades, live. */
  function bookOpen(req: IncomingMessage, res: ServerResponse, sym: string) {
    if (!isSymbolId(sym)) return json(res, 400, { error: 'Unknown market.' }); const coin = specOf(sym).vendor.hyperliquid; if (!opts.book || !coin) return json(res, 404, { error: 'No order book for this market.' }); if (books.size >= 1000) return json(res, 503, { error: 'Too many live viewers.' });
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': CSP }); res.write('retry: 3000\n\n'); books.add(res);
    const off = opts.book.watch(coin, (b) => { res.write(`data: ${JSON.stringify(b)}\n\n`); }), beat = setInterval(() => res.write(': ping\n\n'), 15_000); beat.unref?.(); req.on('close', () => { books.delete(res); clearInterval(beat); off(); });
  }
  const books = new Set<ServerResponse>();
  const now = opts.now ?? Date.now, rate = opts.ratePerMinute ?? 120; const root = resolve(opts.webRoot);
  const cache = new Map<string, { at: number; candles: Candle[] }>(); const inflight = new Map<string, Promise<Candle[]>>();
  const hits = new Map<string, { n: number; reset: number }>(); const tries = new Map<string, { n: number; reset: number }>();
  const guarded = !!(opts.login || opts.sso || opts.admin), admins = [...(opts.botAdmins ?? []), ...(opts.admin ? [opts.admin.email] : [])];
  const sessionKey = guarded ? createHash('sha256').update(`bwenge-session|${opts.login?.password ?? opts.sso?.secret ?? ''}${opts.admin ? `|${opts.admin.key}` : ''}`).digest() : null;
  const usedTickets = new Map<string, number>();
  /** Checks a ticket from the main site: signature, age, single use, and that the email is allowed. Returns the email or null. */
  const checkTicket = (t: string): { userId: string; email: string; proved: boolean } | null => {
    if (!opts.sso) return null; const [body = '', mac = ''] = t.split('.'); const want = createHmac('sha256', opts.sso.secret).update(body).digest('base64url');
    if (!body || mac.length !== want.length || !timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null;
    let p: { u?: unknown; e?: unknown; x?: unknown; j?: unknown; v?: unknown }; try { p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return null; }
    const n = now(); if (typeof p.u !== 'string' || !p.u || p.u.length > 80 || typeof p.e !== 'string' || typeof p.j !== 'string' || typeof p.x !== 'number' || p.x < n || p.x > n + 120_000) return null;
    for (const [k, v] of usedTickets) if (v < n) usedTickets.delete(k); if (usedTickets.has(p.j)) return null; usedTickets.set(p.j, p.x);
    const email = p.e.toLowerCase(); return opts.sso.allowed === '*' || opts.sso.allowed.includes(email) || email === opts.admin?.email ? { userId: p.u, email, proved: p.v === true } : null;
  };
  type Who = { u: string; e: string };
  /** The session cookie says who is signed in: a Bwenge account (its id and email) or the owner's password. It is signed, so it cannot be edited. */
  const makeCookie = (secure: boolean, who: Who) => { const payload = Buffer.from(JSON.stringify({ x: now() + SESSION_MS, u: who.u, e: who.e })).toString('base64url'), mac = createHmac('sha256', sessionKey!).update(payload).digest('base64url'); return `bw_session=${payload}.${mac}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MS / 1000}${secure ? '; Secure' : ''}`; };
  /** Something kept for ten minutes between two pages. Its seal differs from the session's, so neither can pass for the other. */
  const noteSeal = (payload: string) => createHmac('sha256', sessionKey!).update(`note|${payload}`).digest('base64url');
  const note = (value: object) => { const p = Buffer.from(JSON.stringify({ ...value, x: now() + 600_000 })).toString('base64url'); return `fx_sign=${p}.${noteSeal(p)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600`; };
  const readNote = (req: IncomingMessage): any => { const m = /(?:^|;\s*)fx_sign=([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)/.exec(String(req.headers.cookie ?? '')); if (!m || !sessionKey || !same(m[2]!, noteSeal(m[1]!))) return null; try { const v = JSON.parse(Buffer.from(m[1]!, 'base64url').toString('utf8')); return v.x >= now() ? v : null; } catch { return null; } };
  const sessionOf = (req: IncomingMessage): Who | null => {
    const m = /(?:^|;\s*)bw_session=([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)/.exec(String(req.headers.cookie ?? '')); if (!m || !sessionKey) return null;
    const want = createHmac('sha256', sessionKey).update(m[1]!).digest('base64url'); if (m[2]!.length !== want.length || !timingSafeEqual(Buffer.from(m[2]!), Buffer.from(want))) return null;
    try { const p = JSON.parse(Buffer.from(m[1]!, 'base64url').toString('utf8')) as { x?: unknown; u?: unknown; e?: unknown }; if (typeof p.x !== 'number' || p.x < now() || typeof p.u !== 'string' || opts.accounts?.closed(p.u)) return null; const e = typeof p.e === 'string' ? p.e : ''; opts.accounts?.seen(p.u, e); return { u: p.u, e }; } catch { return null; }
  };
  const goodCookie = (req: IncomingMessage) => sessionOf(req) !== null;
  const OWNER: Who = { u: 'owner', e: '' };
  /** The owner, or an address the owner listed. A listed address counts only once it was proved to belong to the person. */
  /** A switch of the admin's. It never stops an admin. */
  const on = (s: Switch) => opts.control?.on(s) ?? true, allows = (s: Switch, w: Who | null) => on(s) || !guarded || isAdmin(w), wrote = (req: IncomingMessage, what: string) => opts.control?.wrote(whoIs(req)?.e || 'Owner', what);
  const isAdmin = (w: Who | null) => !!w && (w.u === 'owner' || (!!w.e && admins.includes(w.e.toLowerCase()) && (!opts.accounts || !!opts.accounts.get(w.u)?.proved)));
  const whoIs = (req: IncomingMessage): Who | null => { const w = sessionOf(req) ?? (goodBasic(req) ? OWNER : null); if (w && w.u !== 'owner' && opts.access && isAdmin(w)) opts.access.trust(w.u); return w; };
  const goodBasic = (req: IncomingMessage) => { const m = /^Basic (.+)$/.exec(String(req.headers.authorization ?? '')); if (!m || !opts.login) return false; const [u = '', ...rest] = Buffer.from(m[1]!, 'base64').toString('utf8').split(':'); return same(u, opts.login.user) && same(rest.join(':'), opts.login.password); };
  const readForm = (req: IncomingMessage): Promise<URLSearchParams> => new Promise((ok, no) => { let n = 0; const parts: Buffer[] = []; req.on('data', (c: Buffer) => { n += c.length; if (n > 2048) { no(new Error('too big')); req.destroy(); } else parts.push(c); }); req.on('end', () => ok(new URLSearchParams(Buffer.concat(parts).toString('utf8')))); req.on('error', no); });

  const send = (res: ServerResponse, code: number, body: string | Buffer, type: string, extra: Record<string, string> = {}) => {
    // A streamed answer has already sent its headers: the last line carries the result and its status.
    if (res.headersSent) { if (!res.writableEnded) res.end(`{"final":${body.toString()},"status":${code}}\n`); return; }
    // Text travels compressed when the browser can take it: the app and its candles arrive several times smaller.
    const q = res.req, how = q?.method === 'GET' && !('Content-Encoding' in extra) && /^(text|application\/(json|javascript|manifest)|image\/svg)/.test(type) && body.length > 1400 ? packing(q.headers['accept-encoding'], !!extra['X-Keep']) : null;
    if (how) { const k = extra['X-Keep']; let z = k ? packed.get(`${how}|${k}`) : undefined; if (!z) { z = pack(how, body, !!k); if (k) { if (packed.size > 80) packed.clear(); packed.set(`${how}|${k}`, z); } } body = z; extra = { ...extra, 'Content-Encoding': how, Vary: 'Accept-Encoding' }; }
    delete extra['X-Keep'];
    res.writeHead(code, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': CSP, 'X-Frame-Options': 'DENY', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', ...extra }); res.end(body);
  };
  const json = (res: ServerResponse, code: number, o: unknown, extra: Record<string, string> = {}) => send(res, code, JSON.stringify(o), 'application/json; charset=utf-8', { 'Cache-Control': 'no-store', ...extra });
  const who = (req: IncomingMessage) => { const loop = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? ''); const xf = loop ? String(req.headers['x-forwarded-for'] ?? '').split(',')[0]!.trim() : ''; return xf || req.socket.remoteAddress || 'unknown'; };
  const limited = (ip: string, max = rate) => { const t = now(); const h = hits.get(ip); if (!h || t > h.reset) { hits.set(ip, { n: 1, reset: t + 60_000 }); if (hits.size > 5000) hits.clear(); return false; } h.n++; return h.n > max; };
  /**
   * Has this person asked too often? Each account has its own count, with room for a phone and a few tabs, because many people on one mobile
   * network share an address. Without an account, or with the shared owner password, the address is counted.
   */
  const caller = (req: IncomingMessage) => { const w = whoIs(req); return w && w.u !== 'owner' ? `account ${w.u}` : who(req); };
  const busy = (req: IncomingMessage, times = 1, kind = 'read') => { const id = caller(req); return limited(`${kind} ${id}`, rate * times * (id.startsWith('account ') && kind !== 'work' ? 3 : 1)); };

  // The forming candle, shared by everyone watching: one vendor call per interval no matter how many people have the chart open.
  const liveCache = new Map<SymbolId, { at: number; candle: Candle | null }>(), liveInflight = new Map<SymbolId, Promise<void>>(); let liveDay = '', liveUsed = 0;
  async function liveTick(symbol: SymbolId): Promise<{ candle: Candle | null; at: number; capped: boolean; closed: boolean }> {
    const t = now(), hit = liveCache.get(symbol), ttl = opts.liveTtlMs ?? 30_000, day = new Date(t).toISOString().slice(0, 10); if (day !== liveDay) { liveDay = day; liveUsed = 0; }
    const base = () => ({ candle: liveCache.get(symbol)?.candle ?? null, at: liveCache.get(symbol)?.at ?? 0 });
    if (!statusFor(symbol, t).open) return { ...base(), capped: false, closed: true };
    if (hit && t - hit.at < ttl) return { ...base(), capped: false, closed: false };
    if (liveUsed >= (opts.liveDailyBudget ?? 400)) return { ...base(), capped: true, closed: false };
    let p = liveInflight.get(symbol); if (!p) { liveUsed++; p = opts.history!('M5', 2, symbol).then((c) => { liveCache.set(symbol, { at: now(), candle: c[c.length - 1] ?? null }); }).catch(() => { liveCache.set(symbol, { at: now(), candle: hit?.candle ?? null }); }).finally(() => liveInflight.delete(symbol)); liveInflight.set(symbol, p); }
    await p; return { ...base(), capped: false, closed: false };
  }

  // Live stream (Server-Sent Events): every tick is pushed to the open charts about 8 times a second at most, with one shared subscription per market.
  type Sse = { clients: Set<ServerResponse>; off: (() => void) | null; pending: import('./ticks.js').TickInfo | null; timer: ReturnType<typeof setTimeout> | null; beat: ReturnType<typeof setInterval> | null };
  const sseBy = new Map<SymbolId, Sse>(); const sseOf = (s: SymbolId): Sse => { let x = sseBy.get(s); if (!x) { x = { clients: new Set(), off: null, pending: null, timer: null, beat: null }; sseBy.set(s, x); } return x; };
  const mergeTick = (sym: SymbolId, tk: import('./ticks.js').TickInfo): Candle => {
    const v = liveCache.get(sym)?.candle, c = v && v.time === tk.candle.time ? { time: v.time, open: v.open, high: Math.max(v.high, tk.candle.high), low: Math.min(v.low, tk.candle.low), close: tk.price } : tk.candle;
    // Just after a start the ticks have not seen the whole five minutes; the finished minutes have.
    const m = opts.held?.(sym, 'M1', 6)?.filter((x) => x.time >= c.time && x.time < c.time + TF_MS.M5); if (!m?.length || m[0]!.time !== c.time) return c;
    return { ...c, open: m[0]!.open, high: Math.max(c.high, ...m.map((x) => x.high)), low: Math.min(c.low, ...m.map((x) => x.low)) };
  };
  const sseFlush = (sym: SymbolId) => { const x = sseOf(sym); x.timer = null; const tk = x.pending; x.pending = null; if (!tk || x.clients.size === 0) return; const data = `data: ${JSON.stringify({ candle: mergeTick(sym, tk), ...(tk.candle1 ? { m1: tk.candle1 } : {}), at: tk.at })}\n\n`; for (const r of x.clients) r.write(data); };
  const sseStop = (sym: SymbolId) => { const x = sseOf(sym); if (x.clients.size > 0) return; x.off?.(); x.off = null; if (x.beat) clearInterval(x.beat); x.beat = null; if (x.timer) clearTimeout(x.timer); x.timer = null; };
  function sseOpen(req: IncomingMessage, res: ServerResponse, sym: SymbolId) {
    const feed = opts.ticks?.[sym]; if (!feed) return json(res, 404, { error: 'No real-time feed for this market on this server.' }); const x = sseOf(sym); if ([...sseBy.values()].reduce((n, y) => n + y.clients.size, 0) >= 2000) return json(res, 503, { error: 'Too many live viewers.' });
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': CSP }); res.write('retry: 3000\n\n'); x.clients.add(res);
    if (!x.off) { x.off = feed.subscribe((tk) => { x.pending = tk; if (!x.timer) x.timer = setTimeout(() => sseFlush(sym), 40); }); x.beat = setInterval(() => { for (const r of x.clients) r.write(': ping\n\n'); }, 15_000); x.beat.unref?.(); }
    const cur = feed.latest(); if (cur) res.write(`data: ${JSON.stringify({ candle: mergeTick(sym, cur), ...(cur.candle1 ? { m1: cur.candle1 } : {}), at: cur.at })}\n\n`);
    req.on('close', () => { x.clients.delete(res); sseStop(sym); });
  }

  const olderCache = new Map<string, Promise<Candle[]>>();
  // Every market's price on one stream, for the list, the search and the signal line: only what changed, four times a second.
  const pxClients = new Set<ServerResponse>(), pxLast = new Map<string, number>(); let pxDirty = new Set<string>(), pxOff: Array<() => void> = [], pxTimer: ReturnType<typeof setInterval> | null = null, pxBeat = 0;
  function pricesOpen(req: IncomingMessage, res: ServerResponse) {
    const feeds = Object.entries(opts.ticks ?? {}); if (!feeds.length) return json(res, 404, { error: 'No live prices on this server.' }); if (pxClients.size >= 2000) return json(res, 503, { error: 'Too many live viewers.' });
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': CSP }); res.write('retry: 3000\n\n');
    if (!pxTimer) {
      for (const [id, f] of feeds) pxOff.push(f!.subscribe((t) => { if (pxLast.get(id) !== t.price) { pxLast.set(id, t.price); pxDirty.add(id); } }));
      pxTimer = setInterval(() => { if (!pxDirty.size) { if (++pxBeat % 60 === 0) for (const r of pxClients) r.write(': ping\n\n'); return; } const data = `data: ${JSON.stringify(Object.fromEntries([...pxDirty].map((id) => [id, pxLast.get(id)])))}\n\n`; pxDirty = new Set(); for (const r of pxClients) r.write(data); }, 250); pxTimer.unref?.();
    }
    const cur = Object.fromEntries(feeds.flatMap(([id, f]) => { const p = f!.latest()?.price; return p ? [[id, p]] : []; })); res.write(`data: ${JSON.stringify(cur)}\n\n`); pxClients.add(res);
    req.on('close', () => { pxClients.delete(res); if (pxClients.size) return; for (const off of pxOff) off(); pxOff = []; if (pxTimer) clearInterval(pxTimer); pxTimer = null; });
  }

  // The chart must open instantly. So: the candle cache survives a restart (saved to a file); a request is answered from the cache at once, even when it has just expired,
  // and the vendor is asked in the background; and the charts people look at stay fresh on their own, one vendor request every few seconds (the free plan allows eight a minute).
  const asked = new Map<string, number>(); let saveTimer: ReturnType<typeof setTimeout> | null = null;
  const saveSoon = () => { if (!opts.cacheFile || saveTimer) return; saveTimer = setTimeout(() => { saveTimer = null; try { mkdirSync(dirname(opts.cacheFile!), { recursive: true }); const tmp = `${opts.cacheFile}.tmp`; writeFileSync(tmp, JSON.stringify({ v: 1, items: Object.fromEntries([...cache.entries()].map(([k, v]) => [k, { at: v.at, candles: v.candles.slice(-FETCH_LIMIT) }])) })); renameSync(tmp, opts.cacheFile!); } catch { /* the cache is only a speed-up */ } }, opts.cacheSaveMs ?? 15_000); saveTimer.unref?.(); };
  if (opts.cacheFile) { try { if (existsSync(opts.cacheFile)) { const j = JSON.parse(readFileSync(opts.cacheFile, 'utf8')) as { items?: Record<string, { at: number; candles: Candle[] }> }; for (const [k, v] of Object.entries(j.items ?? {})) if (/^[A-Z0-9]+:(M1|M5|M15|H1|H4|D1)$/.test(k) && Array.isArray(v?.candles) && v.candles.length && Number.isFinite(v.at)) cache.set(k, { at: v.at, candles: v.candles }); } } catch { /* start with an empty cache */ } }
  function refetch(tf: Timeframe, symbol: SymbolId): Promise<Candle[]> {
    const key = `${symbol}:${tf}`; let p = inflight.get(key);
    if (!p) { p = opts.history!(tf, FETCH_LIMIT, symbol).then((c) => { cache.set(key, { at: now(), candles: c }); saveSoon(); return c; }).finally(() => inflight.delete(key)); inflight.set(key, p); }
    return p;
  }
  async function candles(tf: Timeframe, symbol: SymbolId = 'XAUUSD'): Promise<{ candles: Candle[]; stale: boolean }> {
    const held = opts.held?.(symbol, tf, FETCH_LIMIT); if (held) return { candles: held, stale: false };
    const key = `${symbol}:${tf}`, hit = cache.get(key); asked.set(key, now());
    if (hit && now() < validUntil(tf, hit.at)) return { candles: hit.candles, stale: false };
    if (hit) { refetch(tf, symbol).catch(() => {}); return { candles: hit.candles, stale: true }; } // answer now; the new candles follow in the background
    return { candles: await refetch(tf, symbol), stale: false };
  }
  if (opts.keepFresh && opts.history) {
    let busy = false; for (const s of ['XAUUSD', 'BTCUSD'] as SymbolId[]) for (const tf of ['M15', 'H1', 'H4', 'D1', 'M5'] as Timeframe[]) asked.set(`${s}:${tf}`, now());
    const t = setInterval(() => {
      if (busy) return; const k = [...asked.entries()].filter(([key, at]) => now() - at < 30 * 60_000 && !opts.held?.(key.split(':')[0] as SymbolId, key.split(':')[1] as Timeframe, 1) && (() => { const h = cache.get(key), [, tf] = key.split(':'); return !h || now() >= validUntil(tf as Timeframe, h.at); })()).sort((x, y) => (cache.get(x[0])?.at ?? 0) - (cache.get(y[0])?.at ?? 0))[0];
      if (!k) return; busy = true; const [sym, tf] = k[0].split(':'); refetch(tf as Timeframe, sym as SymbolId).catch(() => {}).finally(() => { busy = false; });
    }, opts.keepFreshMs ?? 8_000); t.unref?.();
  }

  const readJson = (req: IncomingMessage, max = 8192): Promise<unknown> => new Promise((ok, no) => { let n = 0; const parts: Buffer[] = []; req.on('data', (c: Buffer) => { n += c.length; if (n > max) { no(new Error('too big')); req.destroy(); } else parts.push(c); }); req.on('end', () => { try { ok(JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch { no(new Error('bad json')); } }); req.on('error', no); });
  /** When the main AI may be asked again, and what was wrong with it, for the owner. */
  const mainRest = opts.mainRest ?? { until: 0, why: null as string | null };
  async function aiRoute(req: IncomingMessage, res: ServerResponse, path: string) {
    if (req.headers['x-requested-with'] !== 'bwenge') return json(res, 403, { error: 'Forbidden.' });
    if (path === '/api/ai/rate' || path === '/api/ai/learn') {
      const cl = opts.chatLearn, user = whoIs(req)?.u ?? 'local'; if (!cl) return json(res, 503, { error: 'Not running on this server.' }); if (busy(req)) return json(res, 429, { error: 'Too many requests.' }, { 'Retry-After': '60' }); let b: any; try { b = await readJson(req); } catch { return json(res, 400, { error: 'Bad request.' }); }
      if (path === '/api/ai/learn') { if (typeof b?.on === 'boolean') cl.set(user, b.on); return json(res, 200, { on: cl.on(user) }); }
      const run = typeof b?.id === 'string' ? opts.runlog?.all().find((r) => r.id === b.id && r.user === user) : undefined; if (!run || typeof b?.good !== 'boolean') return json(res, 404, { error: 'That answer is gone.' });
      return json(res, 200, { ok: cl.rate(run, b.good, typeof b?.said === 'string' && b.said.trim() ? b.said.slice(0, 500) : undefined) });
    }
    const brain = opts.ai ?? opts.aiOwn, small = opts.lite?.ready() && brain?.lite ? opts.lite : null; if (!brain || (!opts.ai && !opts.access && !small)) return json(res, 503, { error: 'The AI analyst is not set up on this server.' });
    const ip = caller(req); if (busy(req, 1, 'work')) return json(res, 429, { error: 'Too many requests.' }, { 'Retry-After': '60' });
    let body: any; try { body = await readJson(req, path === '/api/ai/pine' ? 260_000 : path === '/api/ai/chat' || path === '/api/ai/agent' ? 400_000 : undefined); } catch { return json(res, 400, { error: 'Bad request.' }); }
    // A Bwenge account pays for each answer from its own plan and credits; the owner's password session uses the server's own key.
    const me = whoIs(req), who = me?.u ?? 'local', gate = opts.access; if (gate) await gate.learn(who); const own = gate?.ownAi(who) ?? null, src = gate?.source(who), free = src === 'free' || src === 'plan', rests = !own && !allows('ai', me), paying = !!opts.billing && !!me && !isAdmin(me) && !own && (gate ? src === 'bwenge' : true);
    if (opts.billing && !me) return json(res, 401, { error: 'Sign in required.' });
    // Lite answers whoever chose it, and whoever would be turned away. `main` means the person asked for the main AI, so then they are told why they cannot have it.
    const main = body?.main === true, lite = small && !main ? (more: boolean, why?: string) => aiAnswer(req, res, path, body, { me, ip, paying: false, brain, held: null, own: false, lite: { use: small, more, ...(why ? { why } : mainRest.why && isAdmin(me) ? { why: `Main AI: ${mainRest.why}` } : {}) } }) : null;
    if (lite && gate?.view(who).lite) return await lite(!!own || (!!opts.ai && !rests && gate.hasAi(who)));
    if (lite && !own && (rests || !opts.ai || (free && !gate!.hasAi(who)))) return await lite(false);
    // Our own key was refused or ran out a moment ago: no use in making people wait for that again.
    if (lite && !own && !paying && opts.ai && now() < mainRest.until) return await lite(false);
    if (rests) return json(res, 503, { error: 'The AI is resting. Try again later, or use your own key.' });
    if (paying) { const ok = await opts.billing!.check(me!.u).catch(() => null); if (!ok?.ok && lite) return await lite(false); if (!ok) return json(res, 503, { error: 'Bwenge could not check your credits. Please try again.' }); if (!ok.ok) return json(res, ok.status === 503 ? 503 : 402, { error: ok.error, upgradeUrl: ok.upgradeUrl, credits: true }); }
    if (!own && !opts.ai) return json(res, 402, { error: 'Add your own AI key to use the AI.', wall: 'key' });
    const held = free ? gate!.holdAi(who) : null; if (free && !held) return json(res, 402, { error: src === 'plan' ? 'Your AI answers for this month are used.' : 'Your free answer is used.', wall: 'ai' });
    // When the stronger AI fails before its first word, Lite takes the question. The free answer is then not used up.
    const next = lite ? (e: AiError) => lite(!own && !e.dead, own ? e.message : undefined) : undefined;
    try { await (own ? ownBrain.run(own, () => aiAnswer(req, res, path, body, { me, ip, paying, brain, held, own: !!own, ...(next ? { next } : {}) })) : aiAnswer(req, res, path, body, { me, ip, paying, brain, held, own: false, ...(next ? { next } : {}) })); } finally { held?.(false); }
  }
  async function aiAnswer(req: IncomingMessage, res: ServerResponse, path: string, body: any, { me, ip, paying, brain, held, own, lite, next }: { /** Who answers when this one cannot. */ next?: (e: AiError) => Promise<unknown>; /** Lite answers. `more`: this person also has a stronger AI. `why`: why it did not answer. */ lite?: { use: Lite; more: boolean; why?: string }; me: Who | null; ip: string; paying: boolean; brain: Analyst; /** The free answer, counted once something was answered. */ held: ((used: boolean) => void) | null; own: boolean }) {
    const symbol: SymbolId = isSymbolId(body?.symbol) ? body.symbol : 'XAUUSD'; if (symbol !== 'XAUUSD' && opts.warm) {
      // The agent reads the same cached candles the chart just loaded (no second burst of vendor calls). If there are none at all, say so plainly instead of letting the agent answer blind.
      try { await opts.warm(symbol, async (tf) => (await candles(tf, symbol)).candles); }
      catch (e) { const rate = (e as { code?: string })?.code === 'RATE_LIMIT'; return json(res, 503, { error: rate ? `${symbol} data is not loaded because the data provider is rate limiting. Try again in a minute.` : `${symbol} data could not be loaded right now. Try again in a minute.` }); }
    }
    const t0 = now(), user = me?.u ?? 'local'; let asked = '', wrote = 0;
    // The person pressed Stop or closed the page: the model stops too.
    const gone = new AbortController(); res.on('close', () => { if (!res.writableEnded) gone.abort(); });
    const record = (kind: 'agent' | 'analyse' | 'chat' | 'explain', r: Partial<Awaited<ReturnType<Analyst['chat']>>>, credits: number | null, error?: string, on: SymbolId = symbol) => opts.runlog?.add({ at: t0, kind, symbol: on, user, question: asked.slice(0, 500), market: marketStatus(t0).open ? 'open' : 'closed', price: opts.price?.() ?? null, steps: r.steps ?? [], trace: r.trace ?? [], answer: (r.answer ?? '').slice(0, 900), verdict: r.verdict, plan: r.plan ? { direction: r.plan.direction, entry: r.plan.entry, stop: r.plan.stop, targets: r.plan.targets, rr: r.plan.rr } : null, marks: r.drawings?.length ?? 0, usage: r.usage, credits: credits ?? undefined, ms: now() - t0, ...(error ? { error } : {}) });
    const finish = async (r: Awaited<ReturnType<Analyst['chat']>>, kind: 'agent' | 'analyse' | 'chat' | 'explain') => { // Being told that a market is closed, or has no setup, is not a use. A verdict on a signal opens that signal.
      if (!own && !lite && r.usage) { mainRest.until = 0; mainRest.why = null; }
      if (held && (kind !== 'analyse' || r.signalId)) { held(true); if (r.signalId) opts.access!.openSignal(user, r.signalId); } const { usage, trace, watches: _, parts, ...rest } = r, each = (parts ?? [r]).map((p) => ({ p, sym: p.symbol ?? symbol })); // every plan and alert goes to the market it was made for
      const wanted = each.flatMap(({ p, sym }) => (p.watches ?? []).map((w) => ({ w, sym }))), alerts = wanted.length && opts.watches ? wanted.map(({ w, sym }) => { const x = opts.watches!.add(user, sym, w, me?.e); return x.ok ? { ok: true as const, id: x.watch.id, text: describeWatch(x.watch), expiresAt: x.watch.expiresAt, email: x.watch.email ?? null, ...(opts.canEmail && !opts.canEmail(x.watch.email) ? { warning: 'Email is not set up for your account on this server, so this alert cannot reach you.' } : {}) } : { ok: false as const, text: x.reason }; }) : undefined; const credits = paying && usage && usage.input + usage.output > 0 ? await opts.billing!.charge(me!.u, usage).catch(() => null) : null, run = record(kind, r, credits, undefined, r.symbol); if (run && opts.chatLearn && (kind === 'chat' || kind === 'agent')) { try { const all = opts.runlog!.all(), before = (Array.isArray(body?.history) ? body.history : []).filter((h: any) => h?.role === 'user' && typeof h.text === 'string').at(-1)?.text as string | undefined; opts.chatLearn.hear(run, all.slice(0, -1).filter((q) => q.user === user && (q.kind === 'chat' || q.kind === 'agent')).at(-1), before, r.unverified?.length ?? 0); } catch { /* learning never breaks an answer */ } } try { for (const { p, sym } of each) opts.charts?.answered(user, sym, kind, asked, p); } catch { /* memory never breaks an answer */ } for (const { p, sym } of each) if (p.plan) opts.paper?.onAiPlan(user, p.plan, sym); if (lite && alerts?.length && alerts.every((a) => !a.ok)) rest.answer = `The alert is not set: ${alerts[0]!.text}`;
      return json(res, 200, { ...rest, ...(run && opts.chatLearn && (kind === 'chat' || kind === 'agent') ? { run: run.id } : {}), ...(parts ? { parts: parts.map((p) => ({ symbol: p.symbol, plan: p.plan ?? null, proposal: p.proposal ?? null, ...(p.decision ? { decision: p.decision } : {}), drawings: p.drawings ?? [], ...(p.clearDrawings ? { clearDrawings: true } : {}) })) } : {}), ...(alerts?.length ? { alerts } : {}), ...(credits !== null ? { credits } : {}) }); };
    try {
      const wantsStream = String(req.headers.accept ?? '').includes('application/x-ndjson'), line = (o: object) => { if (res.writableEnded || res.destroyed) return; if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': CSP }); res.write(`${JSON.stringify(o)}\n`); };
      const mine = me?.e || (user === 'owner' || user === 'local' ? opts.ownerEmail ?? '' : ''), view = viewLine(body?.view, isSymbolId), live = { signal: gone.signal, ...(view ? { view } : {}), ...(typeof body?.view?.tf === 'string' && Object.hasOwn(TF_MS, body.view.tf) ? { chart: body.view.tf as Timeframe } : {}), mail: { can: !!opts.canEmail?.(me?.e), to: mine, ...(opts.mailAlerts && mine ? { signals: (id: SymbolId) => { const acc = opts.accounts?.get(user), was = opts.mailAlerts!.get(user); if (acc && !acc.proved && user !== 'owner') return false; return !!opts.mailAlerts!.set(user, mine, { ...was, signals: true, markets: was.signals && !was.markets.length ? [] : [...new Set([...was.markets, id])] }); }, plans: (id: SymbolId) => { const acc = opts.accounts?.get(user), was = opts.mailAlerts!.get(user); if (acc && !acc.proved && user !== 'owner') return false; return !!opts.mailAlerts!.set(user, mine, { ...was, plans: true, markets: !was.markets.length ? [] : [...new Set([...was.markets, id])] }); } } : {}) }, ...(wantsStream ? { onText: (text: string) => { wrote += text.length; line({ text }); } } : {}) };
      if (lite) {
        const more = { lite: { more: lite.more, ...(lite.why ? { why: lite.why } : {}) } }, sees = (id: string) => !opts.access || opts.access.sees(user, id), as = (r: Awaited<ReturnType<Analyst['chat']>>) => ({ ...r, ...more }) as Awaited<ReturnType<Analyst['chat']>>;
        if (path === '/api/ai/analyse') { asked = 'Analyse now'; const r = brain.call(symbol, (id) => sees(id) || !!opts.access?.openSignal(user, id)); return r === 'shut' ? json(res, 402, { error: 'Your free signal is used.', wall: 'signal' }) : await finish(as(r), 'analyse'); }
        const beat = wantsStream ? setInterval(() => line({ wait: 1 }), 10_000) : undefined; // a long wait must not look like a dead line to a proxy
        try {
          if (path === '/api/ai/pine') { asked = `Script: ${String(body?.ask ?? '').slice(0, 480)}`; const { usage, ...r } = await brain.litePine(lite.use, { ask: String(body?.ask ?? ''), code: String(body?.code ?? ''), ...(typeof body?.error === 'string' && body.error ? { error: body.error } : {}) }, user, { signal: gone.signal }); record('chat', { answer: r.note, usage }, null); return json(res, 200, { ...r, ...more }); }
          if (path === '/api/ai/explain') { const id = String(body?.signalId ?? '').slice(0, 200); asked = `Explain ${id.slice(0, 60)}`; if (!sees(id)) return json(res, 402, { error: 'Open this signal first.', wall: 'signal' }); return await finish(as(await brain.lite(lite.use, 'Explain this signal: why it formed, what would make it fail, and how to manage it.', [], symbol, user, { ...live, sees })), 'explain'); }
          if (path !== '/api/ai/chat' && path !== '/api/ai/agent') return json(res, 404, { error: 'Not found.' });
          const history: AiTurn[] = recentTurns(body?.history, { turns: 60, each: 8000, all: 200_000 }), agent = path === '/api/ai/agent';
          asked = String(body?.question ?? ''); return await finish(as(await brain.lite(lite.use, asked, history, symbol, user, { ...live, ...(wantsStream ? { onStep: (step: string) => line({ step }) } : {}), sees, agent })), agent ? 'agent' : 'chat');
        } finally { clearInterval(beat); }
      }
      if (path === '/api/ai/chat') {
        const history: AiTurn[] = recentTurns(body?.history, { turns: 20, each: 2000, all: 12_000 });
        asked = String(body?.question ?? ''); return await finish(await brain.chat(asked, history, ip, symbol, live), 'chat');
      }
      if (path === '/api/ai/agent') {
        const history: AiTurn[] = recentTurns(body?.history, { turns: 20, each: 2000, all: 12_000 });
        asked = String(body?.question ?? '');
        return await finish(await brain.agent(asked, history, ip, symbol, wantsStream ? (step) => line({ step }) : undefined, user, live), 'agent');
      }
      if (path === '/api/ai/pine') {
        asked = `Script: ${String(body?.ask ?? '').slice(0, 480)}`; const { usage, ...r } = await brain.pine({ ask: String(body?.ask ?? ''), code: String(body?.code ?? ''), ...(typeof body?.error === 'string' && body.error ? { error: body.error } : {}) }, ip, { signal: gone.signal });
        held?.(true); const credits = paying ? await opts.billing!.charge(me!.u, usage).catch(() => null) : null; record('chat', { answer: r.note, usage }, credits); return json(res, 200, { ...r, ...(credits !== null ? { credits } : {}) });
      }
      if (path === '/api/ai/analyse') { asked = 'Analyse now'; return await finish(await brain.analyse(ip, symbol), 'analyse'); }
      if (path === '/api/ai/explain') { asked = `Explain ${String(body?.signalId ?? '').slice(0, 60)}`; return await finish(await brain.explain(String(body?.signalId ?? '').slice(0, 200), ip, symbol), 'explain'); }
      return json(res, 404, { error: 'Not found.' });
    } catch (e) { const code = e instanceof AiError ? e.code : 'FAILED'; if (code === 'STOPPED' && wrote > 0) held?.(true); if (own && code === 'KEY') opts.access!.keyRefused(user);
      if (!own && !lite && e instanceof AiError && ['FAILED', 'BUSY'].includes(code)) { mainRest.until = now() + (e.dead ? 15 * 60_000 : 60_000); mainRest.why = e.dead === 'key' ? 'The key was refused' : e.dead === 'credit' ? 'No credit left' : e.message; }
      if (paying && e instanceof AiError && e.spent && brain.model) await opts.billing!.charge(me!.u, { model: brain.model, ...e.spent }).catch(() => null); if (asked) opts.runlog?.add({ at: t0, kind: path.endsWith('agent') ? 'agent' : 'chat', user, question: asked.slice(0, 500), market: marketStatus(t0).open ? 'open' : 'closed', price: opts.price?.() ?? null, steps: [], trace: [], answer: '', plan: null, marks: 0, ...(lite ? { usage: { model: 'lite', input: 0, output: 0 } } : {}), ms: now() - t0, error: e instanceof Error ? e.message.slice(0, 200) : code });
      if (next && !wrote && !gone.signal.aborted && ['FAILED', 'BUSY', 'LIMIT', 'KEY', 'PAY'].includes(code)) { held?.(false); await ownBrain.exit(() => next(e instanceof AiError ? e : new AiError('FAILED', 'The AI could not answer right now.'))); return; }
      return json(res, code === 'LIMIT' ? 429 : code === 'EMPTY' ? 400 : code === 'KEY' || code === 'PAY' ? 402 : 502, { error: e instanceof AiError ? e.message : 'The AI could not answer right now.', ...(code === 'KEY' || code === 'PAY' ? { wall: 'key' } : {}) }); }
  }
  const btHits = new Map<string, number[]>();
  /** Real-history backtest: same sign-in as everything else, a few runs per person per 10 minutes, one at a time on the server. */
  /** The backtest service of a market: gold is the default; bitcoin when the server keeps its history. */
  const btOf = (sym: unknown): BacktestApi | undefined => (isSymbolId(sym) && sym !== 'XAUUSD' ? opts.backtests?.[sym] : opts.backtest);
  async function btRoute(req: IncomingMessage, res: ServerResponse) {
    if (req.headers['x-requested-with'] !== 'bwenge') return json(res, 403, { error: 'Forbidden.' });
    if (!allows('tests', whoIs(req))) return json(res, 503, { error: 'Backtests are paused. Try again later.' }); if (!opts.backtest) return json(res, 503, { error: 'Backtests need live data on this server.' });
    const me = whoIs(req), id = me?.u ?? who(req), t = now(), recent = (btHits.get(id) ?? []).filter((x) => t - x < 600_000);
    if (recent.length >= 8) return json(res, 429, { error: 'You ran many backtests. Please wait a few minutes.' }, { 'Retry-After': '120' });
    let body: unknown; try { body = await readJson(req); } catch { return json(res, 400, { error: 'Bad request.' }); }
    const p = normalizeParams(body); if (!p) return json(res, 400, { error: 'Bad settings.' });
    const bt = btOf((body as { symbol?: unknown } | null)?.symbol); if (!bt) return json(res, 503, { error: 'Backtests for that market are not set up on this server.' });
    btHits.set(id, [...recent, t]); if (btHits.size > 2000) btHits.clear();
    try { return json(res, 200, await bt.run(p)); } catch (e) { const m = e instanceof Error ? e.message : 'Backtest failed.'; return json(res, /still downloading|Another backtest/.test(m) ? 409 : /Not enough|No \w+ history|need the live/.test(m) ? 503 : 500, { error: m }); }
  }
  /** What news of this kind did before, once there is enough of it. */
  const pastOf = (title: string, r: { moves: Array<{ id: string }>; topic?: string }) => { for (const m of r.moves) { const e = isSymbolId(m.id) ? opts.mind?.known(title, m.id, r.topic) : null; if (e) return { past: { symbol: e.symbol, size: e.size, n: e.n } }; } return {}; };
  /** Alerts the agent set: cancel one of your own. */
  async function watchRoute(req: IncomingMessage, res: ServerResponse, path: string) {
    if (req.headers['x-requested-with'] !== 'bwenge') return json(res, 403, { error: 'Forbidden.' }); if (!opts.watches) return json(res, 503, { error: 'Alerts are not set up.' });
    let body: any; try { body = await readJson(req, 300_000); /* a script alert carries its code */ } catch { return json(res, 400, { error: 'Bad request.' }); } const user = whoIs(req)?.u ?? 'local';
    if (path === '/api/watches/cancel') return json(res, 200, { ok: opts.watches.cancel(user, String(body?.id ?? '').slice(0, 40)) });
    if (path === '/api/watches/add') {
      const symbol = body?.symbol; if (!isSymbolId(symbol)) return json(res, 400, { error: 'Unknown market.' }); const wanted = Watches.clean({ ...body, recheck: false }); if (!wanted) return json(res, 400, { error: 'That alert does not make sense.' });
      const r = opts.watches.add(user, symbol, wanted, whoIs(req)?.e); return r.ok ? json(res, 200, { ok: true, id: r.watch.id, text: describeWatch(r.watch) }) : json(res, 409, { error: r.reason });
    }
    return json(res, 404, { error: 'Not found.' });
  }
  /** The simulated account: follow a signal or the last AI plan, cancel, switch auto-follow, reset. Same sign-in and app header as everything else. */
  /** Who may switch, fund or retrain the bot: the owner, listed emails (BOT_ADMINS), or anyone when the site has no sign-in. */
  const canControlBot = (req: IncomingMessage) => { if (!guarded) return true; return isAdmin(whoIs(req)); };
  async function botRoute(req: IncomingMessage, res: ServerResponse, path: string) {
    if (req.headers['x-requested-with'] !== 'bwenge') return json(res, 403, { error: 'Forbidden.' }); if (!opts.bot) return json(res, 503, { error: 'The bot is not set up on this server.' });
    if (!canControlBot(req)) return json(res, 403, { error: 'Only the owner can control the bot.' });
    let body: any; try { body = await readJson(req); } catch { return json(res, 400, { error: 'Bad request.' }); }
    const me = whoIs(req)?.u ?? 'local'; if (path === '/api/bot/look') { if (busy(req, 3, 'look')) return json(res, 429, { error: 'Wait a minute.' }); const r = await opts.bot.look(me); return json(res, 'error' in r ? 409 : 200, r); } if (path === '/api/bot/drop') return json(res, 200, opts.bot.drop(me));
    if (path === '/api/bot/control') { const r = opts.bot.control({ entry: body?.entry === 'market' || body?.entry === 'stops' ? body.entry : undefined, mode: body?.mode === 'paper' || body?.mode === 'real' ? body.mode : undefined, account: typeof body?.account === 'string' ? body.account.slice(0, 20) : undefined, confirm: body?.confirm === true ? true : undefined, stops: body?.stops, on: typeof body?.on === 'boolean' ? body.on : undefined, riskPercent: body?.riskPercent === undefined ? undefined : Number(body.riskPercent), dailyLossR: body?.dailyLossR === undefined ? undefined : Number(body.dailyLossR), brains: body?.brains && typeof body.brains === 'object' ? { model: typeof body.brains.model === 'boolean' ? body.brains.model : undefined, engine: typeof body.brains.engine === 'boolean' ? body.brains.engine : undefined, ifa: typeof body.brains.ifa === 'boolean' ? body.brains.ifa : undefined, trend: typeof body.brains.trend === 'boolean' ? body.brains.trend : undefined } : undefined }, me); if (!('error' in r) && typeof body?.on === 'boolean') wrote(req, `Switched the bot ${body.on ? 'on' : 'off'}`); if (!('error' in r) && body?.confirm === true && body?.mode) wrote(req, `Bot moved to ${body.mode === 'real' ? 'a broker account' : 'paper money'}`); return json(res, 'error' in r ? 409 : 200, r); }
    if (path === '/api/bot/fund') { const r = opts.bot.fund(Number(body?.amount)); return json(res, r.ok ? 200 : 400, r); }
    if (path === '/api/bot/train') return json(res, 200, opts.bot.train());
    return json(res, 404, { error: 'Not found.' });
  }
  /** The chart memory: save the chart on screen, delete a saved chart, keep or forget a note. Only ever your own. */
  async function chartsRoute(req: IncomingMessage, res: ServerResponse, path: string) {
    if (req.headers['x-requested-with'] !== 'bwenge') return json(res, 403, { error: 'Forbidden.' }); if (!opts.charts) return json(res, 503, { error: 'The chart memory is not set up.' });
    let body: any; try { body = await readJson(req, 65_536); } catch { return json(res, 400, { error: 'Bad request.' }); } const user = whoIs(req)?.u ?? 'local', cs = opts.charts;
    if (path === '/api/charts/save') {
      if (!isSymbolId(body?.symbol)) return json(res, 400, { error: 'Unknown symbol.' });
      const drawings = Array.isArray(body?.drawings) ? body.drawings.filter((d: any) => d && typeof d === 'object' && typeof d.kind === 'string').slice(0, 60) : [];
      const p = body?.plan, plan = p && (p.direction === 'long' || p.direction === 'short') && [p.entry, p.stop, p.rr].every((x) => Number.isFinite(Number(x))) && Array.isArray(p.targets) ? { direction: p.direction, entry: Number(p.entry), stop: Number(p.stop), targets: p.targets.map(Number).filter(Number.isFinite).slice(0, 3), rr: Number(p.rr) } : null;
      const snap = cs.save(user, { symbol: body.symbol, drawings, plan, ...(typeof body?.note === 'string' ? { note: body.note.slice(0, 400) } : {}), ...(typeof body?.title === 'string' ? { title: body.title.slice(0, 160) } : {}) });
      return snap ? json(res, 200, { ok: true, chart: snap }) : json(res, 409, { error: 'There is no chart data to save yet.' });
    }
    if (path === '/api/charts/delete') return json(res, 200, { ok: cs.remove(user, String(body?.id ?? '').slice(0, 40)) });
    if (path === '/api/charts/remember') { const n = cs.remember(user, String(body?.text ?? '')); return json(res, n ? 200 : 400, n ? { ok: true, note: n } : { error: 'Write a note of at least 3 letters (or it is already kept).' }); }
    if (path === '/api/charts/drawn') {
      if (!isSymbolId(body?.symbol)) return json(res, 400, { error: 'Unknown symbol.' }); const id = (v: unknown) => (typeof v === 'string' && /^[\w:.-]{1,60}$/.test(v) ? v : '');
      const list: DrawnIn[] = (Array.isArray(body?.list) ? body.list.slice(0, 40) : []).flatMap((d: any) => (id(d?.id) && (d.side === 'long' || d.side === 'short') ? [{ id: id(d.id), side: d.side, entry: Number(d.entry), stop: Number(d.stop), target: Number(d.target), at: Number(d.at) }] : []));
      return json(res, 200, { ended: await cs.drawn?.(user, body.symbol, list, (Array.isArray(body?.gone) ? body.gone.slice(0, 40) : []).map(id).filter(Boolean)) ?? [] });
    }
    if (path === '/api/charts/newchat') { cs.newChat?.(user); return json(res, 200, { ok: true }); }
    if (path === '/api/charts/forget') return json(res, 200, { ok: true, removed: cs.forget(user, String(body?.text ?? '').slice(0, 300)) });
    return json(res, 404, { error: 'Not found.' });
  }
  /** True when this person may not see this live signal ('' = any signal they have not opened). */
  const locked = async (user: string, signalId: string) => { if (!opts.access) return false; await opts.access.learn(user); return !opts.access.sees(user, signalId); };
  /** The markets as this person may see them: a signal they have not opened says only that it is there. Its side and prices are never sent. */
  const rowsFor = async (user: string) => { const rows = opts.board!.rows(); if (!opts.access) return rows; await opts.access.learn(user); return rows.map((r) => (r.signal && !opts.access!.sees(user, r.signal.id) ? { ...r, signal: null, locked: true } : r)); };
  const accessFor = (req: IncomingMessage, u: string) => ({ ...opts.access!.view(u), ...(on('ads') ? {} : { ads: false }), notice: opts.control?.notice() ?? null, liteReady: !!opts.lite?.ready(), aiReady: !!opts.ai && now() >= mainRest.until && allows('ai', whoIs(req)), admin: canControlBot(req), /** Their account is less than 30 days old. */ fresh: now() - (opts.accounts?.get(u)?.at ?? 0) < 30 * 86_400_000, pays: !!opts.pay?.ways(canControlBot(req)).length, terms: !!opts.business });
  const keyTries = new Map<string, number[]>();
  /** Opening the free signal, a person's own AI key, and the owner's sponsors. */
  async function accessRoute(req: IncomingMessage, res: ServerResponse, path: string) {
    if (req.headers['x-requested-with'] !== 'bwenge') return json(res, 403, { error: 'Forbidden.' });
    let body: any; try { body = await readJson(req, path === '/api/ads/pic' ? 430_000 : undefined); } catch { return json(res, 400, { error: path === '/api/ads/pic' ? 'Use a smaller picture.' : 'Bad request.' }); } const u = whoIs(req)?.u ?? 'local', a = opts.access;
    if (path.startsWith('/api/ads/')) {
      if (!opts.ads || !canControlBot(req)) return json(res, 403, { error: 'Only the owner can do this.' });
      const ads = opts.ads, id = String(body?.id ?? '').slice(0, 40), desk = (did?: string) => { if (did) wrote(req, did); return json(res, 200, ads.desk()); }, by = ads.get(id)?.by ?? 'an ad';
      if (path === '/api/ads/add') { const x = readAd(body, now()); if (typeof x === 'string') return json(res, 400, { error: x }); const added = ads.add(x); if (added) wrote(req, `Started the ad of ${x.by}`); return added ? json(res, 200, { ...ads.desk(), added }) : json(res, 409, { error: 'That is the most sponsors at once. Remove one first.' }); }
      if (path === '/api/ads/pic') { const e = ads.setPic(id, typeof body?.data === 'string' && body.data ? Buffer.from(body.data, 'base64') : null); return e ? json(res, 400, { error: e }) : desk(); }
      if (path === '/api/ads/remove') { ads.remove(id); return desk(`Removed the ad of ${by}`); }
      if (path === '/api/ads/hold') { const e = ads.hold(id, body?.held === true); return e ? json(res, 409, { error: e }) : desk(`${body?.held === true ? 'Paused' : 'Resumed'} the ad of ${by}`); }
      if (path === '/api/ads/edit') { const x = readAd(body, now()); if (typeof x === 'string') return json(res, 400, { error: x }); const e = ads.edit(id, x); return e ? json(res, 409, { error: e }) : desk(`Changed the ad of ${x.by}`); }
      if (path === '/api/ads/setup') { const e = ads.setup(body); return e ? json(res, 400, { error: e }) : desk('Changed the ad prices'); }
      if (path === '/api/ads/agree' || path === '/api/ads/start') { const yes = path.endsWith('agree'), a = yes ? ads.agree(id) : ads.start(id); if (typeof a === 'string') return json(res, 409, { error: a }); opts.onAd?.(yes ? 'agreed' : 'started', a); return desk(`${yes ? 'Accepted' : 'Started'} the ad of ${by}`); }
      return json(res, 404, { error: 'Not found.' });
    }
    if (!a) return json(res, 503, { error: 'Not set up on this server.' }); const told = () => json(res, 200, accessFor(req, u));
    if (path === '/api/access/signal') {
      if (!isSymbolId(body?.symbol)) return json(res, 400, { error: 'Unknown market.' }); await a.learn(u); const row = opts.board?.rows().find((r) => r.id === body.symbol), sig = row?.open ? row.signal : null;
      if (!sig) return json(res, 409, { error: 'That signal has just ended. Your free one is still yours.' });
      return a.openSignal(u, sig.id) ? json(res, 200, { id: sig.id }) : json(res, 402, { error: 'Your free signal is used.', wall: 'signal' });
    }
    if (path === '/api/access/key') {
      const p = providerOf(body?.provider), key = String(body?.key ?? '').trim(); if (!p) return json(res, 400, { error: 'Pick an AI company.' });
      if (!/^[\x21-\x7e]{16,300}$/.test(key)) return json(res, 400, { error: 'That does not look like a full key.' });
      const t = now(), tries = (keyTries.get(u) ?? []).filter((x) => t - x < 600_000); if (tries.length >= 8) return json(res, 429, { error: 'Too many tries. Wait ten minutes.' }); keyTries.set(u, [...tries, t]);
      try { await a.setKey(u, p.id, key); } catch (e) { return json(res, e instanceof AiError && e.code === 'KEY' ? 400 : 502, { error: e instanceof AiError ? e.message : 'The key could not be saved.' }); }
      return told();
    }
    if (path === '/api/access/use') { if (body?.provider === 'lite') { if (!opts.lite?.ready()) return json(res, 503, { error: 'Lite is not running right now.' }); a.useLite(u); return told(); } const p = body?.provider === null ? null : providerOf(body?.provider)?.id; return p !== undefined && a.useKey(u, p) ? told() : json(res, 400, { error: 'Add that key first.' }); }
    if (path === '/api/access/model') { const p = providerOf(body?.provider)?.id; return p && a.setModel(u, p, String(body?.model ?? '')) ? told() : json(res, 400, { error: 'This key does not offer that model.' }); }
    if (path === '/api/access/forget') { const p = providerOf(body?.provider)?.id; if (p) a.dropKey(u, p); return told(); }
    return json(res, 404, { error: 'Not found.' });
  }
  /** Buying a plan. The money goes to the payment company; this server only learns whether it arrived. */
  async function payRoute(req: IncomingMessage, res: ServerResponse, path: string) {
    if (req.headers['x-requested-with'] !== 'bwenge') return json(res, 403, { error: 'Forbidden.' }); const w = whoIs(req), pay = opts.pay; if (!pay || !w) return json(res, 503, { error: 'Payments are not set up yet.' }); if (busy(req, 0.2, 'work')) return json(res, 429, { error: 'Too many requests. Wait a minute.' }, { 'Retry-After': '60' });
    let body: any; try { body = await readJson(req); } catch { return json(res, 400, { error: 'Bad request.' }); }
    if (path === '/api/pay/start') { if (!w.e) return json(res, 409, { error: 'Sign in with your email to buy a plan.' }); const r = await pay.buy({ user: w.u, email: w.e }, body?.plan, body?.months, body?.by, isAdmin(w)); return typeof r === 'string' ? json(res, 409, { error: r }) : json(res, 200, { id: r.order.id, ref: r.order.ref, usd: r.order.usd, ...(r.url ? { url: r.url } : { hand: r.hand }) }); }
    if (path === '/api/pay/sent') { const x = pay.sent(String(body?.id ?? '').slice(0, 40), w.u, body?.note); return x ? json(res, 200, { ok: true }) : json(res, 409, { error: 'That payment is gone. Start again.' }); }
    return json(res, 404, { error: 'Not found.' });
  }
  const desk = createDesk({ health: () => [], ...opts, watching: () => pxClients.size, ...(opts.runlog ? { runs: () => opts.runlog!.all() } : {}) }, now);
  /** The owner's desk. */
  async function deskRoute(req: IncomingMessage, res: ServerResponse, path: string) {
    if (!canControlBot(req)) return json(res, 403, { error: 'Only the owner can open this.' }); if (req.method === 'GET' || req.method === 'HEAD') {
      if (path === '/api/admin/models') return opts.models ? json(res, 200, opts.models.view()) : json(res, 503, { error: 'Not running on this server.' });
      if (path === '/api/admin/chats') return opts.chatLearn ? json(res, 200, opts.chatLearn.view()) : json(res, 503, { error: 'Not running on this server.' });
      if (path === '/api/admin/chats.jsonl') return send(res, 200, (opts.chatLearn?.lessons() ?? []).map((l) => `${JSON.stringify(l)}\n`).join(''), 'application/x-ndjson; charset=utf-8', { 'Cache-Control': 'no-store', 'Content-Disposition': 'attachment; filename="checked.jsonl"' });
      if (path === '/api/admin/money.csv') return send(res, 200, desk.csv(), 'text/csv; charset=utf-8', { 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="fidxtrade-money-${new Date(now()).toISOString().slice(0, 10)}.csv"` });
      return json(res, 200, desk.view(new URL(req.url ?? '/', 'http://x').searchParams.get('q') ?? ''));
    }
    if (req.headers['x-requested-with'] !== 'bwenge') return json(res, 403, { error: 'Forbidden.' }); let body: any; try { body = await readJson(req); } catch { return json(res, 400, { error: 'Bad request.' }); }
    const what = path.slice('/api/admin/'.length); if (what === 'models/check') { if (!opts.models) return json(res, 503, { error: 'Not running on this server.' }); void opts.models.check(body?.which === 'main' ? 'main' : 'lite'); return json(res, 200, opts.models.view()); } if (what === 'chats') { const cl = opts.chatLearn, id = typeof body?.id === 'string' ? body.id : ''; if (!cl) return json(res, 503, { error: 'Not running on this server.' }); if (body?.drop === true) { if (!cl.drop(id)) return json(res, 409, { error: 'That one is gone.' }); wrote(req, 'Chat mistake: nothing wrong'); return json(res, 200, cl.view()); } const no = cl.teach(id, { ...(typeof body?.answer === 'string' ? { answer: body.answer } : {}), ...(typeof body?.tool === 'string' ? { tool: body.tool } : {}) }); if (no) return json(res, 409, { error: no }); wrote(req, 'Chat mistake: right answer taught'); return json(res, 200, cl.view()); } if (what === 'risk') { if (!opts.models || !opts.risk) return json(res, 503, { error: 'Not running on this server.' }); if (typeof body?.on !== 'boolean') return json(res, 400, { error: 'Bad request.' }); const no = opts.risk(body.on, body.confirm === true); if (no) return json(res, 409, { error: no }); wrote(req, `Risk manager for real orders: ${body.on ? 'on' : 'off'}`); return json(res, 200, opts.models.view()); } if (what === 'close' && body?.id === whoIs(req)?.u) return json(res, 409, { error: 'That is your own account.' }); const r = desk.act(what, body); if ('error' in r) return json(res, 409, r); wrote(req, r.done); return json(res, 200, desk.view());
  }
  /** Coming and just passed releases, with what they are, what usually follows and the last twelve months. */
  const eventsNow = () => (opts.wire?.events() ?? []).map((e) => { const rel = releaseOf(e.title, e.country); if (!rel) return e; const past = rel.series ? opts.macro?.figures()[rel.series] : undefined, got = rel.series ? opts.macro?.actual(rel.series, e.time) : null; return { ...e, about: { key: rel.key, name: rel.name, what: rel.what, higher: rel.higher, rank: rel.rank, ...(past?.length ? { past: past.slice(-12) } : {}), ...(got ? { actual: got.value } : {}) } }; });
  const SHOP = ['XAUUSD', 'BTCUSD', 'EURUSD', 'US500', 'NVDA', 'USOIL', 'ETHUSD'], openView = async (want: string | null) => {
    const rows = opts.board?.rows() ?? [], list = SHOP.flatMap((id) => rows.filter((r) => r.id === id && r.price !== null)).slice(0, 6), pick = list.find((r) => r.id === want) ?? list.find((r) => r.open) ?? list[0], next = eventsNow().filter((e): e is typeof e & { about: NonNullable<unknown> & { name: string; rank: number; higher: unknown } } => 'about' in e && e.time > now()).sort((a, b) => a.about.rank - b.about.rank || a.time - b.time)[0];
    return { at: now(), count: rows.length, markets: list.map((r) => ({ id: r.id, name: specOf(r.id).name, digits: specOf(r.id).decimals, price: opts.ticks?.[r.id]?.latest()?.price ?? r.price, change: r.change, open: r.open })), chart: pick ? { id: pick.id, tf: 'M15', candles: (opts.held?.(pick.id, 'M15', 220) ?? await Promise.race([candles('M15', pick.id).then((r) => r.candles.slice(-220)), new Promise<never[]>((ok) => setTimeout(() => ok([]), 3000).unref())]).catch(() => [])).map((c) => [c.time, c.open, c.high, c.low, c.close]) } : null, next: next ?? null, plans: opts.pay?.plans() ?? [] };
  };
  const front = createFront({ joins: (e) => on('join') || admins.includes(e), webRoot: root, business: opts.business ?? { name: 'Fidxtrade' }, password: !!opts.login, admin: !!opts.admin, allowed: (e) => !opts.sso || e === opts.admin?.email || opts.sso.allowed === '*' || opts.sso.allowed.includes(e), open: openView, ...(opts.accounts ? { accounts: opts.accounts } : {}), ...(opts.google ? { google: opts.google } : {}), ...(opts.sendCode ? { sendCode: opts.sendCode } : {}), ...(opts.sso ? { bwengeUrl: opts.sso.loginUrl } : {}), ...(opts.ads ? { ads: opts.ads } : {}), ...(opts.onAd ? { onAd: opts.onAd } : {}), ...(opts.pay ? { pay: opts.pay } : {}), ...(opts.onSignIn ? { onSignIn: opts.onSignIn } : {}) },
    { send, json, readForm, readJson, ip: who, limited, now, note, readNote, signIn: (req, w) => makeCookie(String(req.headers['x-forwarded-proto'] ?? '') === 'https', w), signedIn: (req) => !guarded || goodCookie(req) || goodBasic(req) });
  async function paperRoute(req: IncomingMessage, res: ServerResponse, path: string) {
    if (req.headers['x-requested-with'] !== 'bwenge') return json(res, 403, { error: 'Forbidden.' }); if (!opts.paper) return json(res, 503, { error: 'Paper trading is not set up.' });
    let body: any; try { body = await readJson(req); } catch { return json(res, 400, { error: 'Bad request.' }); } const user = whoIs(req)?.u ?? 'local', ps = opts.paper;
    if (((path === '/api/paper/follow' && body?.source !== 'ai') || (path === '/api/paper/auto' && body?.engine === true)) && await locked(user, path.endsWith('auto') ? '' : String(body?.signalId ?? ''))) return json(res, 402, { error: 'This signal is locked.', result: 'locked', wall: 'signal' });
    if (path === '/api/paper/follow') { const r = body?.source === 'ai' ? ps.followPlan(user, body?.symbol !== undefined && isSymbolId(body.symbol) ? { symbol: body.symbol, entry: Number(body?.entry) } : undefined) : ps.follow(user, String(body?.signalId ?? '').slice(0, 200)); return json(res, r === 'ok' ? 200 : 409, { result: r }); }
    // An order that does not say its market is never opened: a guess could be the wrong one.
    if (path === '/api/paper/open' && !isSymbolId(body?.symbol)) return json(res, 400, { result: 'invalid', error: 'This order does not say its market. Ask again.' });
    if (path === '/api/paper/open') { const num = (v: unknown) => (v === undefined || v === null || v === '' ? undefined : Number(v)); const r = await ps.order(user, { direction: body?.direction, lots: num(body?.lots), stop: Number(body?.stop), target: num(body?.target), ...(num(body?.entry) !== undefined ? { entry: num(body.entry)! } : {}), ...(body?.pair && typeof body.pair === 'object' ? { pair: { entry: Number(body.pair.entry), stop: Number(body.pair.stop), target: Number(body.pair.target) } } : {}), from: body?.from === 'ai' ? 'ai' : 'manual', symbol: body.symbol }); return json(res, r.result === 'ok' ? 200 : 409, r); }
    if (path === '/api/paper/decide') { if (!isSymbolId(body?.symbol)) return json(res, 400, { result: 'invalid', error: 'Unknown symbol.' }); if (!ps.decide) return json(res, 503, { error: 'Not set up on this server.' }); const seen = Array.isArray(body?.seen) ? body.seen.slice(0, 2).map(Number) : undefined, r = await ps.decide(user, body.symbol, seen, frameIn(body?.frame)).catch(() => ({ result: 'nodata', error: 'The prices do not load right now.' })); return json(res, r.result === 'ok' ? 200 : 409, r); }
    if (path === '/api/paper/cancel') { const ok = ps.cancel(user, String(body?.id ?? '').slice(0, 200)); return ok ? json(res, 200, { ok }) : json(res, 409, { ok, error: 'It has ended already, or there is no price for it right now. Try again.' }); }
    if (path === '/api/paper/auto') { ps.auto(user, { engine: typeof body?.engine === 'boolean' ? body.engine : undefined, ai: typeof body?.ai === 'boolean' ? body.ai : undefined }); return json(res, 200, { ok: true }); }
    if (path === '/api/paper/teach') { if (typeof body?.on !== 'boolean') return json(res, 400, { error: 'Bad request.' }); ps.teach?.(user, body.on); return json(res, 200, { ok: true }); }
    if (path === '/api/paper/reset') { ps.reset(user); return json(res, 200, { ok: true }); }
    return json(res, 404, { error: 'Not found.' });
  }
  /** What the add-on in MetaTrader sends. It has no session: its own key says whose it is. */
  async function brokerSync(req: IncomingMessage, res: ServerResponse) {
    if (!opts.broker) return json(res, 503, { error: 'Not available.' }); const key = /^Bearer (\S{10,80})$/.exec(String(req.headers.authorization ?? ''))?.[1] ?? '';
    // Every try counts against the address, so keys cannot be guessed; a terminal asks about 20 times a minute.
    if (limited(`mt ${who(req)}`, rate * 3)) return send(res, 429, 'ERR|Too many requests, waiting a minute\n', 'text/plain; charset=utf-8', { 'Retry-After': '60' });
    let body: unknown; try { body = await readJson(req, 400_000); } catch { return send(res, 400, 'ERR|Bad request\n', 'text/plain; charset=utf-8'); }
    const out = opts.broker.sync(key, body); return out === null ? send(res, 401, 'ERR|Key no longer valid. Download the file again in Fidxtrade\n', 'text/plain; charset=utf-8') : send(res, 200, out, 'text/plain; charset=utf-8', { 'Cache-Control': 'no-store' });
  }
  /** Who may use a real account: everyone, only the owner (the default), or nobody. Demo accounts are open to all. */
  const realFor = (req: IncomingMessage) => (opts.realMoney === 'all' ? true : opts.realMoney === 'off' ? false : canControlBot(req));
  async function brokerRoute(req: IncomingMessage, res: ServerResponse, path: string) {
    if (req.headers['x-requested-with'] !== 'bwenge') return json(res, 403, { error: 'Forbidden.' }); if (!opts.broker) return json(res, 503, { error: 'Not available.' }); if (busy(req, 1, 'work')) return json(res, 429, { error: 'Too many requests. Wait a minute.' }, { 'Retry-After': '60' });
    const user = whoIs(req)?.u ?? 'local'; let body: any; try { body = await readJson(req); } catch { if (!path.endsWith('connect')) return json(res, 400, { error: 'Bad request.' }); } const account = String(body?.account ?? '').slice(0, 20);
    if (path === '/api/broker/watch') return isSymbolId(body?.symbol) ? json(res, 200, opts.broker.watch(user, account, body.symbol), { 'Cache-Control': 'no-store' }) : json(res, 400, { error: 'Unknown market.' });
    if (path === '/api/broker/agree') { if (body?.agree !== true) return json(res, 400, { error: 'Bad request.' }); opts.broker.agree(user); return json(res, 200, { ok: true }); }
    // The only way an order starts: this person, signed in, confirmed it here. No AI chat or signal calls this; the bot has its own path, pending.ts.
    if (path === '/api/broker/order') { if (!['open', 'close', 'change'].includes(body?.do) || body?.confirm !== true) return json(res, 400, { error: 'Bad request.' }); if (body.do === 'open' && !allows('orders', whoIs(req))) return json(res, 503, { error: 'New orders are paused. You can still close and change what is open.' }); const r = opts.broker.order(user, account, { do: body.do, name: typeof body.name === 'string' ? body.name.slice(0, 32) : undefined, long: body.long, lots: body.lots, sl: body.sl, tp: body.tp, price: body.price, ticket: typeof body.ticket === 'string' ? body.ticket.slice(0, 20) : undefined }, realFor(req), whoIs(req)?.e); return typeof r === 'string' ? json(res, 409, { error: r }) : json(res, 200, { order: r }); }
    if (path === '/api/broker/connect') return json(res, 200, { key: opts.broker.connect(user) }, { 'Cache-Control': 'no-store' });
    // Ends on cTrader's own page, where the person signs in and ticks their accounts. The cookie ties the way back to this browser.
    if (path === '/api/broker/ctrader') { if (!opts.ctrader || !sessionKey) return json(res, 503, { error: 'Not available.' }); const s = opts.ctrader.start(user, body?.trade === true), secure = req.headers['x-forwarded-proto'] === 'https'; return json(res, 200, { url: s.url }, { 'Cache-Control': 'no-store', 'Set-Cookie': note({ c: s.state }) + (secure ? '; Secure' : '') }); }
    if (path === '/api/broker/disconnect') { opts.ctrader?.forget(user); opts.broker.disconnect(user); return json(res, 200, { ok: true }); }
    return json(res, 404, { error: 'Not found.' });
  }
  const testHits = new Map<string, number[]>();
  async function pushRoute(req: IncomingMessage, res: ServerResponse, path: string, alerts: AlertsApi) {
    // A custom header cannot be sent by another website without the browser asking first, which blocks cross-site form posts.
    if (req.headers['x-requested-with'] !== 'bwenge') return json(res, 403, { error: 'Forbidden.' });
    const ip = caller(req); if (busy(req, 1, 'work')) return json(res, 429, { error: 'Too many requests.' }, { 'Retry-After': '60' });
    let body: any; try { body = await readJson(req); } catch { return json(res, 400, { error: 'Bad request.' }); }
    if (path === '/api/push/unsubscribe') { if (typeof body?.endpoint === 'string') alerts.unsubscribe(body.endpoint); return json(res, 200, { ok: true }); }
    const sub = cleanSubscription(body?.subscription); if (!sub) return json(res, 400, { error: 'That is not a valid push subscription.' });
    if (path === '/api/push/subscribe') return alerts.subscribe(sub, whoIs(req)?.u ?? 'local', Array.isArray(body?.markets) ? (body.markets as unknown[]).filter(isSymbolId).slice(0, 60) : undefined) === 'full' ? json(res, 409, { error: 'Too many devices are subscribed.' }) : json(res, 200, { ok: true });
    if (path === '/api/push/test') {
      const t = now(), recent = (testHits.get(ip) ?? []).filter((x) => t - x < 60_000); if (recent.length >= 3) return json(res, 429, { error: 'Wait a minute before another test.' });
      testHits.set(ip, [...recent, t]); const r = await alerts.test(sub); return json(res, r === 'ok' ? 200 : 502, { result: r });
    }
    return json(res, 404, { error: 'Not found.' });
  }

  return async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const url = new URL(req.url ?? '/', 'http://local'); const path = decodeURIComponent(url.pathname);
      if (path === '/healthz') return json(res, 200, { ok: true, ...(opts.version ? { version: opts.version } : {}), lite: opts.lite ? opts.lite.ready() : null });
      // Chart pictures for alerts. The address itself is the credential (an HMAC), so notifications and email clients can load it without a login.
      const snap = /^\/snap\/([A-Za-z0-9_.-]{10,400})\.png$/.exec(path);
      if (snap && opts.alerts) {
        if (busy(req)) return json(res, 429, { error: 'Too many requests.' }, { 'Retry-After': '60' });
        const png = opts.alerts.snapshot(snap[1]!); return png ? send(res, 200, Buffer.from(png), 'image/png', { 'Cache-Control': 'private, max-age=3600' }) : send(res, 404, 'Not found', 'text/plain; charset=utf-8');
      }
      // The link at the foot of an email. Opening it only asks, because mail apps open links by themselves; the button, or the mail app's own one, ends the emails.
      if (path === '/stop-emails' && opts.mailAlerts && (req.method === 'GET' || req.method === 'POST')) {
        if (busy(req)) return json(res, 429, { error: 'Too many requests.' }, { 'Retry-After': '60' }); const user = opts.mailAlerts.who(url.searchParams.get('u')?.slice(0, 200) ?? '', url.searchParams.get('k')?.slice(0, 80) ?? ''), html = { 'Cache-Control': 'no-store' };
        if (!user) return send(res, 400, page('Emails', '<h1>That link does not work</h1><p class="lead">Switch the emails off in Settings.</p><a class="go" href="/">Open Fidxtrade</a>'), 'text/html; charset=utf-8', html); if (req.method === 'POST') { opts.mailAlerts.stop(user); return send(res, 200, page('Emails', '<h1>Stopped</h1><p class="lead">You get no more of these emails. Price alerts you set yourself still come.</p><a class="go" href="/">Open Fidxtrade</a>'), 'text/html; charset=utf-8', html); }
        return send(res, 200, page('Emails', '<h1>Stop these emails?</h1><p class="lead">New signals, why markets moved, and your own trades. Price alerts you set yourself still come.</p><form method="post"><button class="go" type="submit">Stop them</button></form>'), 'text/html; charset=utf-8', html);
      }
      // A trade offered in an email. Opening the link only shows it; the button takes it, on the demo account.
      if (path === '/trade' && opts.confirm && (req.method === 'GET' || req.method === 'POST')) {
        if (busy(req)) return json(res, 429, { error: 'Too many requests.' }, { 'Retry-After': '60' }); const key = url.searchParams.get('k')?.slice(0, 80) ?? '', r = req.method === 'POST' ? await opts.confirm.take(key) : opts.confirm.look(key); return send(res, r.state === 'gone' ? 404 : 200, tradePage(r, req.method === 'POST'), 'text/html; charset=utf-8', { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
      }
      if (req.method === 'POST' && path === '/api/broker/sync') return await brokerSync(req, res);
      const oldHost = !!opts.mainUrl && (opts.oldHosts ?? []).includes(String(req.headers.host ?? '').toLowerCase());
      if (oldHost && (req.method === 'GET' || req.method === 'HEAD') && String(req.headers.accept ?? '').includes('text/html') && path !== '/sso') return send(res, 302, '', 'text/plain; charset=utf-8', { Location: `${opts.mainUrl}${path === '/login' ? '/' : (req.url ?? '/').replace(/^\/+/, '/')}`, 'Cache-Control': 'no-store' });
      // Signing in, sponsors, payments and the front page are open to anyone. The owner's password is checked below.
      if (!(path === '/login' && req.method === 'POST') && await front(req, res, path, url.searchParams)) return;
      if (guarded) {
        const secure = String(req.headers['x-forwarded-proto'] ?? '') === 'https', refusal = (error: string, owner = false, email = '') => signPage({ email: !!opts.accounts && !!opts.sendCode, google: !!opts.accounts && !!opts.google, password: !!opts.login, admin: !!opts.admin, ...(opts.sso ? { bwenge: opts.sso.loginUrl } : {}) }, { error, owner, email });
        if (path === '/sso' && opts.sso) {
          const t = new URL(req.url ?? '/', 'http://x').searchParams.get('t') ?? '';
          const who = checkTicket(t);
          if (!who) return send(res, 403, refusal('That Bwenge account is not allowed here, or the link expired. Try again.'), 'text/html; charset=utf-8', { 'Cache-Control': 'no-store' });
          if (!on('join') && !(who.proved && admins.includes(who.email)) && opts.accounts && !opts.accounts.knows(who.proved ? who.email : '', who.userId)) return send(res, 403, refusal('New accounts are closed for now.'), 'text/html; charset=utf-8', { 'Cache-Control': 'no-store' });
          const got = opts.accounts?.bwenge(who.userId, who.email, who.proved), me = got?.account ?? { id: who.userId, email: who.email, off: false }; if (me.off) return send(res, 403, refusal('This account is closed.'), 'text/html; charset=utf-8', { 'Cache-Control': 'no-store' });
          opts.onSignIn?.(me.id, me.email, got?.fresh ?? false);
          return send(res, 303, '', 'text/plain; charset=utf-8', { Location: '/', 'Set-Cookie': makeCookie(secure, { u: me.id, e: me.email }), 'Cache-Control': 'no-store' });
        }
        if (path === '/login') {
          if (req.method === 'POST' && (opts.login || opts.admin)) {
            const ip = who(req), t = now(), h = tries.get(ip); if (!h || t > h.reset) tries.set(ip, { n: 1, reset: t + 60_000 }); else h.n++;
            const all = tries.get('*'); if (all && t > all.reset) tries.delete('*'); if ((tries.get(ip)?.n ?? 0) > 6 || (tries.get('*')?.n ?? 0) > 200) return send(res, 429, refusal('Too many tries. Wait a minute.', true), 'text/html; charset=utf-8', { 'Retry-After': '60' });
            const from = req.headers.origin; if (from && from !== 'null' && (() => { try { return new URL(from).host !== req.headers.host; } catch { return true; } })()) return send(res, 403, refusal('Try again from this page.', true), 'text/html; charset=utf-8');
            let pw = '', email = ''; try { const f = await readForm(req); pw = f.get('password') ?? ''; email = (f.get('email') ?? '').trim().toLowerCase().slice(0, 120); } catch { return send(res, 400, refusal('Bad request.', true), 'text/html; charset=utf-8'); }
            const boss = !!email && !!opts.admin?.ok(email, pw); if (!boss && (email || !opts.login || !same(pw, opts.login.password))) { const w = tries.get('*'); if (w) w.n++; else tries.set('*', { n: 1, reset: t + 3_600_000 }); return send(res, 401, refusal(email ? 'Wrong email or password.' : 'Wrong password.', true, email), 'text/html; charset=utf-8', { 'Cache-Control': 'no-store' }); }
            // The same account as when they come in with a code, Google or Bwenge, so nothing of theirs is split in two.
            const me = boss ? opts.accounts?.enter(opts.admin!.email, 'email').account : undefined; if (me?.off) return send(res, 403, refusal('This account is closed.'), 'text/html; charset=utf-8', { 'Cache-Control': 'no-store' });
            tries.delete(ip); return send(res, 303, '', 'text/plain; charset=utf-8', { Location: boss ? '/admin' : '/', 'Set-Cookie': makeCookie(secure, me ? { u: me.id, e: me.email } : OWNER), 'Cache-Control': 'no-store' });
          }
        }
        if (path === '/logout' && req.method === 'POST') return send(res, 303, '', 'text/plain; charset=utf-8', { Location: '/login', 'Set-Cookie': `bw_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}` });
        // The app's own files hold no secrets, and the front page and link previews need them.
        const shared = (req.method === 'GET' || req.method === 'HEAD') && (/^\/(assets|welcome)\/[\w.-]+$/.test(path) || /^\/(icon[\w-]*\.(png|svg)|favicon\.ico|robots\.txt|manifest\.webmanifest)$/.test(path));
        if (!shared && !goodCookie(req) && !goodBasic(req)) {
          // Pages send people to the login page; scripts and API calls get a plain 401 they can recognise.
          if (String(req.headers.accept ?? '').includes('text/html') && (req.method === 'GET' || req.method === 'HEAD')) return send(res, 303, '', 'text/plain; charset=utf-8', { Location: '/login', 'Cache-Control': 'no-store' });
          return json(res, 401, { error: 'Sign in required.' });
        }
        if (path === '/login') return send(res, 303, '', 'text/plain; charset=utf-8', { Location: '/' });
        if (!shared && !allows('site', whoIs(req))) return String(req.headers.accept ?? '').includes('text/html') ? send(res, 503, restPage(opts.control?.notice() ?? null), 'text/html; charset=utf-8', { 'Cache-Control': 'no-store', 'Retry-After': '600' }) : json(res, 503, { error: 'Fidxtrade is being worked on. Back soon.', rest: true }, { 'Retry-After': '600', 'X-Site': 'closed' });
        if (path === '/closed') return send(res, 303, '', 'text/plain; charset=utf-8', { Location: '/' });
      }
      if (req.method === 'POST' && path.startsWith('/api/push/') && opts.alerts) return await pushRoute(req, res, path, opts.alerts);
      if (req.method === 'POST' && path === '/api/backtest') return await btRoute(req, res);
      if (path === '/api/mail-alerts' && (req.method === 'GET' || req.method === 'POST')) {
        const me = whoIs(req), user = me?.u ?? 'local', email = me?.e || (user === 'owner' || user === 'local' ? opts.ownerEmail ?? '' : ''), acc = opts.accounts?.get(user); if (!opts.mailAlerts || !email) return json(res, 200, { can: false });
        if (req.method === 'GET') return json(res, 200, { can: true, email, ...opts.mailAlerts.get(user) }); if (req.headers['x-requested-with'] !== 'bwenge') return json(res, 403, { error: 'Forbidden.' }); if (busy(req, 0.2, 'work')) return json(res, 429, { error: 'Too many requests. Wait a minute.' }, { 'Retry-After': '60' });
        if (acc && !acc.proved && user !== 'owner') return json(res, 403, { error: 'Sign in once with a code sent to your email, then switch this on.' }); let body: any; try { body = await readJson(req); } catch { return json(res, 400, { error: 'Bad request.' }); } const set = opts.mailAlerts.set(user, email, body); return set ? json(res, 200, { can: true, email, ...set }) : json(res, 400, { error: 'Bad request.' });
      }
      if (req.method === 'POST' && path.startsWith('/api/watches/')) return await watchRoute(req, res, path);
      if (req.method === 'POST' && path.startsWith('/api/paper/')) return await paperRoute(req, res, path);
      if (req.method === 'POST' && (path.startsWith('/api/access/') || path.startsWith('/api/ads/'))) return await accessRoute(req, res, path);
      if (req.method === 'POST' && path.startsWith('/api/pay/')) return await payRoute(req, res, path);
      if (path === '/api/admin' || path.startsWith('/api/admin/')) return await deskRoute(req, res, path);
      if (req.method === 'POST' && path.startsWith('/api/broker/')) return await brokerRoute(req, res, path);
      if (req.method === 'POST' && path.startsWith('/api/charts/')) return await chartsRoute(req, res, path);
      if (req.method === 'POST' && path.startsWith('/api/bot/')) return await botRoute(req, res, path);
      if (req.method === 'POST' && path.startsWith('/api/ai/')) return await aiRoute(req, res, path);
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed.' }, { Allow: 'GET, HEAD' });
      if (path === '/broker/ctrader/back' && opts.ctrader && opts.broker) { const q = url.searchParams, mine = readNote(req)?.c, code = q.get('code'), how = q.has('error') || !code ? 'no' : typeof mine !== 'string' || busy(req, 1, 'work') ? 'late' : await opts.ctrader.finish(whoIs(req)?.u ?? 'local', mine, q.get('state'), code); return send(res, 303, '', 'text/plain; charset=utf-8', { Location: `/?open=broker&ct=${how}`, 'Set-Cookie': 'fx_sign=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0', 'Cache-Control': 'no-store' }); }
      if (path.startsWith('/api/')) {
        // A chart that is already in memory costs nothing, and many phones on one mobile network share an address: it has its own, wider limit.
        const sp = url.searchParams, ready = path === '/api/history' && !sp.has('before') && TFS.has(sp.get('tf') ?? '') && isSymbolId(sp.get('symbol') ?? 'XAUUSD') && !!opts.held?.((sp.get('symbol') ?? 'XAUUSD') as SymbolId, sp.get('tf') as Timeframe, FETCH_LIMIT);
        if (ready ? busy(req, 10, 'chart') : path === '/api/history' && sp.has('before') ? false /* counted below, by itself */ : busy(req)) return json(res, 429, { error: 'Too many requests. Wait a minute.' }, { 'Retry-After': '60' });
        if (path === '/api/me') { const w = whoIs(req); const acct = w && w.u !== 'owner' && opts.billing ? await opts.billing.me(w.u).catch(() => null) : null; return json(res, 200, { owner: w?.u === 'owner', admin: canControlBot(req), email: w?.e ?? '', credits: acct }); }
        if (path === '/api/watches') { const u = whoIs(req)?.u ?? 'local'; return json(res, 200, { active: (opts.watches?.active(u) ?? []).map((w) => ({ id: w.id, symbol: w.symbol, email: w.email ?? null, text: describeWatch(w), kind: w.kind, price: w.price, tf: w.tf, note: w.note, expiresAt: w.expiresAt, recheck: w.recheck })), recent: (opts.watches?.recent(u, 8) ?? []).filter((w) => w.status !== 'active').map((w) => ({ id: w.id, symbol: w.symbol, text: describeWatch(w), status: w.status, firedAt: w.firedAt, firedPrice: w.firedPrice })) }); }
        /** What the IFA brain would draw on this market. The shape is for everyone; the trade follows the same lock as signals. */
        if (path === '/api/ifa') { const sym = url.searchParams.get('symbol') ?? 'XAUUSD'; if (!isSymbolId(sym)) return json(res, 400, { error: 'Unknown symbol.' }); const idea = await opts.ifa?.(sym) ?? null; return json(res, 200, { idea: idea?.plan && await locked(whoIs(req)?.u ?? 'local', '') ? { ...idea, plan: null } : idea }); }
        if (path === '/api/bot') { if (!opts.bot) return json(res, 200, { off: true }); const s = opts.bot.status(canControlBot(req) ? whoIs(req)?.u ?? 'local' : null) as any, shut = await locked(whoIs(req)?.u ?? 'local', ''); if (!canControlBot(req)) for (const k of ['models', 'learning', 'trend', 'ifa']) delete s[k]; /* how the brains work and learn stays on the server: only the owner sees it */ return json(res, 200, { ...s, ...(shut ? { account: { ...s.account, open: [] }, activity: [], ...(s.stops ? { stops: { ...s.stops, setups: [] } } : {}) } : {}), canControl: canControlBot(req) }); }
        if (path === '/api/access') { if (!opts.access) return json(res, 200, null); const u = whoIs(req)?.u ?? 'local'; await opts.access.learn(u, url.searchParams.has('fresh') ? 5_000 : undefined); return json(res, 200, accessFor(req, u)); }
        if (path === '/api/ads') { const u = whoIs(req)?.u ?? 'local'; return json(res, 200, { ad: opts.ads && on('ads') && opts.access?.view(u).ads ? opts.ads.next(PLACES.includes(url.searchParams.get('place') as Place) ? (url.searchParams.get('place') as Place) : 'app') : null }, { 'Cache-Control': 'no-store' }); }
        if (path === '/api/ads/all') return canControlBot(req) ? json(res, 200, opts.ads?.desk() ?? { ads: [] }) : json(res, 403, { error: 'Only the owner can see this.' });
        if (path === '/api/charts') {
          if (!opts.charts) return json(res, 200, { off: true, charts: [], notes: [], count: { charts: 0, failed: 0, wins: 0, notes: 0, talks: 0 } });
          const q = url.searchParams, sym = q.get('symbol'), show = q.get('show'), kind = q.get('kind'); if (sym && !isSymbolId(sym)) return json(res, 400, { error: 'Unknown symbol.' });
          const f: SnapFilter = { ...(sym ? { symbol: sym } : {}), ...(show && ['all', 'failed', 'wins', 'trades', 'analyses'].includes(show) ? { show: show as SnapFilter['show'] } : {}), ...(kind && ['analysis', 'entry', 'exit', 'refused', 'saved'].includes(kind) ? { kind: kind as SnapFilter['kind'] } : {}), ...(q.get('q') ? { q: q.get('q')!.slice(0, 80) } : {}), ...(Number(q.get('before')) > 0 ? { before: Number(q.get('before')) } : {}), limit: Math.min(100, Math.max(1, Number(q.get('limit') ?? 40) || 40)) };
          // The list is light: candles stay on the server until one chart is opened.
          const r = opts.charts.list(whoIs(req)?.u ?? 'local', f); return json(res, 200, { ...r, charts: r.charts.map(({ candles, drawings, ...c }) => ({ ...c, bars: candles.length, marks: drawings.length })) });
        }
        if (path === '/api/charts/chat') return json(res, 200, { turns: guarded && !whoIs(req) ? [] : opts.charts?.chat?.(whoIs(req)?.u ?? 'local', Number(url.searchParams.get('after')) || 0) ?? [], at: Date.now() });
        if (path.startsWith('/api/charts/')) { const c = opts.charts?.get(whoIs(req)?.u ?? 'local', path.slice('/api/charts/'.length).slice(0, 40)); return c ? json(res, 200, c) : json(res, 404, { error: 'Not found.' }); }
        if (path === '/api/broker') return json(res, 200, opts.broker ? { ...opts.broker.view(whoIs(req)?.u ?? 'local'), real: realFor(req), ...(opts.ctrader && sessionKey ? { ctrader: opts.ctrader.status(whoIs(req)?.u ?? 'local') } : {}) } : { linked: false, off: true, since: null, accounts: [] });
        if (path === '/api/paper') return json(res, 200, opts.paper ? opts.paper.snapshot(whoIs(req)?.u ?? 'local') : null);
        if (path === '/api/agent/runs') return json(res, 200, { runs: opts.runlog ? opts.runlog.list(whoIs(req)?.u ?? 'local', Math.min(100, Math.max(1, Number(url.searchParams.get('limit') ?? 30) || 30))) : [] });
        if (path === '/api/decisions') return json(res, 200, opts.paper?.decisions?.() ?? { markets: [], turns: [] });
        if (path === '/api/decision') { const sym = url.searchParams.get('symbol') ?? 'XAUUSD'; if (!isSymbolId(sym)) return json(res, 400, { error: 'Unknown symbol.' }); return json(res, 200, (await opts.paper?.decision?.(whoIs(req)?.u ?? 'local', sym, frameIn(url.searchParams.get('frame'))).catch(() => null)) ?? { thesis: null, waiting: false }); }
        if (path === '/api/outlook') { const sym = url.searchParams.get('symbol') ?? 'XAUUSD'; if (!isSymbolId(sym)) return json(res, 400, { error: 'Unknown symbol.' }); if (sym !== 'XAUUSD' && opts.warm) await opts.warm(sym, async (tf) => (await candles(tf, sym)).candles).catch(() => {}); return json(res, 200, { outlook: (await opts.outlook?.(sym)) ?? null }); }
        if (path === '/api/memory') { const sym = url.searchParams.get('symbol') ?? 'XAUUSD'; if (!isSymbolId(sym)) return json(res, 400, { error: 'Unknown symbol.' }); return json(res, 200, opts.memory ? { ...opts.memory.info(sym), check: opts.memory.evaluate(sym), moves: opts.memory.moves ? { ...opts.memory.moves.info(sym), check: opts.memory.moves.evaluate(sym) } : null } : { size: 0, wins: 0, builtAt: 0, building: false, check: null, moves: null }); }
        if (path === '/api/memory/export.csv') { if (!opts.memory) return json(res, 503, { error: 'The signal memory is not ready yet.' }); const won = url.searchParams.get('won') === '1'; return send(res, 200, opts.memory.csv(won, url.searchParams.get('book') === 'moves' ? 'moves' : 'signals', isSymbolId(url.searchParams.get('symbol')) ? (url.searchParams.get('symbol') as SymbolId) : 'XAUUSD'), 'text/csv; charset=utf-8', { 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="bwenge-${url.searchParams.get('book') === 'moves' ? 'moves' : 'signals'}-${won ? 'winners' : 'all'}.csv"` }); }
        if (path === '/api/screener') { const tf = url.searchParams.get('tf') ?? 'H1'; if (!TFS.has(tf)) return json(res, 400, { error: 'Unknown timeframe.' }); return opts.board && opts.held ? json(res, 200, screen(tf as Timeframe, opts.board.rows(), opts.held, now())) : json(res, 503, { error: 'Live markets are not set up on this server.' }); }
        if (path === '/api/markets') return opts.board ? json(res, 200, { at: now(), markets: await rowsFor(whoIs(req)?.u ?? 'local') }) : json(res, 503, { error: 'Live markets are not set up on this server.' });
        if (path.startsWith('/api/news/pic/')) { const p = await opts.pictures?.get(path.slice(14, 80)); return p ? send(res, 200, p.body, p.type, { 'Cache-Control': 'private, max-age=86400' }) : send(res, 404, 'Not found', 'text/plain; charset=utf-8', { 'Cache-Control': 'private, max-age=600' }); }
        if (path === '/api/pay') { const o = canControlBot(req); return json(res, 200, opts.pay ? { plans: opts.pay.plans(), ways: opts.pay.ways(o), test: opts.pay.test } : { plans: [], ways: [] }); }
        if (path === '/api/news') opts.reads?.touch();
        if (path === '/api/news') return opts.wire ? json(res, 200, { ...opts.wire.status(), items: opts.wire.list().map((x) => { const read = opts.reads?.of(x.id), pic = x.pic && !opts.pictures?.none(x.id); return { ...x, pic: !!opts.pictures && !!pic, ...(read ? { read: { moves: read.moves, why: read.why, ...pastOf(x.title, read) } } : {}) }; }), events: eventsNow(), moved: (opts.mind?.moves(8, 24 * 3_600_000) ?? []).map((m) => ({ id: m.id, symbol: m.symbol, at: m.at, pct: m.pct, ...(m.with ? { with: m.with } : {}), ...(m.cause ? { why: m.cause.why, sure: m.cause.sure, source: m.cause.source, url: m.cause.url } : {}) })) }) : json(res, 503, { error: 'News is turned off on this server.' });
        if (path === '/api/brief') { const sym = url.searchParams.get('symbol') ?? 'XAUUSD'; if (!isSymbolId(sym)) return json(res, 400, { error: 'Unknown symbol.' }); const snap = opts.brain?.snapshot(sym) as any; if (snap?.autopilot?.notes && await locked(whoIs(req)?.u ?? 'local', '')) snap.autopilot = { ...snap.autopilot, notes: [] }; return json(res, 200, snap ?? { news: { state: 'off', upcoming: [], headlines: [] } }); }
        if (path === '/api/backtest/candles') { const bt = btOf(url.searchParams.get('symbol') ?? 'XAUUSD'); if (!bt) return json(res, 503, { error: 'Backtests need live data on this server.' }); const btf = url.searchParams.get('tf'); try { return json(res, 200, { bars: await bt.candles(Number(url.searchParams.get('days')) || 30, BT_TFS.find((t) => t === btf)) }, { 'Cache-Control': 'private, max-age=300' }); } catch { return json(res, 502, { error: 'The data provider is not answering.' }); } }
        if (path === '/api/backtest/status') { const bt = btOf(url.searchParams.get('symbol') ?? 'XAUUSD'); return json(res, 200, bt ? bt.status() : { state: 'off', candles: 0, from: null, to: null, days: 0 }); }
        if (path === '/api/status') return json(res, 200, { ...(oldHost ? { home: opts.mainUrl } : {}), live: !!opts.history, ticks: opts.ticks?.XAUUSD?.status().state ?? 'off', feeds: Object.fromEntries(Object.entries(opts.ticks ?? {}).map(([k, v]) => [k, v!.status().state])) });
        if (path === '/api/alerts/status') return json(res, 200, { push: !!opts.alerts?.publicKey, key: opts.alerts?.publicKey ?? null, email: !!opts.alerts?.email, kinds: opts.alerts?.kinds ?? [], ai: !!opts.ai || !!(opts.access && opts.aiOwn) || !!opts.lite?.ready() });
        if (path === '/api/live/stream') { const sym = url.searchParams.get('symbol') ?? 'XAUUSD'; if (!isSymbolId(sym)) return json(res, 400, { error: 'Unknown symbol.' }); return sseOpen(req, res, sym); }
        if (path === '/api/book/stream') return bookOpen(req, res, url.searchParams.get('symbol') ?? '');
        if (path === '/api/prices/stream') return pricesOpen(req, res);
        if (path === '/api/live') {
          if (!opts.history) return json(res, 503, { error: 'Live data is not configured on this server.' }); const sym = url.searchParams.get('symbol') ?? 'XAUUSD'; if (!isSymbolId(sym)) return json(res, 400, { error: 'Unknown symbol.' });
          const tk = opts.ticks?.[sym]?.latest() ?? null;
          if (tk) {
            const candle = mergeTick(sym, tk); // the ticks build the forming candle; no vendor call is needed while they flow
            return json(res, 200, { candle, ...(tk.candle1 ? { m1: tk.candle1 } : {}), at: tk.at, capped: false, closed: false, fast: true, source: 'ticks', everyMs: 1000 });
          }
          const r = await liveTick(sym); return json(res, 200, { candle: r.candle, at: r.at, capped: r.capped, closed: r.closed, fast: false, source: 'vendor', everyMs: opts.liveTtlMs ?? 30_000 });
        }
        if (path === '/api/history') {
          const tf = url.searchParams.get('tf') ?? '', limit = Math.min(FETCH_LIMIT, Math.max(10, Number(url.searchParams.get('limit') ?? 500) || 500));
          if (!(url.searchParams.has('before') ? Object.hasOwn(TF_MS, tf) : TFS.has(tf))) return json(res, 400, { error: 'Unknown timeframe.' });
          if (!opts.history) return json(res, 503, { error: 'Live data is not configured on this server.' });
          const sym = url.searchParams.get('symbol') ?? 'XAUUSD'; if (!isSymbolId(sym)) return json(res, 400, { error: 'Unknown symbol.' });
          const before = Number(url.searchParams.get('before'));
          if (url.searchParams.has('before')) { // scrolling back: closed candles never change, so each stretch is asked once
            const ms = TF_MS[tf as Timeframe]; if (!opts.older || !Number.isFinite(before) || before <= 0 || before > now() || bucketOf(before, ms) !== before) return json(res, 400, { error: 'Bad date.' }); if (busy(req, 3, 'past')) return json(res, 429, { error: 'Too many requests.' }, { 'Retry-After': '60' });
            const k = `${sym}|${tf}|${before}`; let p = olderCache.get(k); if (!p) { if (olderCache.size > 200) olderCache.delete(olderCache.keys().next().value!); p = opts.older(tf as Timeframe, sym, before); olderCache.set(k, p); p.catch(() => olderCache.delete(k)); }
            try { return json(res, 200, { candles: await p }); } catch { return json(res, 502, { error: 'Older candles are not available right now.' }); }
          }
          try { const r = await candles(tf as Timeframe, sym); return json(res, 200, { candles: r.candles.slice(-limit) }, r.stale ? { 'X-Bwenge-Stale': '1' } : {}); }
          catch (e) { const code = (e as { code?: string })?.code; return json(res, code === 'RATE_LIMIT' ? 429 : 502, { error: code === 'RATE_LIMIT' ? 'The data provider is rate limiting. Try again in a minute.' : /has no M\d+ /.test((e as Error)?.message ?? '') ? (e as Error).message : 'The data provider is not answering.' }); }
        }
        return json(res, 404, { error: 'Not found.' });
      }
      // Static files, with the single-page app fallback. Anything that resolves outside the web root is refused.
      let file = normalize(join(root, path === '/' ? 'index.html' : path));
      if (file !== root && !file.startsWith(root + sep)) return send(res, 403, 'Forbidden', 'text/plain; charset=utf-8');
      if (!existsSync(file) || !statSync(file).isFile()) { if (extname(path)) return send(res, 404, 'Not found', 'text/plain; charset=utf-8'); file = join(root, 'index.html'); }
      if (!existsSync(file)) return send(res, 503, 'The web app has not been built. Run the build first.', 'text/plain; charset=utf-8');
      const rel = file.slice(root.length + 1).split(sep).join('/'); const immutable = rel.startsWith('assets/');
      const body = req.method === 'HEAD' ? '' : readFileSync(file);
      return send(res, 200, body, MIME[extname(file)] ?? 'application/octet-stream', { 'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache', 'X-Keep': `${rel}|${statSync(file).mtimeMs}` });
    } catch { return json(res, 500, { error: 'Server error.' }); }
  };
}
