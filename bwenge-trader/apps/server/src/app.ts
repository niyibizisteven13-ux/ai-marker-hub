import { createHash, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { TF_MS, type Candle, type Timeframe } from '@bwenge/engine';
import { cleanSubscription, type PushSubscription, type SendResult } from '@bwenge/notify';

export type HistoryFn = (tf: Timeframe, limit: number) => Promise<Candle[]>;
/** What the server offers for alerts; the scanner and the subscription list sit behind it. */
export interface AlertsApi {
  publicKey?: string; email: boolean; kinds: string[];
  subscribe(sub: PushSubscription): 'ok' | 'full'; unsubscribe(endpoint: string): void; test(sub: PushSubscription): Promise<SendResult>;
  snapshot(token: string): Uint8Array | null;
}
export interface AppOptions {
  alerts?: AlertsApi;
  webRoot: string;
  /** Fetches candles from the data vendor. Undefined = no key configured (live data off). */
  history?: HistoryFn;
  /** If set, every page and API route except /healthz asks for this login (HTTP Basic). */
  login?: { user: string; password: string };
  now?: () => number;
  /** Requests per minute per visitor for /api routes. */
  ratePerMinute?: number;
}

const TFS = new Set<string>(['M1', 'M5', 'M15', 'H1', 'H4', 'D1']);
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.map': 'application/json', '.txt': 'text/plain; charset=utf-8' };
// The only outside content allowed is TradingView's own chart widget (its script and its frame).
const CSP = "default-src 'self'; script-src 'self' https://s3.tradingview.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://s3.tradingview.com; connect-src 'self'; frame-src https://*.tradingview.com https://*.tradingview-widget.com; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const FETCH_LIMIT = 500;

/** How long a fetched candle list stays valid: until just after the next candle of that timeframe closes, so the vendor is asked at most once per candle. */
export const validUntil = (tf: Timeframe, fetchedAt: number, delayMs = 5000) => (Math.floor((fetchedAt - delayMs) / TF_MS[tf]) + 1) * TF_MS[tf] + delayMs;

const digest = (s: string) => createHash('sha256').update(s).digest();
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

/** The whole server as one request handler, so it can be run by Node's http server or called directly in tests. */
export function createApp(opts: AppOptions) {
  const now = opts.now ?? Date.now, rate = opts.ratePerMinute ?? 120; const root = resolve(opts.webRoot);
  const cache = new Map<Timeframe, { at: number; candles: Candle[] }>(); const inflight = new Map<Timeframe, Promise<Candle[]>>();
  const hits = new Map<string, { n: number; reset: number }>();

  const send = (res: ServerResponse, code: number, body: string | Buffer, type: string, extra: Record<string, string> = {}) => {
    res.writeHead(code, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': CSP, 'X-Frame-Options': 'DENY', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', ...extra }); res.end(body);
  };
  const json = (res: ServerResponse, code: number, o: unknown, extra: Record<string, string> = {}) => send(res, code, JSON.stringify(o), 'application/json; charset=utf-8', { 'Cache-Control': 'no-store', ...extra });
  const who = (req: IncomingMessage) => { const loop = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? ''); const xf = loop ? String(req.headers['x-forwarded-for'] ?? '').split(',')[0]!.trim() : ''; return xf || req.socket.remoteAddress || 'unknown'; };
  const limited = (ip: string) => { const t = now(); const h = hits.get(ip); if (!h || t > h.reset) { hits.set(ip, { n: 1, reset: t + 60_000 }); if (hits.size > 5000) hits.clear(); return false; } h.n++; return h.n > rate; };

  async function candles(tf: Timeframe): Promise<{ candles: Candle[]; stale: boolean }> {
    const hit = cache.get(tf);
    if (hit && now() < validUntil(tf, hit.at)) return { candles: hit.candles, stale: false };
    let p = inflight.get(tf);
    if (!p) { p = opts.history!(tf, FETCH_LIMIT).finally(() => inflight.delete(tf)); inflight.set(tf, p); }
    try { const c = await p; cache.set(tf, { at: now(), candles: c }); return { candles: c, stale: false }; }
    catch (e) { if (hit) return { candles: hit.candles, stale: true }; throw e; }
  }

  const readJson = (req: IncomingMessage): Promise<unknown> => new Promise((ok, no) => { let n = 0; const parts: Buffer[] = []; req.on('data', (c: Buffer) => { n += c.length; if (n > 8192) { no(new Error('too big')); req.destroy(); } else parts.push(c); }); req.on('end', () => { try { ok(JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch { no(new Error('bad json')); } }); req.on('error', no); });
  const testHits = new Map<string, number[]>();
  async function pushRoute(req: IncomingMessage, res: ServerResponse, path: string, alerts: AlertsApi) {
    // A custom header cannot be sent by another website without the browser asking first, which blocks cross-site form posts.
    if (req.headers['x-requested-with'] !== 'bwenge') return json(res, 403, { error: 'Forbidden.' });
    const ip = who(req); if (limited(ip)) return json(res, 429, { error: 'Too many requests.' }, { 'Retry-After': '60' });
    let body: any; try { body = await readJson(req); } catch { return json(res, 400, { error: 'Bad request.' }); }
    if (path === '/api/push/unsubscribe') { if (typeof body?.endpoint === 'string') alerts.unsubscribe(body.endpoint); return json(res, 200, { ok: true }); }
    const sub = cleanSubscription(body?.subscription); if (!sub) return json(res, 400, { error: 'That is not a valid push subscription.' });
    if (path === '/api/push/subscribe') return alerts.subscribe(sub) === 'full' ? json(res, 409, { error: 'Too many devices are subscribed.' }) : json(res, 200, { ok: true });
    if (path === '/api/push/test') {
      const t = now(), recent = (testHits.get(ip) ?? []).filter((x) => t - x < 60_000); if (recent.length >= 3) return json(res, 429, { error: 'Wait a minute before another test.' });
      testHits.set(ip, [...recent, t]); const r = await alerts.test(sub); return json(res, r === 'ok' ? 200 : 502, { result: r });
    }
    return json(res, 404, { error: 'Not found.' });
  }

  return async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const url = new URL(req.url ?? '/', 'http://local'); const path = decodeURIComponent(url.pathname);
      if (path === '/healthz') return json(res, 200, { ok: true });
      // Chart pictures for alerts. The address itself is the credential (an HMAC), so notifications and email clients can load it without a login.
      const snap = /^\/snap\/([A-Za-z0-9_.-]{10,400})\.png$/.exec(path);
      if (snap && opts.alerts) {
        if (limited(who(req))) return json(res, 429, { error: 'Too many requests.' }, { 'Retry-After': '60' });
        const png = opts.alerts.snapshot(snap[1]!); return png ? send(res, 200, Buffer.from(png), 'image/png', { 'Cache-Control': 'private, max-age=3600' }) : send(res, 404, 'Not found', 'text/plain; charset=utf-8');
      }
      if (opts.login) {
        const m = /^Basic (.+)$/.exec(String(req.headers.authorization ?? '')); const [u = '', ...rest] = m ? Buffer.from(m[1]!, 'base64').toString('utf8').split(':') : [];
        if (!(m && same(u, opts.login.user) && same(rest.join(':'), opts.login.password))) return send(res, 401, 'Login required', 'text/plain; charset=utf-8', { 'WWW-Authenticate': 'Basic realm="Bwenge Trader", charset="UTF-8"' });
      }
      if (req.method === 'POST' && path.startsWith('/api/push/') && opts.alerts) return await pushRoute(req, res, path, opts.alerts);
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed.' }, { Allow: 'GET, HEAD' });
      if (path.startsWith('/api/')) {
        if (limited(who(req))) return json(res, 429, { error: 'Too many requests. Wait a minute.' }, { 'Retry-After': '60' });
        if (path === '/api/status') return json(res, 200, { live: !!opts.history });
        if (path === '/api/alerts/status') return json(res, 200, { push: !!opts.alerts?.publicKey, key: opts.alerts?.publicKey ?? null, email: !!opts.alerts?.email, kinds: opts.alerts?.kinds ?? [] });
        if (path === '/api/history') {
          const tf = url.searchParams.get('tf') ?? '', limit = Math.min(FETCH_LIMIT, Math.max(10, Number(url.searchParams.get('limit') ?? 500) || 500));
          if (!TFS.has(tf)) return json(res, 400, { error: 'Unknown timeframe.' });
          if (!opts.history) return json(res, 503, { error: 'Live data is not configured on this server.' });
          try { const r = await candles(tf as Timeframe); return json(res, 200, { candles: r.candles.slice(-limit) }, r.stale ? { 'X-Bwenge-Stale': '1' } : {}); }
          catch (e) { const code = (e as { code?: string })?.code; return json(res, code === 'RATE_LIMIT' ? 429 : 502, { error: code === 'RATE_LIMIT' ? 'The data provider is rate limiting. Try again in a minute.' : 'The data provider is not answering.' }); }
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
      return send(res, 200, body, MIME[extname(file)] ?? 'application/octet-stream', { 'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' });
    } catch { return json(res, 500, { error: 'Server error.' }); }
  };
}
