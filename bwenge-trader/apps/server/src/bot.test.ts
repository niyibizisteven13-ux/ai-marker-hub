import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Candle, Signal } from '@bwenge/engine';
import { DEFAULT_BOT, decide, verdictOf, type MarketView } from './bot.js';
import { PaperBook } from './paper.js';
import type { Outlook, Quality } from './predict.js';

const M = 900_000, T0 = Date.UTC(2026, 11, 9, 10, 0);
const bar = (i: number, low: number, high: number, close = (low + high) / 2): Candle => ({ time: T0 + i * M, open: close, high, low, close });
const Q = (verdict: Quality['verdict']): Quality => ({ verdict, auc: 0.6, testSize: 500, spread: 0.12, brier: 0.2, baseBrier: 0.24, text: 'its best third won 12 points more often.' });
const outlook = (lean: Outlook['lean'], v: Quality['verdict'] = 'useful'): Outlook => ({ buy: { chance: 0.58, expectedR: 0.4, base: 0.5 }, sell: { chance: 0.4, expectedR: -0.1, base: 0.48 }, lean, quality: { buy: Q(v), sell: Q(v) } });
const sig: Signal = { id: 's1', symbol: 'XAUUSD', timeframe: 'M15', time: T0, direction: 'short', entryPrice: 2405, stopLoss: 2410, takeProfits: [2395], riskReward: 2, confidence: 70, reasons: ['bearish order block'], tags: [], invalidationLevel: 2411, expiresAt: T0 + 24 * M, status: 'pending' } as unknown as Signal;
const view = (o: Partial<MarketView> = {}): MarketView => ({ symbol: 'XAUUSD', price: 2400, atr: 4, open: true, outlook: outlook('buy'), engineSignal: sig, ...o });
const none = () => null;

describe('the AI bot', () => {
  it('the model brain trades its tested edge with the rules it learned (1.5 ATR stop, 1.5R), the engine brain copies the signal under its own id', () => {
    const d = decide(view(), DEFAULT_BOT, [], 0, none);
    expect(d[0]).toMatchObject({ brain: 'model', direction: 'long', entry: 2400, stop: 2394, target: 2409, rr: 1.5 }); expect((d[0] as { why: string }).why).toMatch(/buy chance 58% vs typical 50%/);
    expect(d[1]).toMatchObject({ brain: 'engine', signal: { id: 'bot-s1', direction: 'short', tags: ['bot'] } });
  });
  it('never trades a model that is not better than guessing, a closed market, bad data, big news, or past the daily loss stop', () => {
    expect(decide(view({ outlook: outlook('none', 'weak') }), DEFAULT_BOT, [], 0, none)[0]).toMatchObject({ brain: 'model', skip: expect.stringMatching(/not better than guessing/) });
    expect(decide(view({ outlook: null, modelNote: 'Training data is still downloading.' }), DEFAULT_BOT, [], 0, none)[0]).toMatchObject({ skip: 'Training data is still downloading.' });
    expect(decide(view({ open: false }), DEFAULT_BOT, [], 0, none)).toEqual([{ brain: 'all', skip: 'Gold is closed.' }]);
    expect(decide(view({ dataProblem: 'DATA IS DELAYED' }), DEFAULT_BOT, [], 0, none)).toEqual([{ brain: 'all', skip: 'DATA IS DELAYED' }]);
    expect(decide(view({ newsBlock: 'Big US news soon.' }), DEFAULT_BOT, [], 0, none)[0]).toMatchObject({ skip: 'Big US news soon.' });
    expect(decide(view(), DEFAULT_BOT, [], -3, none)[0]).toMatchObject({ brain: 'all', skip: expect.stringMatching(/Daily loss stop/) });
    expect(decide(view(), { ...DEFAULT_BOT, on: false }, [], 0, none)).toEqual([{ brain: 'all', skip: 'The bot is switched off.' }]);
  });
  it('holds one trade per brain per market, never repeats an engine signal, and obeys the trade memory warning', () => {
    const b = new PaperBook(join(mkdtempSync(join(tmpdir(), 'bot-')), 'p.json'), { now: () => T0 });
    const o = b.openMarket('bot', { source: 'bot', direction: 'long', entry: 2400, stop: 2394, target: 2409, rr: 1.5, symbol: 'XAUUSD', tag: 'model', maxBars: 48 }, T0); if (typeof o === 'string') throw new Error(o);
    const d = decide(view(), DEFAULT_BOT, b.account('bot').orders, 0, (dir) => (dir === 'short' ? 'TRADE MEMORY WARNING: sells mostly lost' : null));
    expect(d[0]).toMatchObject({ brain: 'model', skip: expect.stringMatching(/Already in a model trade/) }); expect(d[1]).toMatchObject({ brain: 'engine', skip: 'TRADE MEMORY WARNING: sells mostly lost' });
    const f = b.follow('bot', 'bot', { ...sig, id: 'bot-s1' }, T0, undefined, 'engine'); if (typeof f === 'string') throw new Error(f); expect(b.cancel('bot', f.id)).toBe(true);
    expect(decide(view(), DEFAULT_BOT, b.account('bot').orders, 0, none)[1]).toMatchObject({ skip: 'Already took this engine signal.' });
  });
  it('a model trade that hits neither stop nor target is closed at the 48th candle after entry, at that close, costs charged', () => {
    const b = new PaperBook(join(mkdtempSync(join(tmpdir(), 'bot-')), 'p.json'), { now: () => T0, spread: 0.3, slippage: 0.1 }); const closed: string[] = []; (b as any).opts.onClose = (_u: string, o: any) => closed.push(o.why);
    const o = b.openMarket('bot', { source: 'bot', direction: 'long', entry: 2400, stop: 2394, target: 2409, rr: 1.5, tag: 'model', maxBars: 48 }, T0); if (typeof o === 'string') throw new Error(o);
    b.advance(Array.from({ length: 47 }, (_, i) => bar(i + 1, 2399, 2403, 2402)));
    expect(b.account('bot').orders[0]!.status).toBe('open');
    b.advance([bar(48, 2400, 2404, 2403), bar(49, 2300, 2500)]);
    const c = b.account('bot').orders[0]!; expect(c).toMatchObject({ outcome: 'timeout', barsOpen: 48, closedAt: T0 + 48 * M + 1 }); expect(c.rNet).toBeCloseTo(0.5 - 0.4 / 6, 2);
    expect(closed[0]).toMatch(/within 48 candles.*closed at the market/); expect(b.snapshot('bot', 2403).score.bot.trades).toBe(1);
    b.reset('bot', 25_000); expect(b.snapshot('bot', null)).toMatchObject({ balance: 25_000, start: 25_000 });
  });
  it('the verdict never claims profit on a small sample', () => {
    expect(verdictOf({ trades: 0, totalR: 0, profitFactor: null, winRate: 0 }, 10_000, 10_000)).toMatch(/No finished trades/);
    expect(verdictOf({ trades: 5, totalR: 4, profitFactor: 3, winRate: 0.8 }, 10_400, 10_000)).toMatch(/Too early to judge: 5 finished trades \(\+\$400, \+4R\)/);
    expect(verdictOf({ trades: 40, totalR: 12, profitFactor: 1.4, winRate: 0.5 }, 11_200, 10_000)).toMatch(/Making money so far on paper: \+\$1,200/);
    expect(verdictOf({ trades: 40, totalR: -6, profitFactor: 0.8, winRate: 0.3 }, 9_400, 10_000)).toMatch(/Losing money on paper: -\$600/);
  });
});

describe('the bot API', () => {
  const servers: import('node:http').Server[] = [];
  const boot = async () => {
    const { createServer } = await import('node:http'); const { createApp } = await import('./app.js'); const calls: string[] = [];
    const bot = { status: () => ({ verdict: 'Too early' }), look: async () => ({}), drop: () => ({}), control: (p: object) => { calls.push(`control ${JSON.stringify(p)}`); return {}; }, fund: (n: number) => { calls.push(`fund ${n}`); return n >= 100 ? { ok: true } : { ok: false, error: 'too small' }; }, train: () => { calls.push('train'); return {}; } };
    const app = createApp({ webRoot: mkdtempSync(join(tmpdir(), 'botw-')), bot, login: { user: 't', password: 'pw-pw-pw' } }); const s = createServer((q, r) => void app(q, r)); await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok)); servers.push(s);
    const b = `http://127.0.0.1:${(s.address() as import('node:net').AddressInfo).port}`; const ok = await fetch(`${b}/login`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'password=pw-pw-pw' });
    return { b, c: (ok.headers.get('set-cookie') ?? '').split(';')[0]!, calls };
  };
  const post = (b: string, path: string, c: string, body: object, h: Record<string, string> = { 'X-Requested-With': 'bwenge' }) => fetch(`${b}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: c, ...h }, body: JSON.stringify(body) });
  it('shows the bot to signed-in people only, and lets the owner switch, fund and retrain it', async () => {
    const { b, c, calls } = await boot();
    expect((await fetch(`${b}/api/bot`)).status).toBe(401); expect(await (await fetch(`${b}/api/bot`, { headers: { Cookie: c } })).json()).toEqual({ verdict: 'Too early', canControl: true });
    expect((await post(b, '/api/bot/control', c, { on: false }, {})).status).toBe(403); // the app header is required
    expect((await post(b, '/api/bot/control', c, { on: false, riskPercent: '1.5', brains: { model: true, engine: 'x' } })).status).toBe(200);
    expect((await post(b, '/api/bot/fund', c, { amount: 50 })).status).toBe(400); expect((await post(b, '/api/bot/fund', c, { amount: 25000 })).status).toBe(200); expect((await post(b, '/api/bot/train', c, {})).status).toBe(200);
    expect(calls).toEqual(['control {"on":false,"riskPercent":1.5,"brains":{"model":true}}', 'fund 50', 'fund 25000', 'train']);
    expect((await post(b, '/api/bot/control', '', { on: true })).status).toBe(401);
    for (const s of servers) s.close();
  });
});

import { CHAMPION, SEED_CHALLENGERS } from './shadow.js';
describe('the bot with what it has learned', () => {
  const loose = SEED_CHALLENGERS.find((v) => v.id === 'loose')!;
  it('trades the champion\'s own exits and carries the rulebook\'s size multiplier', () => {
    const wide = { ...CHAMPION, stopAtr: 2, rr: 2, maxBars: 72 }; const d = decide(view(), DEFAULT_BOT, [], 0, none, { champion: wide, sizeMult: (dir) => (dir === 'long' ? 1.25 : 1) })[0] as { entry: number; stop: number; target: number; rr: number; maxBars: number; mult: number; why: string };
    expect(d).toMatchObject({ entry: 2400, stop: 2392, target: 2416, rr: 2, maxBars: 72, mult: 1.25 }); expect(d.why).toContain('learned champion rules: 2 ATR stop, 2R target');
    expect(decide(view(), DEFAULT_BOT, [], 0, none)[0]).toMatchObject({ rr: 1.5, maxBars: 48, mult: 1 });
  });
  it('a champion that does not wait for the model\'s own test trades the better side of a weak model, and says so when nothing clears its bar', () => {
    const weak = { ...outlook('none', 'weak'), buy: { chance: 0.44, expectedR: 0.05, base: 0.4 }, sell: { chance: 0.38, expectedR: -0.1, base: 0.4 } };
    expect(decide(view({ outlook: weak }), DEFAULT_BOT, [], 0, none, { champion: { ...loose, id: 'champion' }, sizeMult: () => 1 })[0]).toMatchObject({ brain: 'model', direction: 'long' });
    const flat = { ...weak, buy: { chance: 0.4, expectedR: 0, base: 0.4 } }; expect(decide(view({ outlook: flat }), DEFAULT_BOT, [], 0, none, { champion: { ...loose, id: 'champion', minEdge: 0.03 }, sizeMult: () => 1 })[0]).toMatchObject({ skip: expect.stringMatching(/no side is 3% or more above its usual rate/) });
  });
});
