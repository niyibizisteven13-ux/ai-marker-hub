import { describe, expect, it } from 'vitest';
import { DEFAULT_FROM, mailConfig, mailFromEnv } from './mail.js';
import { renderAlertEmail } from './emailTemplate.js';

describe('the mail service', () => {
  it('sends as trader@bwenge.space unless told otherwise, and says which service is set up', () => {
    expect(DEFAULT_FROM).toBe('Bwenge Trader <trader@bwenge.space>'); expect(mailConfig({})).toEqual({ kind: 'none', from: DEFAULT_FROM }); expect(mailConfig({ RESEND_API_KEY: 'k' })).toEqual({ kind: 'resend', from: DEFAULT_FROM });
    expect(mailConfig({ SMTP_HOST: 'smtp.x.com', SMTP_FROM: 'A <a@x.com>' })).toEqual({ kind: 'smtp', from: 'A <a@x.com>' }); expect(mailConfig({ RESEND_API_KEY: 'k', SMTP_HOST: 'h', ALERT_EMAIL_FROM: 'B <b@x.com>' })).toEqual({ kind: 'resend', from: 'B <b@x.com>' });
    expect(mailFromEnv({})).toBeUndefined();
  });
  it('Resend gets the key, the sender, the recipient and the whole message in one call', async () => {
    const seen: any[] = []; const f = (async (url: string, init: any) => { seen.push({ url, auth: init.headers.Authorization, body: JSON.parse(init.body) }); return { ok: true, status: 200, json: async () => ({ id: 'x' }) }; }) as unknown as typeof fetch;
    const send = mailFromEnv({ RESEND_API_KEY: ' re_123 ' }, f)!; expect(await send({ to: ['me@x.com'], subject: 'S', text: 'T', html: '<p>H</p>' })).toBe(true);
    expect(seen[0].url).toContain('resend.com'); expect(seen[0].auth).toBe('Bearer re_123'); expect(seen[0].body).toMatchObject({ from: 'Bwenge Trader <trader@bwenge.space>', to: ['me@x.com'], subject: 'S', text: 'T', html: '<p>H</p>' });
    const bad = mailFromEnv({ RESEND_API_KEY: 'k' }, (async () => ({ ok: false, status: 403, json: async () => ({ message: 'domain not verified' }) })) as unknown as typeof fetch)!; expect(await bad({ to: ['me@x.com'], subject: 'S', text: 'T', html: 'H' })).toBe(false);
  });
});
describe('the alert email', () => {
  const base = { kind: 'alert' as const, symbol: 'BTCUSD', headline: 'BTCUSD trades above 47896.77', price: 47901.2, note: 'Wait for a <close> & retest', url: 'https://trader.bwenge.space' };
  it('has a clear subject, the price, the level, the note and a button, in html and plain text', () => {
    const m = renderAlertEmail(base); expect(m.subject).toBe('Bwenge alert · BTCUSD · 47,901.20'); expect(m.html).toContain('BTCUSD trades above 47896.77'); expect(m.html).toContain('47,901.20'); expect(m.html).toContain('Open the chart'); expect(m.html).toContain('href="https://trader.bwenge.space"'); expect(m.html).toContain('no order was placed');
    expect(m.text).toContain('Alert · BTCUSD'); expect(m.text).toContain('Price now 47,901.20'); expect(m.text).toContain('Note: Wait for a <close> & retest'); expect(m.text).toContain('https://trader.bwenge.space');
  });
  it('escapes anything that could be markup, and the re-check version has no price line', () => {
    const m = renderAlertEmail(base); expect(m.html).toContain('Wait for a &lt;close&gt; &amp; retest'); expect(m.html).not.toContain('<close>'); expect(renderAlertEmail({ ...base, headline: '<script>x</script>' }).html).not.toContain('<script>');
    const r = renderAlertEmail({ ...base, kind: 'recheck', price: null, headline: 'Re-check after: BTCUSD trades above 1' }); expect(r.subject).toBe('Bwenge re-check · BTCUSD'); expect(r.html).not.toContain('price now'); expect(r.text).not.toContain('Price now');
  });
});
