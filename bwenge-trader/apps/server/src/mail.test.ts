import { describe, expect, it } from 'vitest';
import { DEFAULT_FROM, mailConfig, mailFromEnv } from './mail.js';
import { renderAlertEmail } from './emailTemplate.js';

describe('the mail service', () => {
  it('sends as trader@bwenge.space unless told otherwise, and says which service is set up', () => {
    expect(DEFAULT_FROM).toBe('Fidxtrade <trader@bwenge.space>'); expect(mailConfig({})).toEqual({ kind: 'none', from: DEFAULT_FROM }); expect(mailConfig({ RESEND_API_KEY: 'k' })).toEqual({ kind: 'resend', from: DEFAULT_FROM });
    expect(mailConfig({ SMTP_HOST: 'smtp.x.com', SMTP_FROM: 'A <a@x.com>' })).toEqual({ kind: 'smtp', from: 'A <a@x.com>' }); expect(mailConfig({ RESEND_API_KEY: 'k', SMTP_HOST: 'h', ALERT_EMAIL_FROM: 'B <b@x.com>' })).toEqual({ kind: 'resend', from: 'B <b@x.com>' });
    expect(mailFromEnv({})).toBeUndefined();
  });
  it('Resend gets the key, the sender, the recipient and the whole message in one call', async () => {
    const seen: any[] = []; const f = (async (url: string, init: any) => { seen.push({ url, auth: init.headers.Authorization, body: JSON.parse(init.body) }); return { ok: true, status: 200, json: async () => ({ id: 'x' }) }; }) as unknown as typeof fetch;
    const send = mailFromEnv({ RESEND_API_KEY: ' re_123 ' }, f)!; expect(await send({ to: ['me@x.com'], subject: 'S', text: 'T', html: '<p>H</p>' })).toBe(true);
    expect(seen[0].url).toContain('resend.com'); expect(seen[0].auth).toBe('Bearer re_123'); expect(seen[0].body).toMatchObject({ from: 'Fidxtrade <trader@bwenge.space>', to: ['me@x.com'], subject: 'S', text: 'T', html: '<p>H</p>' });
    seen.length = 0; expect(mailConfig({ RESEND_API_KEY: 'k', PUBLIC_URL: 'https://fidxtrade.com' }).from).toBe('Fidxtrade <signals@fidxtrade.com>'); const early = mailFromEnv({ RESEND_API_KEY: 'k', PUBLIC_URL: 'https://fidxtrade.com' }, (async (_: string, i: any) => { const b = JSON.parse(i.body); seen.push(b); return { ok: !b.from.includes('fidxtrade.com'), status: b.from.includes('fidxtrade.com') ? 403 : 200, json: async () => ({}) }; }) as unknown as typeof fetch)!;
    expect(await early({ to: ['me@x.com'], subject: 'S', text: 'T', html: '<img src="cid:logo">' })).toBe(true); expect(seen.map((b) => b.from)).toEqual(['Fidxtrade <signals@fidxtrade.com>', DEFAULT_FROM]); expect(seen[1].attachments).toMatchObject([{ content_id: 'logo' }]); // no alert is lost while the domain waits to be verified
    const bad = mailFromEnv({ RESEND_API_KEY: 'k' }, (async () => ({ ok: false, status: 403, json: async () => ({ message: 'domain not verified' }) })) as unknown as typeof fetch)!; expect(await bad({ to: ['me@x.com'], subject: 'S', text: 'T', html: 'H' })).toBe(false);
  });
});
describe('the alert email', () => {
  const base = { kind: 'alert' as const, symbol: 'BTCUSD', headline: 'BTCUSD trades above 47896.77', price: 47901.2, note: 'Wait for a <close> & retest', url: 'https://trader.bwenge.space', rows: [['Market', 'Bitcoin (BTCUSD)'], ['Condition', 'trades above 47896.77'], ['Triggered', '13 Dec 2026, 15:02 UTC']] as Array<[string, string]> };
  it('is the one card: what happened, the price now, the facts, the note and one button, in html and plain text', () => {
    const m = renderAlertEmail({ ...base, tone: 'up', chart: true }); expect(m.subject).toBe('BTCUSD trades above 47896.77'); expect(m.html).toContain('background:#000000'); expect(m.html).toContain('color:#3ecf8e'); expect(m.html).toContain('47,901.20'); expect(m.html).toContain('cid:chart');
    for (const [k, v] of base.rows) { expect(m.html).toContain(k); expect(m.html).toContain(v); expect(m.text).toContain(`${k}: ${v}`); } expect(m.html.match(/Open the chart/g)).toHaveLength(1); expect(m.html).toContain('href="https://trader.bwenge.space"'); expect(m.html).toContain('Nothing was traded'); expect(m.html).toContain('not financial advice');
    expect(m.text).toContain('Price now 47,901.20'); expect(m.text).toContain('Your note: Wait for a <close> & retest'); expect(m.text).toContain('Open the chart: https://trader.bwenge.space'); expect(renderAlertEmail({ ...base, price: 1.08457, digits: 5 }).html).toContain('1.08457');
  });
  it('escapes anything that could be markup, and the re-check shows the agent’s words and no price', () => {
    const m = renderAlertEmail(base); expect(m.html).toContain('Wait for a &lt;close&gt; &amp; retest'); expect(m.html).not.toContain('<close>'); expect(renderAlertEmail({ ...base, headline: '<script>x</script>', rows: [['<b>k</b>', '"v"']] }).html).not.toMatch(/<script>|<b>k<\/b>/);
    const r = renderAlertEmail({ ...base, kind: 'recheck', price: null, headline: 'Re-check after: BTCUSD trades above 1' }); expect(r.subject).toBe('Re-check: BTCUSD'); expect(r.html).toContain('retest'); expect(r.text).not.toContain('Price now');
  });
  it('has no broken picture without a chart, and keeps the subject to a sensible length', () => {
    const m = renderAlertEmail({ kind: 'alert', symbol: 'XAUUSD', headline: 'x'.repeat(300), url: 'https://t' }); expect(m.subject.length).toBeLessThanOrEqual(120); expect(m.html).not.toContain('Your note'); expect(m.html).not.toContain('cid:chart'); expect(m.text).not.toContain('Your note');
  });
});
