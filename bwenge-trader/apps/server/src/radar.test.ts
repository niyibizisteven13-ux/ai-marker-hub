import { describe, expect, it } from 'vitest';
import { classify, createRadar, view } from './radar.js';

const NOW = Date.UTC(2026, 11, 15, 12);
const h = (title: string, hoursAgo = 1) => ({ title, source: 'x', time: NOW - hoursAgo * 3_600_000 });

describe('world radar', () => {
  it('sorts headlines into themes with a direction per market', () => {
    const g = classify([h('Missile strikes escalate war fears')], 'XAUUSD', NOW), b = classify([h('Missile strikes escalate war fears')], 'BTCUSD', NOW);
    expect(g[0]!.theme).toBe('war'); expect(g[0]!.dir).toBe(1); expect(b[0]!.dir).toBeLessThan(0);
  });
  it('newer news weighs more, and old news is dropped', () => {
    const fresh = classify([h('Fed signals rate cuts', 0.5)], 'XAUUSD', NOW)[0]!, old = classify([h('Fed signals rate cuts', 12)], 'XAUUSD', NOW)[0]!;
    expect(fresh.weight).toBeGreaterThan(old.weight); expect(classify([h('Fed signals rate cuts', 60)], 'XAUUSD', NOW)).toHaveLength(0);
  });
  it('is calm with nothing and leans with a pile of one-sided news', () => {
    expect(view([], 'XAUUSD', NOW)).toMatchObject({ heat: 'calm', tilt: 'none' });
    const v = view([h('War escalates', 1), h('Rate cuts expected soon', 1), h('Central banks buying gold again', 1), h('Dollar slides as yields fall', 1)], 'XAUUSD', NOW);
    expect(v.tilt).toBe('up'); expect(v.text).toContain('leans UP for gold'); expect(v.text).toContain('not a signal');
  });
  it('can disagree between gold and bitcoin', () => {
    const hs = [h('Bitcoin ETF inflows hit a record', 1), h('Bitcoin ETF approval widens', 1)];
    expect(view(hs, 'BTCUSD', NOW).tilt).toBe('up'); expect(view(hs, 'XAUUSD', NOW).tilt).toBe('none');
  });
  it('counts a repeated headline once', () => {
    const v = view([h('War escalates in region'), h('War escalates in region')], 'XAUUSD', NOW); expect(v.themes.find((t) => t.id === 'war')!.count).toBe(1);
  });
  it('loads feeds, survives a failing one, and never throws', async () => {
    const xml = `<rss><channel><item><title>War escalates - Reuters</title><pubDate>${new Date(NOW - 3_600_000).toUTCString()}</pubDate><source>Reuters</source></item></channel></rss>`;
    let n = 0; const r = createRadar({ now: () => NOW, feeds: ['a', 'b'], fetcher: (async () => { if (n++ === 0) throw new Error('down'); return new Response(xml); }) as typeof fetch });
    await r.refresh(); expect(r.status()).toMatchObject({ state: 'ok', headlines: 1 }); expect(r.view('XAUUSD').themes[0]!.id).toBe('war');
    const bad = createRadar({ now: () => NOW, feeds: ['a'], fetcher: (async () => { throw new Error('x'); }) as typeof fetch }); await bad.refresh(); expect(bad.status().state).toBe('failed'); expect(bad.view('BTCUSD').heat).toBe('calm');
  });
});
