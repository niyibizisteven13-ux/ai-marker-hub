import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { brokerStats, createBroker, type BrokerCall } from './broker.js';

const T = Date.UTC(2026, 5, 10, 12), CALL: BrokerCall = { id: 'g1', symbol: 'XAUUSD', name: 'Gold', long: true, entry: 4030, stop: 4020, target: 4050, ref: 4031 };
const account = { broker: 'Example <b>Markets</b>', server: 'Example-Live', login: '987', demo: false, currency: 'USD', leverage: 500, balance: 1000, equity: 1010.5, margin: 20, free: 990.5 };
const done = [{ id: '1', symbol: 'XAUUSDm', side: 'long', lots: 0.02, net: 12.5, time: T - 3_600_000 }, { id: '2', symbol: 'GBPJPYm', side: 'short', lots: 0.1, net: -4, time: T - 2 * 86_400_000 }];
const open = [{ id: '9', symbol: 'XAUUSDm', side: 'long', lots: 0.02, entry: 4021.5, price: 4035.4, sl: 0, tp: 4060, profit: 27.2, time: T }];
const make = (o: { calls?: BrokerCall[]; at?: () => number } = {}) => { const file = join(mkdtempSync(join(tmpdir(), 'mt-')), 'broker.json'); return { file, b: createBroker({ file, calls: () => o.calls ?? [CALL], now: o.at ?? (() => T) }) }; };

describe('the MetaTrader link', () => {
  it('shows the account and answers with the signals of the markets that broker has, under its own names', () => {
    const { b } = make(), key = b.connect('ann'); expect(b.view('ann')).toMatchObject({ linked: true, accounts: [] });
    expect(b.sync(key, { account, open, done, names: ['EURUSDm', 'XAUUSDm'] })).toBe('OK|2\nC|g1|XAUUSDm|B|4030|4020|4050|4031|Gold\n'); expect(b.sync(key, { account, open, names: ['EURUSDm'] })).toBe('OK|2\n');
    const a = b.view('ann').accounts[0]!; expect(a).toMatchObject({ broker: 'Example bMarkets/b', demo: false, balance: 1000, live: true, today: 12.5, open: [{ symbol: 'XAUUSD', sl: null, tp: 4060, time: T }] }); expect(a.stats).toMatchObject({ trades: 2, wins: 1, net: 8.5, reliable: false });
    expect(b.view('bob')).toEqual({ linked: false, since: null, accounts: [] });
  });
  it('keeps no key, only its hash, and survives a restart', () => {
    const { b, file } = make(), key = b.connect('ann'); b.sync(key, { account, done }); expect(readFileSync(file, 'utf8')).not.toContain(key);
    const again = createBroker({ file, calls: () => [], now: () => T + 60_000 }); expect(again.view('ann').accounts[0]).toMatchObject({ live: false, stats: { trades: 2 } }); expect(again.sync(key, { account })).toBe('OK|2\n');
  });
  it('a new key ends the old one, and disconnecting forgets the account', () => {
    const { b } = make(), k1 = b.connect('ann'), k2 = b.connect('ann'); expect(b.sync(k1, { account })).toBeNull(); expect(b.sync(k2, { account })).toContain('OK'); b.disconnect('ann'); expect(b.sync(k2, { account })).toBeNull(); expect(b.view('ann').linked).toBe(false);
  });
  it('odd names of people are only names', () => { const { b } = make(); for (const u of ['__proto__', 'constructor']) { expect(b.view(u).linked).toBe(false); const k = b.connect(u); expect(b.sync(k, { account })).toContain('OK'); expect(b.view(u).accounts).toHaveLength(1); } });
  it('drops what makes no sense instead of storing it', () => {
    const { b } = make(), k = b.connect('ann'); expect(b.sync(k, null)).toMatch(/^ERR/); expect(b.sync(k, { account: { ...account, balance: 'NaN' } })).toMatch(/^ERR/);
    b.sync(k, { account, open: [null, { ...open[0], id: 'x' }, { ...open[0], entry: 0 }], done: [{ ...done[0], net: 1e99 }, { ...done[0], time: 5 }, 'x'], names: ['A|B', 'XAUUSD\nC|x', 7] }); expect(b.view('ann').accounts[0]).toMatchObject({ open: [], stats: { trades: 0 } });
  });
  it('sending the same trades twice counts them once', () => { const { b } = make(), k = b.connect('ann'); b.sync(k, { account, done }); b.sync(k, { account, done }); expect(b.view('ann').accounts[0]!.stats.trades).toBe(2); });
  it('results: the worst drop is from the top', () => { const s = brokerStats([10, -4, -8, 20].map((net, i) => ({ id: `${i}`, name: 'XAUUSD', symbol: 'XAUUSD', side: 'long' as const, lots: 1, net, time: i }))); expect(s).toMatchObject({ net: 18, worstDrop: 12, profitFactor: 2.5, avgWin: 15, avgLoss: 6, curve: [0, 10, 6, -2, 18] }); });
});

describe('its routes', () => {
  const servers: Server[] = []; afterEach(() => { servers.splice(0).forEach((s) => s.close()); });
  const boot = async (o = {}) => { const { b } = make(), app = createApp({ webRoot: tmpdir(), broker: b, login: { user: 'o', password: 'pw-pw-pw', secret: 's'.repeat(32) }, ...o } as never), s = createServer((q, r) => void app(q, r)); await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok)); servers.push(s); return `http://127.0.0.1:${(s.address() as AddressInfo).port}`; };
  const me = { Authorization: `Basic ${Buffer.from('o:pw-pw-pw').toString('base64')}` }, own = { ...me, 'X-Requested-With': 'bwenge' };
  it('the page needs a login, the add-on needs its key', async () => {
    const u = await boot(), send = (k: string) => fetch(`${u}/api/broker/sync`, { method: 'POST', headers: { Authorization: `Bearer ${k}` }, body: JSON.stringify({ account, names: ['GOLD'] }) });
    expect((await fetch(`${u}/api/broker`)).status).toBe(401); expect((await fetch(`${u}/api/broker/connect`, { method: 'POST', headers: { 'X-Requested-With': 'bwenge' } })).status).toBe(401); expect((await fetch(`${u}/api/broker/connect`, { method: 'POST', headers: me })).status).toBe(403);
    expect((await send(`fdx_${'0'.repeat(48)}`)).status).toBe(401); const { key } = await (await fetch(`${u}/api/broker/connect`, { method: 'POST', headers: own })).json() as { key: string };
    const r = await send(key); expect(r.status).toBe(200); expect(await r.text()).toContain('C|g1|GOLD|B|'); expect(await (await fetch(`${u}/api/broker`, { headers: me })).json()).toMatchObject({ linked: true, accounts: [{ balance: 1000 }] });
    expect((await fetch(`${u}/api/paper`, { headers: { Authorization: `Bearer ${key}` } })).status).toBe(401); // the key opens nothing else
    await fetch(`${u}/api/broker/disconnect`, { method: 'POST', headers: own }); expect((await send(key)).status).toBe(401);
  });
  it('guessing keys is stopped', async () => { const u = await boot({ ratePerMinute: 5 }); let last = 0; for (let i = 0; i < 20; i++) last = (await fetch(`${u}/api/broker/sync`, { method: 'POST', headers: { Authorization: `Bearer fdx_${String(i).padStart(48, '0')}` }, body: '{}' })).status; expect(last).toBe(429); });
});
