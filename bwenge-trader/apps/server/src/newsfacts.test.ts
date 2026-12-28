import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { against, figure, releaseOf } from '@bwenge/data';
import { describe, expect, it } from 'vitest';
import { createMacro, figuresFrom } from './macro.js';
import { cleanReads, createNewsReader } from './newsread.js';
import { createPictures, isPrivate, kindOf, sharedPicture } from './pictures.js';

const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(3000)]);
describe('the big releases', () => {
  it('knows NFP and CPI, and what a high number usually does', () => {
    const nfp = releaseOf('Non-Farm Employment Change', 'USD')!; expect(nfp).toMatchObject({ series: 'nfp', rank: 1 }); expect(nfp.higher.find((m) => m.id === 'XAUUSD')?.way).toBe('down'); expect(releaseOf('CPI y/y', 'USD')?.series).toBe('cpi_yy'); expect(releaseOf('Core CPI m/m', 'USD')?.series).toBe('core_cpi_mm'); expect(releaseOf('Bank Holiday', 'USD')).toBeNull(); expect(releaseOf('Main Refinancing Rate', 'EUR')?.higher.find((m) => m.id === 'EURUSD')?.way).toBe('up'); expect(releaseOf('ADP Non-Farm Employment Change', 'USD')?.series).toBeUndefined();
    expect(figure('110K')).toBe(110); expect(figure('-0.3%')).toBe(-0.3); expect(figure('1.2M')).toBe(1200); expect(figure('')).toBeNull(); expect(against(150, 110)).toBe('above'); expect(against(0.3, 0.3)).toBe('as'); expect(against(1, null)).toBeNull();
  });
  it('turns the official levels into the numbers people quote, and gives the new one only for its own release', async () => {
    const month = (i: number) => ({ year: String(2025 + Math.floor(i / 12)), period: `M${String((i % 12) + 1).padStart(2, '0')}` }), rows = (v: (i: number) => number) => Array.from({ length: 23 }, (_, i) => ({ ...month(i), value: String(v(i)) })).reverse();
    const ids: Record<string, (i: number) => number> = { CES0000000001: (i) => 159_000 + i * 100, LNS14000000: () => 4.3 }, f = (async (_u: string, init: RequestInit) => Response.json({ status: 'REQUEST_SUCCEEDED', Results: { series: (JSON.parse(String(init.body)).seriesid as string[]).map((id) => ({ seriesID: id, data: rows(ids[id] ?? ((i) => 300 * 1.002 ** i)) })) } })) as typeof fetch;
    const m = createMacro({ file: join(mkdtempSync(join(tmpdir(), 'mac-')), 'm.json'), fetcher: f, now: () => Date.parse('2026-12-04T14:00:00Z') }); await m.refresh(); const g = m.figures(); expect(g.nfp?.at(-1)).toEqual({ month: '2026-11', value: 100 }); expect(g.jobless?.at(-1)?.value).toBe(4.3); expect(g.cpi_mm?.at(-1)?.value).toBeCloseTo(0.2, 1); expect(g.cpi_yy?.at(-1)?.value).toBeCloseTo(2.4, 1);
    expect(m.actual('nfp', Date.parse('2026-12-04T13:30:00Z'))?.value).toBe(100); expect(m.actual('nfp', Date.parse('2027-01-08T13:30:00Z'))).toBeNull(); expect(figuresFrom({})).toEqual({});
  });
});
describe('pictures of the news', () => {
  it('never asks an address inside our own network, by name, by number or after a redirect', async () => {
    for (const ip of ['127.0.0.1', '10.0.0.4', '169.254.169.254', '192.168.1.1', '172.16.0.1', '::1', '::ffff:127.0.0.1', 'fd00::1', 'fe80::1', '0.0.0.0', '100.64.0.1']) expect(isPrivate(ip), ip).toBe(true); expect(isPrivate('93.184.216.34')).toBe(false);
    const asked: string[] = [], f = (async (u: URL | string) => { asked.push(String(u)); return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest' } }); }) as typeof fetch, p = createPictures({ find: (id) => ({ pic: id === 'a' ? 'https://inner.example/x.jpg' : 'https://news.example/x.jpg' }), fetcher: f, resolve: async (h) => (h === 'news.example' ? ['93.184.216.34'] : ['10.0.0.9']) });
    expect(await p.get('a')).toBeNull(); expect(asked).toHaveLength(0); expect(await p.get('b')).toBeNull(); expect(asked).toEqual(['https://news.example/x.jpg']);
  });
  it('serves a real picture, finds the one a story shares, and refuses a page dressed as one', async () => {
    const f = (async (u: URL | string) => { const s = String(u); return s.endsWith('.jpg') ? new Response(JPG) : s.endsWith('bad') ? new Response('<html>') : new Response('<head><meta property="og:image" content="/img/a.jpg"></head>'); }) as typeof fetch, p = createPictures({ find: (id) => (id === 'page' ? { page: 'https://news.example/story' } : { pic: 'https://news.example/bad' }), fetcher: f, resolve: async () => ['93.184.216.34'] });
    expect((await p.get('page'))?.type).toBe('image/jpeg'); expect(await p.get('x')).toBeNull(); expect(p.none('x')).toBe(true); expect(kindOf(Buffer.from('<svg'))).toBeNull(); expect(sharedPicture('<meta content="https://a.co/1.png" property="og:image">', 'https://b.co')).toBe('https://a.co/1.png');
  });
});
describe('the AI reads the headlines', () => {
  it('keeps only known markets and plain words', () => { const r = cleanReads('x [{"n":1,"moves":[{"id":"XAUUSD","way":"up"},{"id":"EVIL","way":"up"},{"id":"USD","way":"sideways"}],"why":"Rates may fall."},{"n":9,"moves":[]}] y', 2); expect(r.get(1)).toMatchObject({ moves: [{ id: 'XAUUSD', way: 'up' }] }); expect(r.size).toBe(1); expect(cleanReads('no list', 3).size).toBe(0); });
  it('asks only while somebody reads, and stops at the day’s limit', async () => {
    let t = 1e12, n = 0; const items = (k: number) => Array.from({ length: 3 }, (_, i) => ({ id: `${k}-${i}`, title: `Gold ${i}`, source: 's', time: t, url: null, tags: ['XAUUSD'], level: 3 as const })); let list = items(0); const r = createNewsReader({ ai: { model: 'm', ask: async () => { n++; return { text: '[{"n":1,"moves":[{"id":"XAUUSD","way":"up"}],"why":"Safe haven."}]' } as never; } }, list: () => list, perDay: 2, now: () => t });
    await r.step(); expect(n).toBe(0); r.touch(); await new Promise((ok) => setTimeout(ok, 5)); expect(n).toBe(1); expect(r.of('0-0')?.why).toBe('Safe haven.'); expect(r.of('0-1')).toBeNull(); for (let k = 1; k < 4; k++) { t += 120_000; list = items(k); r.touch(); await new Promise((ok) => setTimeout(ok, 5)); } expect(n).toBe(2);
  });
});
