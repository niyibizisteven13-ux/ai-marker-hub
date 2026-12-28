import { describe, expect, it } from 'vitest';
import { analyze, advanceSignal, type Candle, type Signal } from '@bwenge/engine';
import type { LoggedSignal } from '@bwenge/core';
import { diffEvents, formatAlert, renderSnapshotSvg, Ledger, cleanSubscription, isAllowedPushEndpoint, createPushSender, createSmtpSender, createResendSender, svgToPng, DEFAULT_KINDS } from './index.js';
import { longScenario } from '../../engine/test/scenario.js';

const sig = analyze({ candles: longScenario().candles }).signals[0]!;
const logged = (s: Signal): LoggedSignal => ({ signal: s, seenAt: 0, source: 'live' });
const candle = (n: number, o: number, h: number, l: number, c: number): Candle => ({ time: sig.time + n * 900_000, open: o, high: h, low: l, close: c });

describe('what happened between two refreshes', () => {
  it('announces a new signal once, and nothing for an unchanged one', () => {
    expect(diffEvents([], [logged(sig)], [sig]).map((e) => e.kind)).toEqual(['created']);
    expect(diffEvents([logged(sig)], [logged(sig)], [])).toEqual([]);
    expect(diffEvents([], [logged(sig)], [])).toEqual([]); // history is never announced
  });
  it('reports the entry, then the target or the stop', () => {
    const entered = advanceSignal(sig, candle(0, 2308.7, 2309, 2308.2, 2308.9)); expect(entered.status).toBe('triggered');
    expect(diffEvents([logged(sig)], [logged(entered)], []).map((e) => e.kind)).toEqual(['triggered']);
    const won = advanceSignal(entered, candle(1, 2309, 2318, 2308.8, 2317.5)); expect(diffEvents([logged(entered)], [logged(won)], []).map((e) => e.kind)).toEqual(['hit_tp']);
    const lost = advanceSignal(entered, candle(1, 2309, 2309.5, 2304, 2304.5)); expect(diffEvents([logged(entered)], [logged(lost)], []).map((e) => e.kind)).toEqual(['hit_sl']);
  });
  it('a result that arrives in the same candle as the entry reports both, in order, with distinct keys', () => {
    const jumped = advanceSignal(sig, candle(0, 2308.7, 2320, 2308.2, 2319)); expect(jumped.status).toBe('hit_tp');
    const ev = diffEvents([logged(sig)], [logged(jumped)], []); expect(ev.map((e) => e.kind)).toEqual(['triggered', 'hit_tp']); expect(new Set(ev.map((e) => e.key)).size).toBe(2);
  });
  it('expiry is its own event but not in the default set', () => {
    const exp = advanceSignal(sig, candle(9, 2309, 2310, 2308, 2309)); expect(diffEvents([logged(sig)], [logged(exp)], []).map((e) => e.kind)).toEqual(['expired']); expect(DEFAULT_KINDS).not.toContain('expired');
  });
});

describe('alert wording', () => {
  it('says direction, entry, stop, targets, RR and confidence in a short title and body', () => {
    const m = formatAlert({ key: 'k', kind: 'created', signal: sig });
    expect(m.title).toBe('▲ BUY XAUUSD 2308.60'); expect(m.text).toMatch(/SL 2304\.34 · TP 2317\.30 \/ 2322\.50 · RR 1:2\.0 · \d+%/); expect(m.text).toMatch(/not financial advice/); expect(m.tag).toBe(`bwenge-${sig.id}`);
    expect(m.html).toContain('cid:chart'); expect(m.html).toContain('>Stop<'); expect(m.html).toContain('cid:logo'); expect(m.subject).toBe('Buy XAUUSD at 2308.60'); expect(m.plain).toMatch(/Stop: 2304\.34/); { const at = ['2322.50', '2317.30', '2308.60', '2304.34'].map((p) => m.html.lastIndexOf(`>${p}<`)); expect(at.every((x, i) => x > 0 && (!i || x > at[i - 1]!))).toBe(true); } // the ladder stands in price order
    expect(m.html).toMatch(/not financial advice/); expect(m.html).toMatch(/can lose money/); expect(m.html).not.toMatch(/never places orders/i);
  });
  it('covers every event kind, marks demo, and shows the result in R', () => {
    const won = advanceSignal(advanceSignal(sig, candle(0, 2308.7, 2309, 2308.2, 2308.9)), candle(1, 2309, 2318, 2308.8, 2317.5));
    expect(formatAlert({ key: 'k', kind: 'hit_tp', signal: won }).title).toMatch(/Target hit/); expect(formatAlert({ key: 'k', kind: 'hit_tp', signal: won }).text).toMatch(/\+2\.0R/); expect(formatAlert({ key: 'k', kind: 'hit_tp', signal: won }).text).toMatch(/Take 50% off, move the stop to 2308\.60 and let the rest run to 2322\.50/);
    const lost = advanceSignal(advanceSignal(sig, candle(0, 2308.7, 2309, 2308.2, 2308.9)), candle(1, 2309, 2309.5, 2304, 2304.5)); expect(formatAlert({ key: 'k', kind: 'hit_sl', signal: lost }).text).toMatch(/-1\.0R/);
    expect(formatAlert({ key: 'k', kind: 'triggered', signal: sig }).title).toMatch(/Entry reached/); expect(formatAlert({ key: 'k', kind: 'expired', signal: sig }).title).toMatch(/Expired/);
    expect(formatAlert({ key: 'k', kind: 'created', signal: sig }, true).title.startsWith('Demo · ')).toBe(true);
  });
  it('a stop is red and a target green, whichever side the trade was; without a chart there is no broken picture', () => {
    const at = (kind: 'hit_sl' | 'hit_tp', direction: 'long' | 'short') => formatAlert({ key: 'k', kind, signal: { ...sig, direction } }, false, false).html; for (const d of ['long', 'short'] as const) { expect(at('hit_sl', d)).toContain('vertical-align:top;color:#ff6b6b'); expect(at('hit_tp', d)).toContain('vertical-align:top;color:#3ecf8e'); } expect(at('hit_sl', 'long')).not.toContain('cid:chart');
  });
  it('escapes text that goes into the HTML email', () => {
    const evil = { ...sig, direction: 'long' as const }; const m = formatAlert({ key: 'k', kind: 'created', signal: evil }); expect(m.html).not.toMatch(/<script/i);
  });
});

describe('chart snapshot', () => {
  const sc = longScenario(); const a = analyze({ candles: sc.candles });
  it('draws candles, the zone and the position boxes as valid SVG with the levels labelled', () => {
    const svg = renderSnapshotSvg({ candles: sc.m15, signal: a.signals[0]!, drawings: a.drawings });
    expect(svg.startsWith('<svg')).toBe(true); expect(svg.endsWith('</svg>')).toBe(true); expect((svg.match(/<rect /g) ?? []).length).toBeGreaterThan(60); expect(svg).toContain('2308.60'); expect(svg).toContain('2304.34'); expect(svg).toContain('BUY XAUUSD'); expect(svg).not.toMatch(/NaN|undefined|Infinity/);
  });
  it('draws a market with the level an alert was about, and never prints two prices on top of each other', () => {
    const svg = renderSnapshotSvg({ candles: sc.m15, market: { title: 'Gold & <co>', digits: 2, level: sc.m15.at(-1)!.close + 0.01 } }); expect(svg).toContain('Gold &amp; &lt;co&gt;'); expect(svg).not.toMatch(/NaN|undefined|Infinity/);
    for (const x of [svg, renderSnapshotSvg({ candles: sc.m15, signal: a.signals[0]! })]) { const ys = [...x.matchAll(/<text x="888" y="([\d.]+)"/g)].map((m) => Number(m[1])).sort((p, q) => p - q); expect(ys.length).toBeGreaterThan(2); for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeGreaterThanOrEqual(13.5); }
  });
  it('turns into a real PNG', () => { const png = svgToPng(renderSnapshotSvg({ candles: sc.m15, signal: a.signals[0]!, drawings: a.drawings })); expect(png).not.toBeNull(); expect(Buffer.from(png!.slice(0, 8)).toString('hex')).toBe('89504e470d0a1a0a'); expect(png!.length).toBeGreaterThan(5000); });
  it('survives having no candles, and bad SVG gives null not a crash', () => { expect(renderSnapshotSvg({ candles: [], signal: sig })).toContain('<svg'); expect(svgToPng('not svg')).toBeNull(); });
});

describe('delivery ledger', () => {
  it('lets an alert through until it is delivered, retries failures a few times, and survives a save and load', () => {
    const l = new Ledger(); expect(l.shouldSend('a')).toBe(true); l.attempt('a'); expect(l.shouldSend('a')).toBe(true); l.done('a'); expect(l.shouldSend('a')).toBe(false);
    const back = Ledger.from(JSON.parse(JSON.stringify(l))); expect(back.shouldSend('a')).toBe(false);
    for (let i = 0; i < 3; i++) l.attempt('b'); expect(l.shouldSend('b')).toBe(false);
  });
});

describe('push', () => {
  const good = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc123', keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' } };
  it('accepts a real browser subscription and rejects everything else (no pointing the server at other sites)', () => {
    expect(cleanSubscription(good)).toEqual(good);
    for (const e of ['http://fcm.googleapis.com/x', 'https://evil.example.com/x', 'https://fcm.googleapis.com.evil.com/x', 'https://user:pw@fcm.googleapis.com/x', 'ftp://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'nonsense', 5]) expect(isAllowedPushEndpoint(e), String(e)).toBe(false);
    expect(isAllowedPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/abc')).toBe(true); expect(isAllowedPushEndpoint('https://web.push.apple.com/abc')).toBe(true); expect(isAllowedPushEndpoint('https://wns2-par02p.notify.windows.com/?token=1')).toBe(true);
    expect(cleanSubscription({ ...good, keys: { p256dh: '<script>', auth: 'x' } })).toBeNull(); expect(cleanSubscription(null)).toBeNull(); expect(cleanSubscription({ endpoint: good.endpoint })).toBeNull();
  });
  it('sends and reports gone for dead subscriptions', async () => {
    const seen: string[] = []; const ok = createPushSender({ publicKey: 'p', privateKey: 'k', subject: 'mailto:a@b.c' }, async (_s, payload, o) => { seen.push(payload); expect(o.urgency).toBe('high'); });
    expect(await ok(good, { title: 't', body: 'b', tag: 'bwenge-1' })).toBe('ok'); expect(JSON.parse(seen[0]!).title).toBe('t');
    const gone = createPushSender({ publicKey: 'p', privateKey: 'k', subject: 's' }, async () => { throw Object.assign(new Error('x'), { statusCode: 410 }); }); expect(await gone(good, { title: 't', body: 'b', tag: 'x' })).toBe('gone');
    const err = createPushSender({ publicKey: 'p', privateKey: 'k', subject: 's' }, async () => { throw new Error('net'); }); expect(await err(good, { title: 't', body: 'b', tag: 'x' })).toBe('error');
  });
});

describe('email', () => {
  const mail = { to: ['me@example.org'], subject: 'S', text: 'T', html: '<p>H</p>', png: new Uint8Array([1, 2, 3]) };
  it('SMTP sends with the chart inline and reports failure as false', async () => {
    let sent: any; const ok = createSmtpSender({ host: 'h', port: 587, from: 'Bwenge <a@b.c>' }, { sendMail: async (m: any) => { sent = m; } } as any);
    expect(await ok(mail)).toBe(true); expect(sent.to).toBe('me@example.org'); expect(sent.attachments[0]).toMatchObject({ cid: 'chart', contentType: 'image/png' });
    expect(await createSmtpSender({ host: 'h', port: 587, from: 'a' }, { sendMail: async () => { throw new Error('smtp down'); } } as any)(mail)).toBe(false);
  });
  it('Resend posts JSON with the key in the header only', async () => {
    let call: any; const ok = createResendSender('re_key', 'Bwenge <a@b.c>', (async (u: string, i: any) => { call = { u, i }; return { ok: true }; }) as any);
    expect(await ok(mail)).toBe(true); expect(call.u).toBe('https://api.resend.com/emails'); expect(call.i.headers.Authorization).toBe('Bearer re_key'); expect(call.i.body).not.toContain('re_key'); expect(JSON.parse(call.i.body).attachments[0].content_id).toBe('chart');
    await ok({ ...mail, stop: 'https://x.test/stop?u=1' }); expect(JSON.parse(call.i.body).headers).toEqual({ 'List-Unsubscribe': '<https://x.test/stop?u=1>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }); await ok(mail); expect(JSON.parse(call.i.body).headers).toBeUndefined();
    expect(await createResendSender('k', 'f', (async () => ({ ok: false })) as any)(mail)).toBe(false); expect(await createResendSender('k', 'f', (async () => { throw new Error('x'); }) as any)(mail)).toBe(false);
  });
});
