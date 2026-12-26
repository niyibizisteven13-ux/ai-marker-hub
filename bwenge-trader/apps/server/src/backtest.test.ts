import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { buildAllTimeframes, generateSyntheticGold, type MarketDataProvider } from '@bwenge/data';
import { TF_MS, type Candle } from '@bwenge/engine';
import { computeBacktest, normalizeParams, verdict, type BtParams } from './backtester.js';
import { anyTimeframe, createBacktestService } from './btHistory.js';
import { createApp } from './app.js';

const m15 = buildAllTimeframes(generateSyntheticGold({ days: 100, seed: 5 }), 'M5').M15!;
const P: BtParams = { days: 90, strategies: 'both', exit: 'managed' };
const group = (trades: number, avgR: number) => ({ trades, wins: Math.round(trades / 2), winRate: 0.5, avgR, totalR: avgR * trades, reliable: trades >= 30 });

describe('backtest report', () => {
  it('runs on M15 history and returns a compact, consistent report', () => {
    const r = computeBacktest(m15, P); expect(r.metrics.trades).toBeGreaterThan(20); expect(r.byStrategy.zones.trades + r.byStrategy.swift.trades).toBe(r.metrics.trades);
    expect(r.equity[0]).toBe(0); expect(r.equity.length).toBeLessThanOrEqual(141); expect(r.trades.length).toBeLessThanOrEqual(60); expect(r.split.before.trades + r.split.after.trades).toBe(r.metrics.trades);
    expect(r.replay.length).toBe(r.metrics.trades); expect(r.replay[0]!.in).toBeLessThan(r.replay[0]!.out); expect(r.replay.at(-1)!.eq).toBeGreaterThan(0);
    expect(r.notes.join(' ')).toContain('spread'); expect(r.to - r.from).toBe(90 * 86_400_000);
    expect(computeBacktest(m15, { ...P, days: 365 }).from).toBe(m15[0]!.time);
  });
  it('can test one strategy alone', () => {
    const z = computeBacktest(m15, { ...P, strategies: 'smc' }), s = computeBacktest(m15, { ...P, strategies: 'swift' });
    expect(z.byStrategy.swift.trades).toBe(0); expect(s.byStrategy.zones.trades).toBe(0); expect(s.metrics.trades).toBeGreaterThan(0);
  });
  it('finds bitcoin trades with bitcoin costs (a gold-sized spread limit used to block every one)', () => {
    const btc = m15.map((c) => ({ ...c, open: c.open * 40, high: c.high * 40, low: c.low * 40, close: c.close * 40 })), spec = { name: 'bitcoin', spread: 12, slippage: 6 };
    expect(computeBacktest(btc, P, Date.now, spec).metrics.trades).toBe(0);
    expect(computeBacktest(btc, P, Date.now, { ...spec, maxSpread: 40, always: true, contract: 1 }).metrics.trades).toBeGreaterThan(20);
  });
  it('is deterministic', () => { const a = computeBacktest(m15, P, () => 0), b = computeBacktest(m15, P, () => 0); expect(a).toEqual(b); });
  it('refuses to run on too little history', () => { expect(() => computeBacktest(m15.slice(0, 300), P)).toThrow(/Not enough/); });
  it('only accepts known settings', () => { expect(normalizeParams({ days: 90, strategies: 'both', exit: 'tp1' })).toEqual({ days: 90, strategies: 'both', exit: 'tp1' }); expect(normalizeParams({ days: 7, strategies: 'both', exit: 'tp1' })).toBeNull(); expect(normalizeParams({ days: 90, strategies: 'x', exit: 'tp1' })).toBeNull(); expect(normalizeParams(null)).toBeNull(); });
  it('is honest about small samples and about results that fail on newer data', () => {
    expect(verdict(12, group(6, 1), group(6, 1)).verdict).toBe('too_few'); expect(verdict(80, group(50, 0.3), group(30, 0.2)).verdict).toBe('holds');
    expect(verdict(80, group(50, 0.3), group(30, -0.2)).verdict).toBe('fails'); expect(verdict(80, group(50, -0.3), group(30, -0.2)).verdict).toBe('fails'); expect(verdict(80, group(50, -0.3), group(30, 0.2)).verdict).toBe('mixed');
  });
});

describe('history store and service', () => {
  const end = m15[m15.length - 1]!.time + 3 * TF_MS.M15;
  const provider: MarketDataProvider = { name: 'fake', history: async (q) => m15.filter((c: Candle) => c.time >= (q.from ?? 0) && c.time <= (q.to ?? Infinity)).slice(-(q.limit ?? 500)) }; // the newest ones, like the real feed
  const mk = (p?: MarketDataProvider) => createBacktestService({ provider: p, file: join(mkdtempSync(join(tmpdir(), 'bt-')), 'm15.csv'), keepDays: 95, now: () => end, pauseMs: 0 });
  it('downloads history in the background, then runs and remembers a backtest', async () => {
    const s = mk(provider); expect(s.status().state).toBe('downloading'); await expect(s.run(P)).rejects.toThrow(/still downloading/);
    await s.refresh(); const st = s.status(); expect(st.state).toBe('ready'); expect(st.candles).toBeGreaterThan(5000);
    expect(st.days).toBeGreaterThan(85);
    const a = await s.run(P), b = await s.run(P); expect(b).toBe(a);
  });
  it('allows one backtest at a time', async () => {
    const s = mk(provider); await s.refresh(); const first = s.run({ ...P, days: 180 }); await expect(s.run({ ...P, strategies: 'swift' })).rejects.toThrow(/Another backtest/); await first;
  });
  it('says so when live data is off', async () => { const s = mk(undefined); expect(s.status().state).toBe('off'); await expect(s.run(P)).rejects.toThrow(/live data/); });
});

describe('backtest routes', () => {
  const servers: Server[] = []; afterEach(() => { for (const x of servers.splice(0)) x.close(); });
  const boot = async (backtest?: Parameters<typeof createApp>[0]['backtest'], backtests?: Parameters<typeof createApp>[0]['backtests']) => { const web = mkdtempSync(join(tmpdir(), 'btw-')); const app = createApp({ webRoot: web, backtest, backtests, login: { user: 't', password: 'pw-pw-pw' } }); const s = createServer((q, r) => void app(q, r)); await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok)); servers.push(s); const b = `http://127.0.0.1:${(s.address() as AddressInfo).port}`; const ok = await fetch(`${b}/login`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'password=pw-pw-pw' }); return { b, c: (ok.headers.get('set-cookie') ?? '').split(';')[0]! }; };
  const post = (b: string, c: string, body: object, h: Record<string, string> = { 'X-Requested-With': 'bwenge' }) => fetch(`${b}/api/backtest`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: c, ...h }, body: JSON.stringify(body) });
  const api = { status: () => ({ state: 'ready' as const, candles: 9, from: 0, to: 1, days: 1 }), run: async () => computeBacktest(m15, P), candles: (d: number) => m15.slice(-d * 96).map((c) => [c.time / 1000, c.open, c.high, c.low, c.close] as [number, number, number, number, number]) };
  it('needs sign-in and the app header, rejects bad settings, and returns the report', async () => {
    const { b, c } = await boot(api); expect((await fetch(`${b}/api/backtest`, { method: 'POST' })).status).toBe(401); expect((await post(b, c, P, {})).status).toBe(403); expect((await post(b, c, { days: 5 })).status).toBe(400);
    const r = await post(b, c, P); expect(r.status).toBe(200); expect(((await r.json()) as { metrics: { trades: number } }).metrics.trades).toBeGreaterThan(0);
    expect(((await (await fetch(`${b}/api/backtest/status`, { headers: { Cookie: c } })).json()) as { state: string }).state).toBe('ready');
  });
  it('serves the candles for the live replay, only to signed-in people', async () => {
    const { b, c } = await boot(api); expect((await fetch(`${b}/api/backtest/candles?days=3`)).status).toBe(401);
    const j = (await (await fetch(`${b}/api/backtest/candles?days=3`, { headers: { Cookie: c } })).json()) as { bars: number[][] }; expect(j.bars.length).toBe(288); expect(j.bars[0]!.length).toBe(5);
  });
  it('limits how many runs one person can start', async () => { const { b, c } = await boot({ ...api, run: async () => ({}) as never }); for (let i = 0; i < 8; i++) expect((await post(b, c, P)).status).toBe(200); expect((await post(b, c, P)).status).toBe(429); });
  it('sends a bitcoin request to the bitcoin history and never to gold, and charges bitcoin costs', async () => {
    const asked: string[] = []; const btcBars = m15.map((c) => ({ ...c, open: c.open * 40, high: c.high * 40, low: c.low * 40, close: c.close * 40 }));
    const btc = { ...api, status: () => ({ state: 'downloading' as const, candles: 0, from: null, to: null, days: 0 }), run: async (p: BtParams) => { asked.push('btc'); return computeBacktest(btcBars, p, Date.now, { name: 'bitcoin', spread: 12, slippage: 6 }); } };
    const { b, c } = await boot({ ...api, run: async () => { asked.push('gold'); return ({}) as never; } }, { BTCUSD: btc });
    const r = await post(b, c, { ...P, symbol: 'BTCUSD' }); expect(r.status).toBe(200); expect(asked).toEqual(['btc']); expect(((await r.json()) as { notes: string[] }).notes[0]).toMatch(/\$12\.00 and slippage \$6\.00 per coin/);
    expect(((await (await fetch(`${b}/api/backtest/status?symbol=BTCUSD`, { headers: { Cookie: c } })).json()) as { state: string }).state).toBe('downloading');
    const { b: b2, c: c2 } = await boot(api); expect((await post(b2, c2, { ...P, symbol: 'BTCUSD' })).status).toBe(503);
  });
  it('answers 503 when backtests are not available', async () => { const { b, c } = await boot(undefined); expect((await post(b, c, P)).status).toBe(503); });
});

describe('backtests on other candles', () => {
  const base = { status: () => ({ state: 'ready' as const, candles: 9, from: 0, to: 1, days: 1 }), run: async () => ({ params: { days: 90 } }) as never, candles: () => [[1, 1, 1, 1, 1]] as [number, number, number, number, number][] };
  it('accepts only the timeframes it can test, and leaves 15 minutes as it was', () => {
    expect(normalizeParams({ ...P, tf: 'H4' })).toEqual({ ...P, tf: 'H4' }); expect(normalizeParams({ ...P, tf: 'M15' })).toEqual(P); expect(normalizeParams({ ...P, tf: 'M1' })).toBeNull();
  });
  it('trades on 1-hour candles: every entry is at the start of an hour, the last open candle is left out and history is asked for once', async () => {
    const h1 = buildAllTimeframes(m15, 'M15').H1!, end = h1.at(-1)!.time; let asked = 0; const bt = anyTimeframe(base, 'XAUUSD', async () => { asked++; return h1; }, undefined, () => end + 60_000);
    const r = await bt.run({ ...P, days: 365, tf: 'H1' }); expect(r.params.tf).toBe('H1'); expect(r.to).toBe(end); expect(r.metrics.trades).toBeGreaterThan(5); expect(r.replay.every((t) => t.in % 3600 === 0)).toBe(true);
    const bars = await bt.candles(10, 'H1'); expect(bars[1]![0] - bars[0]![0]).toBe(3600); expect(bars.at(-1)![0]).toBe((end - 3_600_000) / 1000); expect(asked).toBe(1); expect(await bt.candles(10)).toHaveLength(1);
  });
  it('says so when a market is too young, and lets the next test run', async () => { const bt = anyTimeframe(base, 'XAUUSD', async () => m15.slice(0, 100), undefined); await expect(bt.run({ ...P, tf: 'H4' })).rejects.toThrow(/Not enough gold history in 4-hour candles/); await expect(bt.run({ ...P, tf: 'H4' })).rejects.toThrow(/Not enough/); });
});
