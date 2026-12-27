import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { createBroker } from './broker.js';
import { ANSWER_MS, TAKE_MS } from './orders.js';

const T = Date.UTC(2026, 5, 10, 12), MARK = 'a'.repeat(24), limits = { risk: 2, day: 5, open: 5 };
const quote = { name: 'XAUUSDm', bid: 4030, ask: 4030.3, digits: 2, tick: 0.01, worth: 1, step: 0.01, least: 0.01, most: 50, gap: 0.2 };
const trade = { id: '9', symbol: 'XAUUSDm', side: 'long', lots: 0.1, entry: 4021, price: 4030, sl: 4010, tp: 0, profit: 90, time: T };
const body = (o: Record<string, unknown> = {}, demo = true) => ({ account: { broker: 'Example', server: 'S', login: '234', demo, currency: 'USD', leverage: 500, balance: 10_000, equity: 10_000, margin: 0, free: 10_000 }, open: [], names: ['XAUUSDm'], mark: MARK, trade: true, why: '', limits, quote, ...o });
const setup = (demo = true, more: Record<string, unknown> = {}) => {
  let t = T; const file = join(mkdtempSync(join(tmpdir(), 'ord-')), 'broker.json'), told: string[] = [], b = createBroker({ file, calls: () => [], now: () => t, onOrder: (u, x) => told.push(`${u} ${x.state}`) }), key = b.connect('ann');
  const sync = (o: Record<string, unknown> = {}) => b.sync(key, body({ ...more, ...o }, demo))!; sync(); const account = b.view('ann').accounts[0]!.id;
  const buy = (o: Record<string, unknown> = {}, real = true) => b.order('ann', account, { do: 'open', name: 'XAUUSDm', long: true, lots: 0.1, sl: 4020, tp: 4050, price: 4030.3, ...o }, real);
  return { b, key, sync, account, buy, told, file, tick: (ms: number) => { t += ms; } };
};
const last = (s: ReturnType<typeof setup>) => s.b.view('ann').orders![0]!;

describe('orders to a person’s own MetaTrader', () => {
  it('a confirmed order goes out once, with everything the add-on needs, and the answer ends it', () => {
    const s = setup(), x = s.buy(); if (typeof x === 'string') throw new Error(x); expect(x).toMatchObject({ state: 'waiting', risk: 103, real: false });
    const line = s.sync().split('\n').find((l) => l.startsWith('O|'))!; expect(line).toBe(`O|${x.id}|${MARK}|open|XAUUSDm|B|0.1|4030.3|1.03|4020|4050|0`); expect(s.sync()).not.toContain('O|'); expect(last(s).state).toBe('sent');
    s.sync({ did: [{ id: x.id, ok: true, sure: true, price: 4030.4, lots: 0.1, text: 'Bought 0.10 XAUUSDm at 4030.40' }] }); expect(last(s)).toMatchObject({ state: 'done', filled: 4030.4 }); s.sync({ did: [{ id: x.id, ok: false, sure: true, price: 0, lots: 0, text: 'x' }] }); expect(last(s).state).toBe('done'); expect(s.told).toEqual(['ann done']);
  });
  it('refuses what is not safe, in plain words', () => {
    const s = setup(); expect(s.buy({ sl: null })).toMatch(/stop first/); expect(s.buy({ sl: 4035 })).toMatch(/below the price/); expect(s.buy({ sl: 4029.9 })).toMatch(/not too close/); expect(s.buy({ long: false })).toMatch(/above the price/); expect(s.buy({ tp: 4000 })).toMatch(/target must be above/);
    expect(s.buy({ lots: 0.3 })).toMatch(/risks 3\.1%.*limit is 2%/); expect(s.buy({ lots: 0.105 })).toMatch(/steps of 0\.01/); expect(s.buy({ lots: 99 })).toMatch(/sizes from/); expect(s.buy({ price: 4025 })).toMatch(/price moved/); expect(s.buy({ name: 'EURUSD' })).toMatch(/No fresh price/); expect(s.buy({ lots: NaN })).toMatch(/size first/); expect(s.b.view('ann').orders).toEqual([]);
    s.tick(7000); expect(s.buy()).toMatch(/No fresh price/); s.tick(60_000); expect(s.buy()).toMatch(/not running/);
    expect(setup(true, { trade: false, why: 'Turn on Algo Trading in MetaTrader.' }).buy()).toBe('Turn on Algo Trading in MetaTrader.'); expect(setup(true, { mark: 'x' }).buy()).toMatch(/off/); expect(setup(true, { open: Array.from({ length: 5 }, (_, i) => ({ ...trade, id: String(i + 1) })) }).buy()).toMatch(/limit is 5/);
  });
  it('real money needs the site to allow it and the person to accept the risk', () => {
    const s = setup(false); expect(s.buy({}, false)).toMatch(/Real accounts are not open/); expect(s.buy()).toMatch(/accept the risk/); s.b.agree('ann'); expect(s.buy()).toMatchObject({ real: true, state: 'waiting' }); expect(s.b.view('ann').agreed).toBe(true);
  });
  it('an order nobody took is dropped, and one without an answer is said to be unknown; neither is sent again', () => {
    const s = setup(); s.buy(); expect(s.buy()).toMatch(/still on its way/); s.tick(TAKE_MS + 1); expect(s.sync()).not.toContain('O|'); expect(last(s).state).toBe('late');
    const x = s.buy(); s.sync(); s.tick(ANSWER_MS + 1); expect(last(s).state).toBe('unknown'); expect(s.sync()).not.toContain('O|'); s.sync({ did: [{ id: (x as { id: string }).id, ok: true, sure: true, price: 4031, lots: 0.1, text: 'Bought' }] }); expect(last(s).state).toBe('done');
  });
  it('goes only to the account it was made for', () => { const s = setup(); s.buy(); expect(s.b.sync(s.key, body({ mark: 'b'.repeat(24) }))).not.toContain('O|'); expect(s.b.sync(s.key, body({ trade: false }))).not.toContain('O|'); expect(s.sync()).toContain('O|'); expect(s.b.order('bob', s.account, { do: 'close', ticket: '9' }, true)).toMatch(/not connected/); });
  it('a restart never repeats an order', () => { const s = setup(); s.buy(); s.sync(); const again = createBroker({ file: s.file, calls: () => [], now: () => T + 1000 }); expect(again.view('ann').orders![0]!.state).toBe('unknown'); expect(again.sync(s.key, body())).not.toContain('O|'); });
  it('closes and moves open trades, and keeps a stop on them', () => {
    const s = setup(true, { open: [trade] }), go = (o: Record<string, unknown>) => s.b.order('ann', s.account, { do: 'change', ticket: '9', ...o } as never, true); expect(go({ sl: 0 })).toMatch(/Keep a stop/); expect(go({ sl: 4035 })).toMatch(/below the price/); expect(go({ sl: 4025, tp: 4020 })).toMatch(/above the price/); expect(go({ ticket: '8', sl: 4000 })).toMatch(/no longer open/);
    go({ sl: 4025, tp: 4060 }); expect(s.sync()).toContain('|change|XAUUSDm|B|0.1|4030|0|4025|4060|9'); s.tick(ANSWER_MS + 1); s.sync(); expect(s.b.order('ann', s.account, { do: 'close', ticket: '9' }, true)).toMatchObject({ do: 'close', lots: 0.1 }); expect(s.sync()).toContain('|close|');
  });
  it('asks for a price only while a ticket is open', () => { const s = setup(); expect(s.b.watch('ann', s.account, 'XAUUSD').quote).toBeNull(); expect(s.sync()).toContain('Q|XAUUSDm\n'); expect(s.b.watch('ann', s.account, 'XAUUSD').quote).toMatchObject({ bid: 4030 }); s.tick(13_000); expect(s.sync()).not.toContain('Q|'); });
  it('keeps no account number and no mark where the page can see it', () => { const s = setup(); s.buy(); expect(JSON.stringify(s.b.view('ann').accounts)).not.toContain(MARK); expect(readFileSync(s.file, 'utf8')).not.toContain(s.key); });
});

describe('the order route', () => {
  const up: Server[] = []; afterEach(() => { up.splice(0).forEach((x) => x.close()); });
  const boot = async (realMoney?: 'off' | 'owner' | 'all') => {
    const s = setup(false), broker = { ...s.b, view: () => s.b.view('ann'), order: (_: string, ...r: any[]) => (s.b.order as any)('ann', ...r), agree: () => s.b.agree('ann') }; s.b.agree('ann');
    const app = createApp({ webRoot: tmpdir(), broker, login: { user: 't', password: 'pw' }, ...(realMoney ? { realMoney } : {}) }), srv = createServer((q, r) => void app(q, r)); up.push(srv); await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/broker/order`, send = (b: object, h: Record<string, string> = {}) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Basic ${Buffer.from('t:pw').toString('base64')}`, 'x-requested-with': 'bwenge', ...h }, body: JSON.stringify({ account: s.account, do: 'open', confirm: true, name: 'XAUUSDm', long: true, lots: 0.1, sl: 4020, tp: 4050, price: 4030.3, ...b }) }); return { s, send };
  };
  it('needs a sign-in, the app’s own header and a confirmation', async () => { const { send } = await boot(); expect((await send({}, { authorization: '' })).status).toBe(401); expect((await send({}, { 'x-requested-with': '' })).status).toBe(403); expect((await send({ confirm: 'yes' })).status).toBe(400); expect((await send({ do: 'withdraw' })).status).toBe(400); expect((await send({})).status).toBe(200); });
  it('real money can be shut for everyone', async () => { const { send } = await boot('off'), r = await send({}); expect(r.status).toBe(409); expect((await r.json() as { error: string }).error).toMatch(/Real accounts are not open/); });
});
