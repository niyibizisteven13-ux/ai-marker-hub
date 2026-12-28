import { describe, expect, it } from 'vitest';
import { OPENS, readApp } from '@bwenge/core';
import { takeMarket } from '@bwenge/data';
import { readFileSync } from 'node:fs';
import { runActs, type Hands } from './appActs.js';
import { makeStudy, type Study } from './studies.js';

function page(over: Partial<Hands> = {}) {
  const did: string[] = [], log = (n: string) => (...a: unknown[]) => { did.push([n, ...a].join(' ')); };
  const h: Hands = { phone: false, live: true, symbol: 'XAUUSD', tfs: ['M5', 'M15', 'H1', 'H4', 'D1'], studies: [], compared: [], starred: [], replaying: false, alerts: 0, trades: 0, open: (id) => { did.push(`open ${id}`); return id !== 'book'; }, close: log('close'), market: (s, t) => { did.push(`market ${s ?? ''} ${t ?? ''}`.trim()); if (s) h.symbol = s; }, has: (s) => s !== 'TSLA', step: log('step'), setStudies: (l: Study[]) => { h.studies = l; did.push(`studies ${l.map((x) => [x.id, ...Object.values(x.params)].join('-')).join(',')}`); }, grid: () => true, compare: log('compare'), star: log('star'), replay: log('replay'), play: log('play'), span: log('span'), date: log('date'), full: log('full'), drawings: log('drawings'), wipe: log('wipe'), undo: log('undo'), redo: log('redo'), magnet: log('magnet'), tool: log('tool'), zone: log('zone'), save: log('save'), settings: (p) => { did.push(`settings ${JSON.stringify(p)}`); }, mail: async () => null, noAlerts: async () => { did.push('noAlerts'); return null; }, noTrades: async () => { did.push('noTrades'); return null; }, sure: () => true, wait: async () => {}, ...over };
  return { h, did, say: async (q: string, typed = true) => (await runActs(readApp(q, takeMarket).acts, () => h, typed)).map((d) => d.text).join(' ') };
}
describe('what a command does on the page', () => {
  it('adds and removes indicators in one go, and says what is not there', async () => {
    const p = page(); expect(await p.say('add ema 20, 50 and 200')).toBe('Added EMA 20. Added EMA 50. Added EMA 200.'); expect(p.h.studies.map((s) => Object.values(s.params)[0])).toEqual([20, 50, 200]); expect(p.did).toHaveLength(1); expect(new Set(p.h.studies.map((s) => Object.values(s.colors)[0])).size).toBe(3);
    expect(await p.say('remove ema 50')).toBe('Removed EMA 50.'); expect(p.h.studies).toHaveLength(2); expect(await p.say('remove rsi')).toBe('RSI is not on the chart.'); await p.say('add rsi'); expect(await p.say('add rsi')).toBe('RSI is already on the chart.'); expect(await p.say('remove all indicators')).toBe('Removed every indicator.'); expect(p.h.studies).toEqual([]);
    const full = page({ studies: Array.from({ length: 25 }, () => makeStudy('ema')) }); expect(await full.say('add macd')).toContain('25 indicators');
  });
  it('compares two markets when neither is open, and tells the truth about what it has', async () => {
    const p = page({ symbol: 'BTCUSD' }); await p.say('compare gold and silver'); expect(p.did).toEqual(['market XAUUSD', 'compare XAGUSD']); expect(await page().say('open tesla')).toContain('There is no live price'); expect(await page().say('switch to 2 minutes')).toContain('not available'); expect(await page().say('stop replay')).toBe('No replay is running.');
    expect(await page({ phone: true }).say('open the order book')).toBe('Order book is only on a computer.'); expect(await page({ live: false }).say('open the screener')).toBe('That needs live prices.');
  });
  it('asks before anything that cannot be undone, and before a setting the AI chose', async () => {
    const no = page({ alerts: 2, trades: 1, sure: () => false }); expect(await no.say('cancel all my alerts')).toBe('Nothing was cancelled.'); expect(await no.say('close all my trades')).toBe('Nothing was closed.'); expect(await no.say('set risk to 2%', false)).toBe('Left as it was.'); expect(no.did).toEqual([]);
    const p = page({ sure: () => false }); expect(await p.say('set risk to 2%')).toBe('Risk per trade is 2%.'); expect(p.did).toEqual(['settings {"riskPercent":2}']); expect(await page({ sure: () => { throw new Error('asked'); } }).say('add rsi', false)).toBe('Added RSI.');
  });
  it('has a place for every page the map lists', () => { const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8'), part = app.slice(app.indexOf('const openPart'), app.indexOf('const hands')), tabs = app.slice(app.indexOf('const tabs:'), app.indexOf('const railTabs')); for (const id of OPENS) expect([id, part.includes(`'${id}'`) || part.includes(`${id}: '`) || tabs.includes(`'${id}'`)]).toEqual([id, true]); });
});
