import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PersonMemory, isFailed, snapLine } from './personMemory.js';

const candles = Array.from({ length: 300 }, (_, i) => ({ time: i * 900_000, open: 2400 + i, high: 2401 + i, low: 2399 + i, close: 2400.123 + i, volume: 1 }));
const trade = (id: string) => ({ orderId: id, direction: 'long' as const, entry: 2400, stop: 2390, target: 2420 });
const file = () => join(mkdtempSync(join(tmpdir(), 'pm-')), 'person-memory.json');

describe('person memory', () => {
  it('keeps each order once, compact, and settles the entry with the result', () => {
    let t = 1_000; const m = new PersonMemory(file(), { now: () => ++t });
    const e = m.add({ user: 'alice', kind: 'entry', symbol: 'XAUUSD', tf: 'M15', price: 2400, title: 'XAU BUY 2400', candles, trade: trade('o1') })!;
    expect(e.candles).toHaveLength(160); expect(e.candles.at(-1)![4]).toBe(2699.12);
    expect(m.add({ user: 'alice', kind: 'entry', symbol: 'XAUUSD', tf: 'M15', price: 2400, title: 'again', trade: trade('o1') })).toBeNull();
    m.add({ user: 'alice', kind: 'exit', symbol: 'XAUUSD', tf: 'M15', price: 2390, title: 'XAU BUY 2400 → FAILED', trade: { ...trade('o1'), outcome: 'sl', r: -1 } });
    m.settle('alice', 'o1', { outcome: 'sl', r: -1, pnl: -50 });
    expect(m.get('alice', e.id)!.trade).toMatchObject({ outcome: 'sl', r: -1, pnl: -50 });
    expect(m.list('alice', { show: 'failed' }).map((s) => s.kind)).toEqual(['exit']); expect(isFailed(m.list('alice', { show: 'failed' })[0]!)).toBe(true);
    expect(snapLine(m.list('alice', { show: 'failed' })[0]!)).toContain('BUY 2400, stop 2390, target 2420 → sl -1R');
    expect(m.count('alice')).toMatchObject({ charts: 2, failed: 1, wins: 0 });
  });
  it('never shows one person another person\'s memory, and survives a restart', () => {
    const f = file(), m = new PersonMemory(f);
    const a = m.add({ user: 'alice', kind: 'saved', symbol: 'BTCUSD', tf: 'M15', price: 97000, title: 'my BTC breakout', candles })!; m.remember('alice', 'I only trade London'); m.talk('alice', { symbol: 'BTCUSD', question: 'where is support', answer: 'Support near 96500' });
    expect(m.list('bob')).toEqual([]); expect(m.get('bob', a.id)).toBeNull(); expect(m.remove('bob', a.id)).toBe(false); expect(m.notes('bob')).toEqual([]); expect(m.searchTalks('bob', 'support')).toEqual([]);
    m.flush(); const again = new PersonMemory(f);
    expect(again.list('alice', { q: 'breakout' })).toHaveLength(1); expect(again.notes('alice')[0]!.text).toBe('I only trade London'); expect(again.searchTalks('alice', 'support 96500')[0]!.answer).toContain('96500');
    expect(again.remember('alice', 'i only trade london')).toBeNull(); expect(again.forget('alice', 'london')).toBe(1);
  });
  it('drops the oldest analyses first when someone has too many charts', () => {
    let t = 0; const m = new PersonMemory(file(), { perUser: 3, now: () => ++t });
    m.add({ user: 'a', kind: 'analysis', symbol: 'XAUUSD', tf: 'M15', price: 1, title: 'old analysis' });
    m.add({ user: 'a', kind: 'entry', symbol: 'XAUUSD', tf: 'M15', price: 1, title: 'trade', trade: trade('x') });
    m.add({ user: 'a', kind: 'analysis', symbol: 'XAUUSD', tf: 'M15', price: 1, title: 'new analysis' });
    m.add({ user: 'a', kind: 'refused', symbol: 'XAUUSD', tf: 'M15', price: 1, title: 'refused' });
    expect(m.list('a').map((s) => s.title)).toEqual(['refused', 'new analysis', 'trade']);
  });
});

describe('chart memory routes', () => {
  it('saves, lists without candles, opens, deletes, and keeps notes, only with the app header', async () => {
    const { createServer } = await import('node:http'); const { createApp } = await import('./app.js');
    const m = new PersonMemory(file());
    const charts = { list: (u: string, f: object) => ({ charts: m.list(u, f), count: m.count(u), notes: m.notes(u) }), get: (u: string, id: string) => m.get(u, id), save: (u: string, x: { symbol: string; drawings: never[]; note?: string; plan?: null }) => m.add({ user: u, kind: 'saved', symbol: x.symbol, tf: 'M15', price: 2400, title: 'saved', candles, drawings: x.drawings, ...(x.note ? { note: x.note } : {}) }), remove: (u: string, id: string) => m.remove(u, id), remember: (u: string, t: string) => m.remember(u, t), forget: (u: string, t: string) => m.forget(u, t), answered: () => {} };
    const app = createApp({ webRoot: tmpdir(), charts: charts as never }); const s = createServer((q, r) => void app(q, r)); await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
    try {
      const b = `http://127.0.0.1:${(s.address() as { port: number }).port}`, post = (p: string, body: object, h = true) => fetch(`${b}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(h ? { 'X-Requested-With': 'bwenge' } : {}) }, body: JSON.stringify(body) });
      expect((await post('/api/charts/save', { symbol: 'XAUUSD' }, false)).status).toBe(403);
      expect((await post('/api/charts/save', { symbol: 'DOGE' })).status).toBe(400);
      const drawings = Array.from({ length: 50 }, (_, i) => ({ kind: 'hline', price: 2400 + i, label: `level ${i}`, color: '#fff' }));
      const saved = (await (await post('/api/charts/save', { symbol: 'XAUUSD', drawings, note: 'double top here' })).json()) as { chart: { id: string } };
      const list = (await (await fetch(`${b}/api/charts?show=all`)).json()) as { charts: Array<Record<string, unknown>>; count: { charts: number } };
      expect(list.count.charts).toBe(1); expect(list.charts[0]).toMatchObject({ id: saved.chart.id, note: 'double top here', bars: 160, marks: 50 }); expect(list.charts[0]!.candles).toBeUndefined();
      const one = (await (await fetch(`${b}/api/charts/${saved.chart.id}`)).json()) as { candles: unknown[]; drawings: unknown[] }; expect(one.candles).toHaveLength(160); expect(one.drawings).toHaveLength(50);
      expect((await fetch(`${b}/api/charts?symbol=NOPE`)).status).toBe(400); expect((await fetch(`${b}/api/charts/nope`)).status).toBe(404);
      expect((await post('/api/charts/remember', { text: 'max risk 0.5%' })).status).toBe(200); expect(((await (await fetch(`${b}/api/charts`)).json()) as { notes: Array<{ text: string }> }).notes[0]!.text).toBe('max risk 0.5%');
      expect(((await (await post('/api/charts/forget', { text: 'risk' })).json()) as { removed: number }).removed).toBe(1);
      expect(((await (await post('/api/charts/delete', { id: saved.chart.id })).json()) as { ok: boolean }).ok).toBe(true); expect(m.count('local').charts).toBe(0);
    } finally { s.close(); }
  });
});
