import type { IncomingMessage, ServerResponse } from 'node:http';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanEmail, type Accounts } from './accounts.js';
import { adPage, PLACE_TEXT, readAsk, type Ad, type Ads } from './ads.js';
import type { Google } from './google.js';
import { usd, type Pay, type Way } from './pay.js';
import { codePage, esc, goPage, page, privacyPage, signPage, termsPage, type Business, type SignWays } from './pages.js';

export interface FrontOptions {
  webRoot: string; accounts?: Accounts; google?: Google; /** Sends the code. False when it could not be sent. */ sendCode?: (email: string, code: string) => Promise<boolean>; /** Which emails may come in. */ allowed: (email: string) => boolean; /** Whether someone who was never here may come in now. */ joins?: (email: string) => boolean; bwengeUrl?: string; password: boolean; /** The person who runs the site has a password. */ admin?: boolean;
  ads?: Ads; onAd?: (what: 'asked', ad: Ad) => void; pay?: Pay; business: Business; onSignIn?: (user: string, email: string, fresh: boolean) => void;
  /** What a visitor may see without signing in: a few prices, the next big release, the plans. */ open?: (chart: string | null) => unknown;
}
export interface FrontTools {
  send(res: ServerResponse, code: number, body: string | Buffer, type: string, extra?: Record<string, string>): void; json(res: ServerResponse, code: number, o: unknown, extra?: Record<string, string>): void;
  readForm(req: IncomingMessage): Promise<URLSearchParams>; readJson(req: IncomingMessage, max?: number): Promise<unknown>; ip(req: IncomingMessage): string; limited(key: string, max: number): boolean; now(): number;
  /** A signed value in a cookie of its own, for ten minutes. */ note(value: object): string; readNote(req: IncomingMessage): any; signIn(req: IncomingMessage, who: { u: string; e: string }): string; signedIn(req: IncomingMessage): boolean;
}
const HTML = 'text/html; charset=utf-8', TEXT = 'text/plain; charset=utf-8', FRESH = { 'Cache-Control': 'no-store' }, WAY: Record<Way, string> = { card: 'Card', momo: 'Mobile money', binance: 'Binance Pay', hand: 'Bank or transfer' };

/** Everything a person can reach before they sign in. Answers true when it dealt with the request. */
export function createFront(o: FrontOptions, t: FrontTools) {
  const ways: SignWays = { email: !!o.accounts && !!o.sendCode, google: !!o.accounts && !!o.google, password: o.password, admin: !!o.admin, ...(o.bwengeUrl ? { bwenge: o.bwengeUrl } : {}) }, open = ways.email || ways.google || !!ways.bwenge || !!ways.admin, hours = new Map<string, number[]>();
  const often = (key: string, max: number) => { const n = t.now(), l = (hours.get(key) ?? []).filter((x) => n - x < 3_600_000); if (l.length >= max) return true; if (hours.size > 5000) hours.clear(); hours.set(key, [...l, n]); return false; };
  const show = (res: ServerResponse, code: number, html: string, extra: Record<string, string> = {}) => { t.send(res, code, html, HTML, { ...FRESH, ...extra }); return true; }, go = (res: ServerResponse, to: string, cookies?: string[]) => { res.writeHead(303, { Location: to, ...FRESH, 'Referrer-Policy': 'no-referrer', ...(cookies ? { 'Set-Cookie': cookies } : {}) }); res.end(); return true; };
  const refuse = (res: ServerResponse, code: number, error: string, email?: string) => show(res, code, signPage(ways, { error, ...(email ? { email } : {}) }));
  /** A form posted from another site is not for us. */
  const foreign = (req: IncomingMessage) => { const from = req.headers.origin; if (!from || from === 'null') return false; try { return new URL(from).host !== req.headers.host; } catch { return true; } };
  const enter = (req: IncomingMessage, res: ServerResponse, email: string, via: 'email' | 'google', name?: string) => {
    if (o.joins && !o.joins(email) && !o.accounts!.knows(email)) return refuse(res, 403, 'New accounts are closed for now.'); const { account, fresh } = o.accounts!.enter(email, via, name); if (account.off) return refuse(res, 403, 'This account is closed.'); o.onSignIn?.(account.id, email, fresh); return go(res, '/', [t.signIn(req, { u: account.id, e: account.email }), 'fx_sign=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0']);
  };
  let font: Buffer | null | undefined; const fontFile = () => { if (font !== undefined) return font; try { const dir = join(o.webRoot, 'assets'), f = readdirSync(dir).find((x) => /^geist-latin-wght-normal.*\.woff2$/.test(x)); font = f ? readFileSync(join(dir, f)) : null; } catch { font = null; } return font; };

  async function login(req: IncomingMessage, res: ServerResponse, path: string, q: URLSearchParams, read: boolean): Promise<boolean> {
    if (path === '/login' && read) { if (t.signedIn(req)) return go(res, '/'); return show(res, 200, signPage(ways, { owner: q.has('owner') })); }
    if (path === '/login/email' && !read && ways.email) {
      if (foreign(req)) return refuse(res, 403, 'Try again from this page.'); let email: string | null; try { email = cleanEmail((await t.readForm(req)).get('email')); } catch { email = null; } if (!email) return refuse(res, 400, 'That does not look like an email address.');
      if (often(`code ${t.ip(req)}`, 20) || often('code *', 600)) return refuse(res, 429, 'Too many codes from here. Try again in an hour.', email); const cookie = { 'Set-Cookie': t.note({ e: email }) };
      // The same page is shown to everyone, so nobody can find out here which addresses may come in.
      if (!o.allowed(email)) return show(res, 200, codePage(email), cookie);
      const c = o.accounts!.code(email); if ('error' in c) return show(res, 429, codePage(email, c.error), cookie);
      if (!(await o.sendCode!(email, c.code))) { o.accounts!.unsent(email); return refuse(res, 502, 'The email could not be sent. Try another way to sign in.', email); } return show(res, 200, codePage(email), cookie);
    }
    if (path === '/login/code' && !read && ways.email) {
      if (foreign(req)) return refuse(res, 403, 'Try again from this page.'); const email = cleanEmail(t.readNote(req)?.e); if (!email) return refuse(res, 400, 'That took too long. Ask for a new code.'); if (often(`try ${t.ip(req)}`, 60)) return refuse(res, 429, 'Too many tries. Wait an hour.', email);
      let code = ''; try { code = (await t.readForm(req)).get('code') ?? ''; } catch { /* wrong below */ } const r = o.accounts!.check(email, code);
      if (r !== 'ok' || !o.allowed(email)) return show(res, 401, codePage(email, r === 'over' ? 'This code no longer works. Ask for a new one.' : 'That is not the code. Look again.')); return enter(req, res, email, 'email');
    }
    if (path === '/login/google' && read && ways.google) { const g = o.google!.start(); res.writeHead(302, { Location: g.url, ...FRESH, 'Set-Cookie': t.note({ s: g.state, v: g.verifier }) }); res.end(); return true; }
    if (path === '/login/google/back' && read && ways.google) {
      const n = t.readNote(req), code = q.get('code'); if (q.has('error')) return go(res, '/login'); if (!code || !n?.s || n.s !== q.get('state') || often(`google ${t.ip(req)}`, 60)) return refuse(res, 400, 'Google sign-in did not finish. Try again.');
      const p = await o.google!.finish(code, String(n.v)).catch(() => null); if (!p) return refuse(res, 502, 'Google could not confirm your account. Try again.'); if (!o.allowed(p.email)) return refuse(res, 403, 'That account is not allowed here.'); return enter(req, res, p.email, 'google', p.name);
    }
    return false;
  }

  /** A sponsor pays here, from the link in our letter. The long id in the address is their key. */
  async function adPay(req: IncomingMessage, res: ServerResponse, id: string, read: boolean): Promise<boolean> {
    const ad = o.ads?.get(id), pay = o.pay; if (!ad || !pay || ad.state === 'asked') return show(res, 404, page('Not found', '<h1>Not found</h1><p class="lead">This link is no longer in use.</p>'));
    const facts = `<dl><div><dt>Where</dt><dd>${PLACE_TEXT[ad.place][0]}</dd></div><div><dt>Weeks</dt><dd>${ad.weeks ?? 1}</dd></div><div><dt>To pay</dt><dd>${usd(ad.price ?? 0)}</dd></div></dl>`, user = `ad ${ad.id}`;
    if (ad.state === 'on') return show(res, 200, page('Your ad', `<h1>Your ad is live</h1><p class="lead">${esc(ad.by)}. ${ad.shown.toLocaleString('en-US')} shown, ${ad.clicks.toLocaleString('en-US')} pressed.</p>${ad.until ? `<dl><div><dt>Until</dt><dd>${new Date(ad.until).toISOString().slice(0, 10)}</dd></div></dl>` : ''}`));
    const list = (error?: string, code = 200) => show(res, code, page('Pay for your ad', `<h1>Pay for your ad</h1><p class="lead">${esc(ad.by)}. It starts when the payment arrives.</p>${facts}${error ? `<p class="err" role="alert">${esc(error)}</p>` : ''}<form method="post" class="stack">${pay.ways().map((w, i) => `<button class="${i ? 'alt' : 'go'}" name="by" value="${w}">${WAY[w]}</button>`).join('') || '<p class="fine">No way to pay is open yet. We will write to you.</p>'}</form>`));
    if (read) return list(); if (foreign(req)) return list('Try again from this page.', 403); if (often(`pay ${t.ip(req)}`, 20)) return list('Too many tries. Wait an hour.', 429); let by: Way; try { by = (await t.readForm(req)).get('by') as Way; } catch { return list('Try again.', 400); }
    const r = await pay.start({ user, email: ad.contact ?? '', name: `Ad, ${ad.weeks ?? 1} weeks`, usd: ad.price ?? 0, ad: ad.id }, by); if (typeof r === 'string') return list(r, 409);
    if (r.url) return show(res, 200, goPage(r.url, WAY[by])); pay.sent(r.order.id, user, ad.contact);
    return show(res, 200, page('Pay by transfer', `<h1>Pay by transfer</h1><p class="lead">Send ${usd(r.order.usd)} and write this reference with it.</p><dl><div><dt>Reference</dt><dd><b>${r.order.ref}</b></dd></div></dl><p style="white-space:pre-line">${esc(r.hand ?? '')}</p><p class="fine">Your ad starts once we see the money. We will write to you.</p>`));
  }

  return async (req: IncomingMessage, res: ServerResponse, path: string, q: URLSearchParams): Promise<boolean> => {
    const read = req.method === 'GET' || req.method === 'HEAD'; if (!read && req.method !== 'POST') return false;
    if (path === '/font.woff2' && read) { const f = fontFile(); if (!f) { t.send(res, 404, 'Not found', TEXT); return true; } t.send(res, 200, f, 'font/woff2', { 'Cache-Control': 'public, max-age=604800' }); return true; }
    if (path.startsWith('/api/public')) { if (!o.open || path !== '/api/public') return false; if (t.limited(`open ${t.ip(req)}`, 240)) t.json(res, 429, { error: 'Too many requests.' }, { 'Retry-After': '60' }); else t.json(res, 200, await o.open(q.get('chart')), FRESH); return true; }
    if (path.startsWith('/api/ads/pic/') && read && o.ads) { const p = o.ads.pic(path.slice(13, 60)); if (!p) t.send(res, 404, 'Not found', TEXT); else t.send(res, 200, p.body, p.type, { 'Cache-Control': 'public, max-age=86400' }); return true; }
    if (path === '/terms' && read) return show(res, 200, termsPage(o.business)); if (path === '/privacy' && read) return show(res, 200, privacyPage(o.business));
    if (path === '/advertise' && o.ads) {
      const ask = (code: number, x?: Parameters<typeof adPage>[1]) => show(res, code, adPage(o.ads!.rates(), x)); if (read) return ask(200);
      let was: Record<string, string>; try { was = Object.fromEntries(await t.readForm(req)); } catch { return ask(400, { error: 'That was too long.' }); } if (was.website) return ask(200, { done: true });
      const x = readAsk(was); if (typeof x === 'string') return ask(400, { error: x, was }); if (often(`ask ${t.ip(req)}`, 4)) return ask(429, { error: 'Too many requests. Try again in an hour.', was }); const a = o.ads.ask(x); if (!a) return ask(503, { error: 'We have many requests to read. Try again tomorrow.', was }); o.onAd?.('asked', a); return ask(200, { done: true });
    }
    if (path.startsWith('/go/ad/') && o.ads && read) { const to = t.limited(`ad ${t.ip(req)}`, 60) ? null : o.ads.click(path.slice(7, 40)); res.writeHead(302, { Location: to ?? '/', ...FRESH, 'Referrer-Policy': 'no-referrer' }); res.end(); return true; }
    if (path.startsWith('/pay/ad/')) return adPay(req, res, path.slice(8, 48), read);
    if (path === '/pay/back' && read && o.pay) { if (t.limited(`back ${t.ip(req)}`, 30)) return go(res, '/'); const x = await o.pay.settle(q.get('ref') ?? q.get('tx_ref') ?? ''); return go(res, !x ? '/' : x.ad ? `/pay/ad/${x.ad}` : `/?paid=${x.state === 'paid' ? 'yes' : x.state === 'void' ? 'no' : 'soon'}`); }
    if (path.startsWith('/pay/hook/') && !read && o.pay) {
      if (t.limited(`hook ${t.ip(req)}`, 120)) { t.json(res, 429, { error: 'Too many requests.' }); return true; } let body: unknown; try { body = await t.readJson(req, 65_536); } catch { t.json(res, 400, { error: 'Bad request.' }); return true; }
      const from = path.slice(10, 40), ok = await o.pay.notice(from, String(req.headers['verif-hash'] ?? ''), body); t.json(res, ok ? 200 : 401, from === 'binance' ? { returnCode: ok ? 'SUCCESS' : 'FAIL', returnMessage: null } : { ok }); return true;
    }
    if (path === '/login' || path.startsWith('/login/')) return login(req, res, path, q, read);
    if (read && open && (path === '/welcome' || (path === '/' && !t.signedIn(req) && String(req.headers.accept ?? '').includes('text/html')))) { const f = join(o.webRoot, 'welcome.html'); if (!existsSync(f)) return false; // The page carries its own sign-in, with only the ways that work here, so it is there at the first paint.
      const have = [ways.email && 'email', ways.google && 'google', ways.bwenge && 'bwenge', (ways.admin || ways.password) && 'password'].filter(Boolean).join(' '); t.send(res, 200, readFileSync(f, 'utf8').replace('data-ways=""', () => `data-ways="${have}"`).replace('href="/login#bwenge"', () => `href="${esc(ways.bwenge ?? '/login')}"`), HTML, FRESH); return true; }
    return false;
  };
}
