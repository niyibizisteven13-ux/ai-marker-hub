import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAccess } from './access.js';
import { createAccounts } from './accounts.js';
import { createAdmin } from './admin.js';
import { createAds } from './ads.js';
import { createApp, type AppOptions } from './app.js';
import { createControl } from './control.js';
import { createDesk } from './desk.js';
import { createPay, type Order } from './pay.js';

const dir = () => mkdtempSync(join(tmpdir(), 'control-')), servers: Server[] = []; afterEach(() => { servers.splice(0).forEach((s) => s.close()); });
const T = Date.parse('2026-12-27T10:00:00Z'), DAY = 86_400_000;
const parts = () => { let t = T; const d = dir(), now = () => t, control = createControl({ file: join(d, 'control.json'), now }), accounts = createAccounts({ file: join(d, 'a.json'), now }), pay = createPay({ file: join(d, 'pay.json'), base: 'https://fx.test', now }), ads = createAds({ file: join(d, 'ads.json'), now }), access = createAccess({ file: join(d, 'access.json'), member: pay.member, free: control.free, upgradeUrl: '', now }); return { d, now, control, accounts, pay, ads, access, pass: (ms: number) => { t += ms; } }; };
/** One plan, paid by hand and confirmed. */
const sell = async (p: ReturnType<typeof parts>, user: string, email: string) => { p.pay.setup({ plans: {}, rwf: '', hand: 'MoMo 0780 000 000' }); const r = await p.pay.buy({ user, email }, 'plus', 1, 'hand') as { order: Order }; p.pay.sent(r.order.id, user, 'sent'); return r.order; };

describe('the switches', () => {
  it('are kept over a restart, and only real ones exist', () => {
    const p = parts(); expect(p.control.on('ai')).toBe(true); expect(p.control.act('switch', { name: 'ai', on: false })).toEqual({ done: 'Switched off AI answers' }); expect(p.control.act('switch', { name: 'nope', on: false })).toHaveProperty('error'); expect(p.control.act('switch', { name: 'ai' })).toHaveProperty('error');
    expect(createControl({ file: join(p.d, 'control.json') }).on('ai')).toBe(false);
  });
  it('a notice goes away by itself', () => { const p = parts(); p.control.act('notice', { text: '  Markets are closed\n today ', hours: 24 }); expect(p.control.notice()).toBe('Markets are closed today'); p.pass(DAY + 1); expect(p.control.notice()).toBeNull(); expect(p.control.view().notice).toBeNull(); });
  it('free uses follow the setting', () => {
    const p = parts(), u = p.accounts.enter('ann@x.co', 'email').account.id; expect(p.access.view(u)).toMatchObject({ aiLeft: 1, signalsLeft: 1 }); expect(p.control.act('free', { ai: 3, signals: 0 })).toHaveProperty('done'); expect(p.access.view(u)).toMatchObject({ aiLeft: 3, signalsLeft: 0 }); expect(p.access.openSignal(u, 's1')).toBe(false);
    for (let i = 0; i < 3; i++) p.access.holdAi(u)!(true); expect(p.access.holdAi(u)).toBeNull(); expect(p.control.act('free', { ai: -1, signals: 1 })).toHaveProperty('error'); expect(p.control.act('free', { ai: 1.5, signals: 1 })).toHaveProperty('error');
  });
});

describe('money', () => {
  it('a monthly cost counts each month until it ends, and past months keep it', () => {
    const p = parts(); p.control.act('cost', { name: 'Server', usd: 12, monthly: true }); p.control.act('cost', { name: 'Logo', usd: 30 }); expect(p.control.spent('2026-12')).toBe(42); expect(p.control.spent('2026-11')).toBe(0); p.pass(10 * DAY); expect(p.control.spent('2027-01')).toBe(12);
    const [id] = p.control.view().costs.filter((c) => c.monthly).map((c) => c.id); expect(p.control.act('uncost', { id })).toEqual({ done: 'Ended the cost Server' }); expect(p.control.spent('2027-01')).toBe(0); expect(p.control.spent('2026-12')).toBe(42); expect(p.control.act('cost', { name: 'x', usd: 0 })).toHaveProperty('error');
  });
  it('money given back leaves the books and takes the month off the plan', async () => {
    const p = parts(), u = p.accounts.enter('ann@x.co', 'email').account.id, x = await sell(p, u, 'ann@x.co'), desk = createDesk({ ...p, health: () => [] }, p.now); expect(desk.act('refund', { id: x.id })).toHaveProperty('error'); expect(desk.act('confirm', { id: x.id })).toEqual({ done: 'Confirmed $9 from ann@x.co' }); expect(p.pay.member(u)?.name).toBe('Plus');
    p.control.act('cost', { name: 'Server', usd: 4 }); expect(desk.view().months.at(-1)).toMatchObject({ usd: 9, out: 4 }); expect(desk.view()).toMatchObject({ by: { hand: 9 }, all: 9 }); expect(desk.view().people[0]!.spent).toBe(9);
    expect(desk.act('refund', { id: x.id })).toEqual({ done: 'Gave back $9 to ann@x.co' }); expect(p.pay.member(u)).toBeNull(); expect(desk.view().months.at(-1)!.usd).toBe(0); expect(desk.view().all).toBe(0); expect(desk.view().paid[0]!.state).toBe('back'); for (const again of ['refund', 'confirm', 'void']) expect(desk.act(again, { id: x.id })).toHaveProperty('error'); expect(p.pay.sent(x.id, u, 'x')).toBeNull();
    const csv = desk.csv(); expect(csv).toContain('Given back'); expect(csv.trim().split('\r\n').slice(1).reduce((n, l) => n + Number(l.split(',').at(-1)), 0)).toBe(-4);
  });
  it('the money file never carries a formula', async () => { const p = parts(); p.control.act('cost', { name: '=HYPERLINK("x","y")', usd: 5 }); expect(createDesk({ ...p, health: () => [] }, p.now).csv()).toContain(`"'=HYPERLINK(""x"",""y"")"`); });
  it('a way to pay can be shut and opened', () => { const p = parts(); p.pay.setup({ plans: {}, rwf: '', hand: 'Bank 1' }); expect(p.pay.ways()).toEqual(['hand']); expect(p.pay.way('hand', false)).toBeNull(); expect(p.pay.ways()).toEqual([]); expect(createPay({ file: join(p.d, 'pay.json'), base: 'x' }).ways()).toEqual([]); p.pay.way('hand', true); expect(p.pay.ways()).toEqual(['hand']); expect(p.pay.way('gold', false)).toBeTruthy(); });
  it('an ad can be paused, changed and paid back', () => {
    const { ads } = parts(), id = ads.add({ place: 'app', by: 'Acme', line: 'Gold spreads', url: 'https://acme.example/', until: null })!; expect(ads.next()?.by).toBe('Acme'); expect(ads.hold(id, true)).toBeNull(); expect(ads.next()).toBeNull(); ads.hold(id, false); expect(ads.edit(id, { place: 'app', by: 'Acme', line: 'New words', url: 'https://acme.example/', until: null })).toBeNull(); expect(ads.next()?.line).toBe('New words');
    ads.refund(id, 40, 'Acme'); expect(ads.next()).toBeNull(); expect(ads.desk().earned.all).toBe(-40);
    const p = parts(), x = { place: 'app' as const, by: 'Old', line: 'Some words', url: 'https://old.example/' }, old = p.ads.add({ ...x, until: T + DAY })!; p.pass(2 * DAY); p.ads.edit(old, { ...x, until: null }); expect(p.ads.next()).toBeNull(); p.ads.edit(old, { ...x, until: T + 9 * DAY }); expect(p.ads.next()?.by).toBe('Old');
  });
});

describe('what the admin switches off stops for everybody else', () => {
  const PW = 'a long enough one', site = async (over: Partial<AppOptions> = {}) => {
    const p = parts(), root = join(p.d, 'web'); mkdirSync(root); writeFileSync(join(root, 'index.html'), '<p>app</p>'); const codes: string[] = [], admin = createAdmin('chief@x.co', PW); if (typeof admin !== 'object') throw new Error('admin');
    const s = createServer(createApp({ webRoot: root, admin, control: p.control, accounts: p.accounts, access: p.access, ads: p.ads, pay: p.pay, now: p.now, sendCode: async (_e, c) => { codes.push(c); return true; }, ai: { model: 'm', chat: async () => ({ answer: 'Hello', steps: [] }) } as any, broker: { order: () => ({ id: 'o1' }), view: () => ({}) } as any, backtest: {} as any, ...over })); servers.push(s); await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
    const url = `http://127.0.0.1:${(s.address() as AddressInfo).port}`, form = (path: string, body: Record<string, string>, cookie = '') => fetch(url + path, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie }, body: new URLSearchParams(body) }), jar = (r: Response, name: string) => r.headers.getSetCookie().map((c) => c.split(';')[0]!).find((c) => c.startsWith(`${name}=`) && c.length > name.length + 1) ?? '';
    const as = (cookie: string) => ({ get: async (path: string, accept = '*/*') => fetch(url + path, { redirect: 'manual', headers: { cookie, accept } }), post: async (path: string, body: object) => { const r = await fetch(url + path, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-requested-with': 'bwenge' }, body: JSON.stringify(body) }); return { status: r.status, j: await r.json() as any }; } });
    const join1 = async (email: string) => { const note = jar(await form('/login/email', { email }), 'fx_sign'); return form('/login/code', { code: codes.at(-1)! }, note); }, chief = await form('/login', { email: 'chief@x.co', password: PW });
    return { ...p, url, join1, jar, as, to: chief.headers.get('location'), chief: as(jar(chief, 'bw_session')) };
  };
  it('how the bot thinks and learns stays on the server: only the owner sees it, and the version can be checked', async () => {
    const s = await site({ version: 'abc123', bot: { status: () => ({ verdict: 'v', account: { open: [] }, models: { a: 1 }, learning: {}, trend: {}, ifa: {} }) } as any }), ann = s.as(s.jar(await s.join1('ann@x.co'), 'bw_session'));
    const seen = await (await ann.get('/api/bot')).json() as object; for (const k of ['models', 'learning', 'trend', 'ifa']) expect(seen).not.toHaveProperty(k); expect(seen).toMatchObject({ verdict: 'v', canControl: false }); expect(await (await s.chief.get('/api/bot')).json()).toMatchObject({ canControl: true, models: { a: 1 }, trend: {} }); expect(await (await fetch(`${s.url}/healthz`)).json()).toEqual({ ok: true, version: 'abc123', lite: null });
  });
  it('the models page is for the owner only', async () => {
    const asked: string[] = [], s = await site({ models: { view: () => ({ brains: [] }), check: async (w: string) => { asked.push(w); } } as any }), ann = s.as(s.jar(await s.join1('ann@x.co'), 'bw_session'));
    expect((await ann.get('/api/admin/models')).status).toBe(403); expect((await ann.post('/api/admin/models/check', { which: 'main' })).status).toBe(403); expect(asked).toEqual([]);
    expect(await (await s.chief.get('/api/admin/models')).json()).toEqual({ brains: [] }); expect((await s.chief.post('/api/admin/models/check', { which: 'main' })).status).toBe(200); await s.chief.post('/api/admin/models/check', {}); expect(asked).toEqual(['main', 'lite']);
  });
  it('the admin password opens the desk, and what they do is written down', async () => {
    const s = await site(), ann = s.as(s.jar(await s.join1('ann@x.co'), 'bw_session')); expect(s.to).toBe('/admin'); expect((await ann.get('/api/admin')).status).toBe(403); expect((await ann.get('/api/admin/money.csv')).status).toBe(403); expect((await ann.post('/api/admin/switch', { name: 'site', on: false })).status).toBe(403); expect((await ann.post('/api/ads/hold', { id: 'x', held: true })).status).toBe(403); expect(s.control.on('site')).toBe(true);
    const r = await s.chief.post('/api/admin/switch', { name: 'ads', on: false }); expect(r.j.control.switches.ads).toBe(false); expect(r.j.control.log[0]).toMatchObject({ who: 'chief@x.co', what: 'Switched off ads' }); expect((await s.chief.post('/api/admin/nothing', {})).status).toBe(409); const csv = await s.chief.get('/api/admin/money.csv'); expect(csv.headers.get('content-type')).toContain('text/csv');
    expect((await (await s.chief.get('/api/admin?q=ann')).json() as any).people.map((p: any) => p.email)).toEqual(['ann@x.co']);
  });
  it('a closed site keeps everybody out but the admin', async () => {
    const s = await site(), ann = s.as(s.jar(await s.join1('ann@x.co'), 'bw_session')); expect(await (await ann.get('/', 'text/html')).text()).toContain('app'); await s.chief.post('/api/admin/switch', { name: 'site', on: false }); await s.chief.post('/api/admin/notice', { text: 'Back at <8>', hours: 0 });
    const page = await ann.get('/', 'text/html'); expect(page.status).toBe(503); expect(await page.text()).toContain('Back at &lt;8&gt;'); expect((await ann.get('/api/me')).status).toBe(503); expect((await ann.post('/api/ai/chat', { question: 'hi' })).status).toBe(503); expect((await s.chief.get('/api/me')).status).toBe(200); expect((await fetch(`${s.url}/healthz`)).status).toBe(200);
    await s.chief.post('/api/admin/switch', { name: 'site', on: true }); expect((await ann.get('/api/me')).status).toBe(200);
  });
  it('with new accounts closed, people who were here before still come in', async () => {
    const s = await site(); await s.join1('ann@x.co'); s.pass(120_000); await s.chief.post('/api/admin/switch', { name: 'join', on: false }); const no = await s.join1('new@x.co'); expect(no.status).toBe(403); expect(await no.text()).toContain('New accounts are closed'); expect(s.accounts.knows('new@x.co')).toBe(false); expect(s.accounts.knows('')).toBe(false); expect((await s.join1('ann@x.co')).status).toBe(303);
  });
  it('AI, ads, orders and backtests stop for people, never for the admin, and an open trade can still be closed', async () => {
    const s = await site(), ann = s.as(s.jar(await s.join1('ann@x.co'), 'bw_session')); s.ads.add({ place: 'app', by: 'Acme', line: 'Gold spreads', url: 'https://acme.example/', until: null }); const order = (did: string) => ann.post('/api/broker/order', { do: did, confirm: true, account: '1' }), ad = async () => (await (await ann.get('/api/ads')).json() as any).ad;
    expect(await ad()).toBeTruthy(); expect((await order('open')).status).toBe(200); for (const name of ['ai', 'ads', 'orders', 'tests']) await s.chief.post('/api/admin/switch', { name, on: false });
    expect(await ad()).toBeNull(); expect(await (await ann.get('/api/access')).json()).toMatchObject({ ads: false, aiReady: false }); expect((await ann.post('/api/ai/chat', { question: 'hello there' })).status).toBe(503); expect((await order('open')).status).toBe(503); expect((await order('close')).status).toBe(200); expect((await ann.post('/api/backtest', {})).status).toBe(503);
    expect((await s.chief.post('/api/broker/order', { do: 'open', confirm: true, account: '1' })).status).toBe(200); expect((await s.chief.post('/api/ai/chat', { question: 'hello there' })).status).toBe(200); expect((await s.chief.post('/api/backtest', {})).status).not.toBe(503);
  });
});
