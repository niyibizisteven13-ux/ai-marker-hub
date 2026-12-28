import { createHmac } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAccess } from './access.js';
import { createAdmin, hashPassword } from './admin.js';
import { createAccounts } from './accounts.js';
import { createAds } from './ads.js';
import { createApp, type AppOptions } from './app.js';
import { createGoogle } from './google.js';
import { createPay, yearOf, type Order } from './pay.js';

const dir = () => mkdtempSync(join(tmpdir(), 'money-')), servers: Server[] = []; afterEach(() => { servers.splice(0).forEach((s) => s.close()); });
/** Stand-ins for Flutterwave and Binance: they answer what `state` says. */
const shops = () => {
  const state: { flw: any; bin: any; asked: string[]; sent: any[] } = { flw: null, bin: null, asked: [], sent: [] };
  const f = (async (url: string, init: RequestInit = {}) => {
    const u = String(url), body = init.body ? JSON.parse(String(init.body)) : null; state.asked.push(u); if (body) state.sent.push(body); const h = new Headers(init.headers);
    if (u.endsWith('/v3/payments')) { expect(h.get('authorization')).toMatch(/^Bearer FLWSECK/); return Response.json({ status: 'success', data: { link: `https://checkout.flutterwave.com/v3/hosted/pay/${body.tx_ref}` } }); }
    if (u.includes('verify_by_reference')) return state.flw ? Response.json({ status: 'success', data: state.flw }) : Response.json({ status: 'error' }, { status: 400 });
    const want = createHmac('sha512', 'bin-secret').update(`${h.get('BinancePay-Timestamp')}\n${h.get('BinancePay-Nonce')}\n${init.body}\n`).digest('hex').toUpperCase(); expect(h.get('BinancePay-Signature')).toBe(want); expect(h.get('BinancePay-Nonce')).toMatch(/^[A-Za-z]{32}$/);
    return u.endsWith('/v3/order') ? Response.json({ status: 'SUCCESS', data: { checkoutUrl: 'https://pay.binance.com/en/checkout/x' } }) : Response.json({ status: 'SUCCESS', data: state.bin });
  }) as typeof fetch; return { state, f };
};
const till = (o: Partial<Parameters<typeof createPay>[0]> = {}) => { let t = Date.parse('2026-12-27T10:00:00Z'); const s = shops(), paid: Order[] = [], file = join(dir(), 'pay.json'), pay = createPay({ file, base: 'https://fx.test', now: () => t, fetcher: s.f, flutterwave: { secret: 'FLWSECK-live', hash: 'word' }, binance: { key: 'k', secret: 'bin-secret' }, onPaid: (x) => paid.push(x), ...o }); return { pay, paid, file, ...s, pass: (ms: number) => { t += ms; }, at: () => t }; };
const ann = { user: 'u1', email: 'ann@x.co' }, DAY = 86_400_000;

describe('money in', () => {
  it('a card payment opens the plan only after Flutterwave itself confirms it, once', async () => {
    const { pay, state, paid, pass, at } = till(), r = await pay.buy(ann, 'plus', 1, 'card'); if (typeof r === 'string') throw new Error(r); expect(r.url).toContain('checkout.flutterwave.com'); expect(state.sent[0]).toMatchObject({ amount: 9, currency: 'USD', customer: { email: 'ann@x.co' } });
    await pay.settle(r.order.id); expect(pay.member('u1')).toBeNull(); pass(5000);
    state.flw = { status: 'successful', tx_ref: r.order.id, amount: 9, currency: 'USD' }; expect(await pay.notice('flutterwave', 'wrong', { data: { tx_ref: r.order.id } })).toBe(false); expect(pay.member('u1')).toBeNull();
    expect(await pay.notice('flutterwave', 'word', { data: { tx_ref: r.order.id } })).toBe(true); expect(pay.member('u1')).toMatchObject({ id: 'plus', ai: 60 }); expect(pay.member('u1')!.until).toBe(Date.parse('2027-01-27T10:00:05Z')); pass(5000); await pay.notice('flutterwave', 'word', { data: { tx_ref: r.order.id } }); expect(paid).toHaveLength(1);
    pass(32 * DAY); expect(pay.member('u1')).toBeNull(); expect(at()).toBeGreaterThan(0);
  });
  it('too little money, another currency or another order opens nothing', async () => {
    for (const bad of [{ amount: 1 }, { currency: 'NGN' }, { tx_ref: 'other' }, { status: 'failed' }]) { const { pay, state } = till(), r = await pay.buy(ann, 'pro', 1, 'card') as { order: Order }; state.flw = { status: 'successful', tx_ref: r.order.id, amount: 19, currency: 'USD', ...bad }; await pay.settle(r.order.id); expect(pay.member('u1')).toBeNull(); }
  });
  it('Binance is asked with a right signature, and a year costs ten months', async () => {
    const { pay, state } = till(), r = await pay.buy(ann, 'pro', 12, 'binance') as { order: Order; url: string }; expect(r.url).toContain('pay.binance.com'); expect(r.order).toMatchObject({ usd: yearOf(19), currency: 'USDT' }); expect(yearOf(19)).toBe(190);
    state.bin = { status: 'PAID', merchantTradeNo: r.order.id, orderAmount: '190.00', currency: 'USDT' }; await pay.notice('binance', '', { data: JSON.stringify({ merchantTradeNo: r.order.id }) }); expect(pay.member('u1')!.until).toBe(Date.parse('2027-12-27T10:00:00Z'));
  });
  it('a payment whose notice never came is found by asking', async () => { const { pay, state, pass } = till(), r = await pay.buy(ann, 'plus', 1, 'card') as { order: Order }; state.flw = { status: 'successful', tx_ref: r.order.id, amount: 9, currency: 'USD' }; pass(61_000); await pay.sweep(); expect(pay.member('u1')?.id).toBe('plus'); });
  it('a transfer by hand waits for the owner, and nobody else can touch it', async () => {
    const { pay } = till(); expect(await pay.buy(ann, 'plus', 1, 'hand')).toBeTypeOf('string'); expect(pay.setup({ plans: { plus: { usd: 10, ai: 50 } }, rwf: '1450', hand: 'MoMo 0780 000 000' })).toBeNull(); expect(pay.ways()).toEqual(['card', 'momo', 'binance', 'hand']);
    const r = await pay.buy(ann, 'plus', 1, 'hand') as { order: Order; hand: string }; expect(r.hand).toContain('MoMo'); expect(r.order.usd).toBe(10); expect(pay.sent(r.order.id, 'u2', 'mine')).toBeNull(); expect(pay.desk().waiting).toHaveLength(0); pay.sent(r.order.id, 'u1', 'from 0788'); expect(pay.desk().waiting).toHaveLength(1); expect(pay.member('u1')).toBeNull(); pay.confirm(r.order.id); expect(pay.member('u1')?.name).toBe('Plus'); expect(pay.confirm(r.order.id)).toBeNull(); expect(pay.desk().all).toBe(10);
  });
  it('mobile money is asked in francs, a test key is only for the owner', async () => {
    const a = till(); a.pay.setup({ rwf: 1450 }); await a.pay.buy(ann, 'plus', 1, 'momo'); expect(a.state.sent[0]).toMatchObject({ amount: 13_050, currency: 'RWF' });
    const b = till({ flutterwave: { secret: 'FLWSECK_TEST-x' }, binance: undefined }); expect(b.pay.ways()).toEqual([]); expect(b.pay.ways(true)).toEqual(['card']); expect(await b.pay.buy(ann, 'plus', 1, 'card')).toBeTypeOf('string');
  });
  it('more time is added to what is left, and all of it survives a restart', async () => {
    const x = till(); x.pay.give('u1', 'plus', 1); x.pay.give('u1', 'plus', 1); expect(x.pay.member('u1')!.until).toBe(Date.parse('2027-02-27T10:00:00Z')); const again = createPay({ file: x.file, base: 'https://fx.test', now: x.at }); expect(again.member('u1')?.id).toBe('plus'); again.end('u1'); expect(again.member('u1')).toBeNull();
  });
  it('a payment page on a strange address is never opened', async () => { const { pay } = till({ fetcher: (async () => Response.json({ data: { link: 'https://flutterwave.com.evil.example/pay' } })) as typeof fetch }); expect(await pay.buy(ann, 'plus', 1, 'card')).toMatch(/did not open/); });
});

describe('people', () => {
  it('a code works once, for its address, for ten minutes, and five wrong tries end it', () => {
    let t = 1e12; const a = createAccounts({ file: join(dir(), 'a.json'), now: () => t }), get = (e: string) => (a.code(e) as { code: string }).code; let c = get('a@x.co'); expect(c).toMatch(/^\d{6}$/); expect(a.code('a@x.co')).toHaveProperty('error'); expect(a.check('b@x.co', c)).toBe('over'); expect(a.check('a@x.co', ` ${c.slice(0, 3)} ${c.slice(3)}`)).toBe('ok'); expect(a.check('a@x.co', c)).toBe('over');
    t += 60_000; c = get('a@x.co'); t += 601_000; expect(a.check('a@x.co', c)).toBe('over'); c = get('a@x.co'); const no = c === '111111' ? '222222' : '111111'; for (let i = 0; i < 4; i++) expect(a.check('a@x.co', no)).toBe('wrong'); expect(a.check('a@x.co', no)).toBe('over'); expect(a.check('a@x.co', c)).toBe('over');
  });
  it('one person stays one account over email, Google and Bwenge, but only when the email was proved', () => {
    const a = createAccounts({ file: join(dir(), 'a.json') }), one = a.enter('ann@x.co', 'email'); expect(one.fresh).toBe(true); expect(a.enter('ann@x.co', 'google', 'Ann').account.id).toBe(one.account.id); expect(a.bwenge('bw1', 'ann@x.co', true).account).toMatchObject({ id: one.account.id, via: ['email', 'google', 'bwenge'] }); expect(a.bwengeOf(one.account.id)).toBe('bw1');
    const thief = a.bwenge('bw2', 'ann@x.co', false).account; expect(thief.id).toBe('bw2'); expect(a.enter('ann@x.co', 'email').account.id).toBe(one.account.id); // someone who only typed Ann's address on Bwenge gets nothing of hers
  });
  it('Google: a token for another app, an unproved email or an old token is refused', async () => {
    const claim = { iss: 'https://accounts.google.com', aud: 'me', exp: Date.now() / 1000 + 600, email: 'Ann@x.co', email_verified: true, name: 'Ann' }, run = (c: object) => createGoogle({ id: 'me', secret: 's', back: 'https://fx.test/b', fetcher: (async () => Response.json({ id_token: `h.${Buffer.from(JSON.stringify({ ...claim, ...c })).toString('base64url')}.s` })) as typeof fetch }).finish('c', 'v');
    expect(await run({})).toEqual({ email: 'ann@x.co', name: 'Ann' }); for (const bad of [{ aud: 'other' }, { email_verified: false }, { exp: 5 }, { iss: 'https://evil.example' }]) expect(await run(bad)).toBeNull();
  });
});

async function site(o: Partial<AppOptions> = {}) {
  const root = dir(), data = dir(), mails: Array<[string, string]> = [], s = shops(); mkdirSync(join(root, 'assets')); writeFileSync(join(root, 'index.html'), '<p>the app</p>'); writeFileSync(join(root, 'welcome.html'), '<p data-ways="">the front page</p>'); writeFileSync(join(root, 'assets', 'a.js'), '1');
  const accounts = createAccounts({ file: join(data, 'a.json') }), ads = createAds({ file: join(data, 'ads.json') }), pay = createPay({ file: join(data, 'p.json'), base: 'https://fx.test', fetcher: s.f, flutterwave: { secret: 'FLWSECK-live', hash: 'word' }, onPaid: (x) => { if (x.ad) ads.start(x.ad); } }), access = createAccess({ file: join(data, 'access.json'), member: pay.member, upgradeUrl: '' });
  const app = createApp({ webRoot: root, login: { user: 'trader', password: 'secret-pass' }, accounts, ads, pay, access, botAdmins: ['boss@x.co'], sendCode: async (e, c) => { mails.push([e, c]); return true; }, ...o }), srv = createServer((a, b) => void app(a, b)); await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r)); servers.push(srv); const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const form = (path: string, b: Record<string, string>, h: Record<string, string> = {}) => fetch(`${url}${path}`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', ...h }, body: new URLSearchParams(b) }), jar = (r: Response, name: string) => (r.headers.getSetCookie().find((c) => c.startsWith(`${name}=`)) ?? '').split(';')[0]!;
  const enter = async (email: string) => { const a = await form('/login/email', { email }), code = mails.filter(([e]) => e === email).at(-1)![1], b = await form('/login/code', { code }, { cookie: jar(a, 'fx_sign') }), cookie = jar(b, 'bw_session'); expect(b.status).toBe(303); return { cookie, get: async (p: string) => (await fetch(`${url}${p}`, { headers: { cookie } })), post: async (p: string, body: object = {}) => { const r = await fetch(`${url}${p}`, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-requested-with': 'bwenge' }, body: JSON.stringify(body) }); return { status: r.status, j: await r.json() as any }; } }; };
  return { url, form, jar, enter, mails, accounts, pay, ads, state: s.state };
}
describe('the way in', () => {
  it('a visitor sees the front page, its files and the prices, and nothing else', async () => {
    const { url } = await site(), html = { headers: { accept: 'text/html' }, redirect: 'manual' as const }; expect(await (await fetch(url, html)).text()).toBe('<p data-ways="email password">the front page</p>'); expect((await fetch(`${url}/assets/a.js`)).status).toBe(200); expect((await fetch(`${url}/api/public`)).status).toBe(200); expect((await fetch(`${url}/api/access`)).status).toBe(401); expect((await fetch(`${url}/api/admin`)).status).toBe(401); expect((await fetch(`${url}/admin`, html)).headers.get('location')).toBe('/login'); for (const p of ['/terms', '/privacy', '/login', '/advertise']) expect((await fetch(`${url}${p}`, html)).status).toBe(200);
    expect((await fetch(`${url}/assets/..%2f..%2fpackage.json`)).status).not.toBe(200);
  });
  it('email, then the code, then the app', async () => {
    const { url, form, jar, mails, enter } = await site(), a = await form('/login/email', { email: ' Ann@X.co ' }); expect(await a.text()).toContain('ann@x.co'); expect(mails[0]![0]).toBe('ann@x.co'); const note = jar(a, 'fx_sign'), wrong = await form('/login/code', { code: '000000' === mails[0]![1] ? '000001' : '000000' }, { cookie: note }); expect(wrong.status).toBe(401); expect(jar(wrong, 'bw_session')).toBe('');
    const ok = await form('/login/code', { code: mails[0]![1] }, { cookie: note }); expect(ok.headers.get('location')).toBe('/'); const cookie = jar(ok, 'bw_session'); expect(await (await fetch(url, { headers: { cookie, accept: 'text/html' } })).text()).toContain('the app'); expect((await fetch(`${url}/api/me`, { headers: { cookie } })).status).toBe(200);
    expect((await fetch(`${url}/api/me`, { headers: { cookie: note.replace('fx_sign', 'bw_session') } })).status).toBe(401); // the ten-minute note is not a session
    expect((await form('/login/code', { code: '123456' })).status).toBe(400); expect((await form('/login/email', { email: 'b@x.co' }, { origin: 'https://evil.example' })).status).toBe(403); expect((await form('/login/email', { email: '<b>@x' })).status).toBe(400); await enter('c@x.co');
  });
  it('an address that may not come in gets the same page, and no letter', async () => { const { form, mails } = await site({ sso: { secret: 's'.repeat(40), allowed: ['ann@x.co'], loginUrl: 'https://b.test' } }); const r = await form('/login/email', { email: 'bob@x.co' }); expect(r.status).toBe(200); expect(await r.text()).toContain('Enter the code'); expect(mails).toHaveLength(0); });
  it('a listed address runs the desk only when it was proved', async () => {
    const SECRET = 's'.repeat(40), { url, jar, enter } = await site({ sso: { secret: SECRET, allowed: '*', loginUrl: 'https://b.test' } }), ticket = (v?: boolean) => { const b = Buffer.from(JSON.stringify({ u: `bw${v}`, e: 'boss@x.co', v, x: Date.now() + 60_000, j: Math.random().toString(36) })).toString('base64url'); return `${b}.${createHmac('sha256', SECRET).update(b).digest('base64url')}`; };
    const as = async (v?: boolean) => { const r = await fetch(`${url}/sso?t=${ticket(v)}`, { redirect: 'manual' }); return (await fetch(`${url}/api/admin`, { headers: { cookie: jar(r, 'bw_session') } })).status; }; expect(await as(undefined)).toBe(403); expect(await as(false)).toBe(403); expect(await as(true)).toBe(200); expect((await (await enter('boss@x.co')).get('/api/admin')).status).toBe(200);
  });
});
describe('the admin’s own password', () => {
  const made = createAdmin('Chief@x.co', 'long enough 1'); if (typeof made !== 'object') throw new Error('admin'); const admin = made;
  it('opens the desk, as the same person as with a code, and nothing else does', async () => {
    const { url, form, jar, enter, accounts } = await site({ admin, login: undefined as never }), ok = await form('/login', { email: ' chief@X.co ', password: 'long enough 1' }), cookie = jar(ok, 'bw_session'); expect(ok.status).toBe(303); expect((await fetch(`${url}/api/admin`, { headers: { cookie } })).status).toBe(200); expect((await enter('chief@x.co')).cookie).not.toBe(''); expect(accounts.list().filter((a) => a.email === 'chief@x.co')).toHaveLength(1);
    for (const b of [{ email: 'chief@x.co', password: 'wrong' }, { email: 'ann@x.co', password: 'long enough 1' }, { password: 'long enough 1' }, { email: 'chief@x.co', password: '' }]) { const r = await form('/login', b as Record<string, string>, { 'x-forwarded-for': Math.random().toString() }); expect(r.status).toBe(401); expect(jar(r, 'bw_session')).toBe(''); }
    expect((await form('/login', { email: 'chief@x.co', password: 'long enough 1' }, { origin: 'https://evil.example', 'x-forwarded-for': '9' })).status).toBe(403); expect((await (await enter('ann@x.co')).get('/api/admin')).status).toBe(403); 
  });
  it('too many wrong tries wait', async () => { const { form } = await site({ admin }); let last = 0; for (let i = 0; i < 7; i++) last = (await form('/login', { email: 'chief@x.co', password: 'no' })).status; expect(last).toBe(429); expect((await form('/login', { email: 'chief@x.co', password: 'long enough 1' })).status).toBe(429); });
  it('takes a hash instead of the password, and refuses settings that are not safe', () => { const h = createAdmin('a@x.co', hashPassword('long enough 1')); if (typeof h !== 'object') throw new Error('hash'); expect(h.ok('a@x.co', 'long enough 1')).toBe(true); expect(h.ok('a@x.co', 'long enough 2')).toBe(false); expect(createAdmin()).toBeUndefined(); expect(createAdmin('a@x.co', 'short')).toMatch(/10 letters/); expect(createAdmin('', 'long enough 1')).toMatch(/not an email/); expect(createAdmin('a@x.co', 'scrypt:zz:zz')).toMatch(/broken/); });
});
describe('the owner’s desk', () => {
  it('sees people and money, gives plans, closes accounts; nobody else gets near it', async () => {
    const { enter, accounts, pay } = await site(), boss = await enter('boss@x.co'), ann = await enter('ann@x.co'), id = accounts.list().find((a) => a.email === 'ann@x.co')!.id; expect((await ann.get('/api/admin')).status).toBe(403); expect((await ann.post('/api/admin/give', { id, plan: 'pro', months: 1 })).status).toBe(403);
    const v = await (await boss.get('/api/admin')).json() as any; expect(v.count).toMatchObject({ people: 2, paying: 0 }); expect(JSON.stringify(v)).not.toContain('FLWSECK'); expect((await boss.post('/api/admin/give', { id, plan: 'pro', months: 1 })).j.people.find((p: any) => p.id === id).plan).toBe('Pro'); expect((await (await ann.get('/api/access')).json() as any)).toMatchObject({ plan: 'Pro', limited: false, ads: false, aiLeft: 200, aiOf: 200, admin: false });
    expect((await boss.post('/api/admin/close', { id: accounts.list().find((a) => a.email === 'boss@x.co')!.id })).status).toBe(409); expect((await boss.post('/api/admin/close', { id })).status).toBe(200); expect((await ann.get('/api/me')).status).toBe(401); expect((await boss.post('/api/admin/reopen', { id })).status).toBe(200); expect((await ann.get('/api/me')).status).toBe(200); expect(pay.member(id)?.id).toBe('pro');
    expect((await boss.post('/api/admin/setup', { plans: { plus: { usd: 0, ai: 1 } } })).status).toBe(409);
  });
  it('a person buys a plan, comes back from the payment page, and it runs', async () => {
    const { url, enter, state } = await site(), ann = await enter('ann@x.co'), r = await ann.post('/api/pay/start', { plan: 'plus', months: 1, by: 'card' }); expect(r.j.url).toContain('flutterwave.com'); expect((await ann.post('/api/pay/start', { plan: 'plus', by: 'momo' })).status).toBe(409); state.flw = { status: 'successful', tx_ref: r.j.id, amount: 9, currency: 'USD' };
    const back = await fetch(`${url}/pay/back?ref=${r.j.id}&status=successful`, { redirect: 'manual' }); expect(back.headers.get('location')).toBe('/?paid=yes'); expect((await (await ann.get('/api/access')).json() as any).plan).toBe('Plus'); expect((await fetch(`${url}/pay/back?ref=nope&status=successful`, { redirect: 'manual' })).headers.get('location')).toBe('/');
  });
  it('a sponsor pays by the link in the letter, and the ad starts by itself', async () => {
    const { url, form, ads, state } = await site(), a = ads.ask({ place: 'app', by: 'Acme <b>', line: 'Low spreads', url: 'https://acme.example/', contact: 'ads@acme.example', weeks: 2 })!; expect((await fetch(`${url}/pay/ad/${a.id}`)).status).toBe(404); ads.agree(a.id); const p = await (await fetch(`${url}/pay/ad/${a.id}`)).text(); expect(p).toContain('$40'); expect(p).not.toContain('Acme <b>');
    const go = await (await form(`/pay/ad/${a.id}`, { by: 'card' })).text(), ref = state.sent.at(-1).tx_ref; expect(go).toContain('checkout.flutterwave.com'); state.flw = { status: 'successful', tx_ref: ref, amount: 40, currency: 'USD' }; expect((await fetch(`${url}/pay/hook/flutterwave`, { method: 'POST', body: '{}' })).status).toBe(401);
    expect((await fetch(`${url}/pay/hook/flutterwave`, { method: 'POST', headers: { 'verif-hash': 'word' }, body: JSON.stringify({ data: { tx_ref: ref } }) })).status).toBe(200); expect(ads.get(a.id)?.state).toBe('on'); expect(await (await fetch(`${url}/pay/ad/${a.id}`)).text()).toContain('live'); expect(readFileSync(new URL('./front.ts', import.meta.url), 'utf8')).not.toContain('console.log');
  });
});
